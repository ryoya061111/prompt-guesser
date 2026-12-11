import { randomBytes, randomUUID } from 'crypto';
import {
  DEFAULT_SETTINGS, HALF_TIME_RATIO, MAX_KEYWORDS, MAX_NAME_LENGTH,
  TARGET_SCORE_OPTIONS, TIME_LIMIT_OPTIONS,
  type AnswerResult, type Phase, type PublicPlayer, type RoomState, type ServerToClientEvents, type Settings,
} from '../../../shared/protocol.js';
import { isClose, normalize, parseKeyword, visibleLength, type Keyword } from './keywords.js';
import { generateImage, ImageGenerationError, isMockMode, type GeneratedImage } from '../services/imageGenerator.js';

const RECONNECT_GRACE_MS = 60_000;
const ANSWER_COOLDOWN_MS = 250;
export const MAX_PLAYERS = 16;

export interface Player {
  id: string;
  token: string;
  name: string;
  score: number;
  lastGain: number;
  socketId: string | null;
  removeTimer: NodeJS.Timeout | null;
  lastAnswerAt: number;
  triedAnswers: Set<string>;
  /** 観戦者：GM にならず、回答も得点もしない。見える情報はプレイヤーと同じ（答えは隠れたまま） */
  spectator: boolean;
}

interface Claim { playerId: string; playerName: string }

interface ActiveRound {
  number: number;
  gameMasterId: string;
  keywords: Keyword[];
  claims: (Claim | null)[];
  hints: string[];
  image: GeneratedImage | null;
  /** 画像 URL 用の一意な ID。ラウンド番号はゲームごとに 1 に戻るので、URL に使うとブラウザのキャッシュで古い画像が出る */
  imageId: string;
  deadline: number;
  timeLimit: number;
  endReason: 'timeup' | 'cleared' | 'skipped' | null;
}

/** Socket.IO への依存を最小限にするための出口 */
export interface RoomTransport {
  emitTo<E extends keyof ServerToClientEvents>(socketId: string, event: E, ...args: Parameters<ServerToClientEvents[E]>): void;
}

export class Room {
  readonly players = new Map<string, Player>();
  phase: Phase = 'lobby';
  settings: Settings = { ...DEFAULT_SETTINGS };
  hostId: string | null = null;
  gameMasterId: string | null = null;
  round: ActiveRound | null = null;
  roundCount = 0;
  winners: string[] = [];

  private endTimer: NodeJS.Timeout | null = null;
  private halfTimer: NodeJS.Timeout | null = null;
  /** 生成中にラウンドが取り消されたとき、遅れて届いた結果を捨てるため */
  private generation = 0;

  constructor(
    readonly id: string,
    private readonly transport: RoomTransport,
    private readonly onEmpty: (room: Room) => void,
  ) {}

  // ───────────── 参加・離脱 ─────────────

  addPlayer(rawName: string, socketId: string, spectator = false): Player | string {
    if (this.players.size >= MAX_PLAYERS) return `このルームは満員です（最大${MAX_PLAYERS}人）`;
    const name = this.uniqueName(sanitizeName(rawName));
    if (!name) return '名前を入力してください';

    const player: Player = {
      id: randomUUID(),
      token: randomBytes(16).toString('hex'),
      name,
      score: 0,
      lastGain: 0,
      socketId,
      removeTimer: null,
      lastAnswerAt: 0,
      triedAnswers: new Set(),
      spectator: !!spectator,
    };
    this.players.set(player.id, player);
    this.hostId ??= player.id;
    this.broadcast();
    return player;
  }

  attach(playerId: string, token: string, socketId: string): Player | null {
    const player = this.players.get(playerId);
    if (!player || player.token !== token) return null;
    if (player.removeTimer) clearTimeout(player.removeTimer);
    player.removeTimer = null;
    player.socketId = socketId;
    this.broadcast();
    return player;
  }

  detach(playerId: string, socketId: string) {
    const player = this.players.get(playerId);
    // 別タブで再接続済みなら何もしない
    if (!player || player.socketId !== socketId) return;
    player.socketId = null;
    player.removeTimer = setTimeout(() => this.removePlayer(playerId), RECONNECT_GRACE_MS);
    this.broadcast();
  }

  removePlayer(playerId: string) {
    const player = this.players.get(playerId);
    if (!player) return;
    if (player.removeTimer) clearTimeout(player.removeTimer);
    this.players.delete(playerId);

    if (this.players.size === 0) {
      this.dispose();
      this.onEmpty(this);
      return;
    }

    if (this.hostId === playerId) this.hostId = this.firstConnected()?.id ?? this.players.keys().next().value!;

    if (this.gameMasterId === playerId) {
      if (this.phase === 'composing') {
        this.gameMasterId = this.pickNextGameMaster(playerId);
      } else if (this.phase === 'reveal' || this.phase === 'lobby' || this.phase === 'finished') {
        this.gameMasterId = null;
      }
      // generating / answering 中は GM 不在でもラウンドは進行できる
    }

    if (this.phase !== 'lobby' && this.phase !== 'finished' && this.activePlayers().length < 2) {
      this.backToLobby('プレイヤーが足りなくなったのでロビーに戻りました');
      return;
    }
    this.broadcast();
  }

  // ───────────── 設定・進行 ─────────────

  updateSettings(playerId: string, patch: Partial<Settings>) {
    if (playerId !== this.hostId || this.phase !== 'lobby') return;
    const next = { ...this.settings };
    if (TARGET_SCORE_OPTIONS.includes(patch.targetScore as never)) next.targetScore = patch.targetScore!;
    if (TIME_LIMIT_OPTIONS.includes(patch.timeLimit as never)) next.timeLimit = patch.timeLimit!;
    if (typeof patch.rotateGameMaster === 'boolean') next.rotateGameMaster = patch.rotateGameMaster;
    this.settings = next;
    this.broadcast();
  }

  /** プレイヤー⇔観戦の切り替え（ロビーでのみ） */
  setSpectator(playerId: string, spectator: boolean) {
    const player = this.players.get(playerId);
    if (!player || this.phase !== 'lobby') return;
    player.spectator = !!spectator;
    this.broadcast();
  }

  startGame(playerId: string) {
    if (playerId !== this.hostId || this.phase !== 'lobby') return;
    if (this.activePlayers().length < 2) return this.notify(playerId, 'プレイヤーが2人以上必要です（観戦者は数えません）');
    for (const p of this.players.values()) { p.score = 0; p.lastGain = 0; }
    this.roundCount = 0;
    this.winners = [];
    this.round = null;
    // ホストが観戦者なら、参加順で最初のプレイヤーから
    this.gameMasterId = this.players.get(this.hostId!)?.spectator ? this.pickNextGameMaster(null) : this.hostId;
    this.phase = 'composing';
    this.broadcast();
  }

  async submitKeywords(playerId: string, rawKeywords: string[]): Promise<string | null> {
    if (this.phase !== 'composing' || playerId !== this.gameMasterId) return 'いまはキーワードを出せません';
    const keywords = rawKeywords.slice(0, MAX_KEYWORDS).map(k => parseKeyword(String(k ?? ''))).filter((k): k is Keyword => !!k);
    if (keywords.length === 0) return 'キーワードを1つ以上入力してください';
    const seen = new Set<string>();
    for (const k of keywords) {
      if (k.accepted.some(a => seen.has(a))) return `「${k.display}」が重複しています`;
      k.accepted.forEach(a => seen.add(a));
    }

    this.phase = 'generating';
    const generation = ++this.generation;
    this.broadcast();

    let image: GeneratedImage;
    try {
      image = await generateImage(keywords.map(k => k.imagePrompt).join(', '));
    } catch (err) {
      console.error('[image] generation failed:', err);
      if (generation === this.generation && this.phase === 'generating') {
        this.phase = 'composing';
        this.broadcast();
      }
      return err instanceof ImageGenerationError ? err.userMessage : '画像の生成に失敗しました。少し待ってからもう一度試してください';
    }
    if (generation !== this.generation || this.phase !== 'generating') return null;

    this.startRound(keywords, image, playerId);
    return null;
  }

  private startRound(keywords: Keyword[], image: GeneratedImage, gameMasterId: string) {
    for (const p of this.players.values()) { p.lastGain = 0; p.triedAnswers.clear(); }
    const timeLimit = this.settings.timeLimit;
    this.roundCount++;
    this.round = {
      number: this.roundCount,
      gameMasterId,
      keywords,
      claims: keywords.map(() => null),
      hints: [],
      image,
      imageId: randomUUID(),
      deadline: Date.now() + timeLimit * 1000,
      timeLimit,
      endReason: null,
    };
    this.phase = 'answering';
    this.endTimer = setTimeout(() => this.endRound('timeup'), timeLimit * 1000);
    // 後半になったら文字数ヒントを出すので、その瞬間に状態を配り直す
    this.halfTimer = setTimeout(() => this.broadcast(), timeLimit * 1000 * (1 - HALF_TIME_RATIO) + 50);
    this.broadcast();
  }

  answer(playerId: string, text: string) {
    const round = this.round;
    const player = this.players.get(playerId);
    if (this.phase !== 'answering' || !round || !player || player.spectator || playerId === round.gameMasterId) return;

    const now = Date.now();
    if (now - player.lastAnswerAt < ANSWER_COOLDOWN_MS) return;
    player.lastAnswerAt = now;

    const raw = String(text ?? '').trim().slice(0, 60);
    const guess = normalize(raw);
    if (!guess) return;
    const reply = (result: AnswerResult, extra: { word?: string; points?: number } = {}) => {
      if (player.socketId) this.transport.emitTo(player.socketId, 'answer:result', { text: raw, result, ...extra });
    };

    const index = round.keywords.findIndex(k => k.accepted.includes(guess));
    if (index >= 0) {
      if (round.claims[index]) return reply('taken', { word: round.keywords[index].display });
      const points = this.remainingMs() >= round.timeLimit * 1000 * HALF_TIME_RATIO ? 2 : 1;
      round.claims[index] = { playerId, playerName: player.name };
      player.score += points;
      player.lastGain += points;
      const word = round.keywords[index].display;
      reply('correct', { word, points });
      this.emitAll('round:claimed', { playerName: player.name, word });
      if (round.claims.every(Boolean)) this.endRound('cleared');
      else this.broadcast();
      return;
    }

    if (player.triedAnswers.has(guess)) return reply('duplicate');
    player.triedAnswers.add(guess);

    const close = round.keywords.some((k, i) => !round.claims[i] && k.accepted.some(a => isClose(guess, a)));
    reply(close ? 'close' : 'wrong');
  }

  sendHint(playerId: string, text: string) {
    const round = this.round;
    if (this.phase !== 'answering' || !round || playerId !== round.gameMasterId) return;
    const hint = String(text ?? '').trim().slice(0, 60);
    if (!hint || round.hints.length >= 10) return;
    round.hints.push(hint);
    this.emitAll('round:hint', { text: hint });
    this.broadcast();
  }

  endEarly(playerId: string) {
    if (this.phase !== 'answering' || playerId !== this.round?.gameMasterId) return;
    this.endRound('skipped');
  }

  private endRound(reason: 'timeup' | 'cleared' | 'skipped') {
    const round = this.round;
    if (this.phase !== 'answering' || !round) return;
    this.clearTimers();
    round.endReason = reason;

    // GM 交代ありのときは、当ててもらえた数だけ GM にも点が入る
    const gm = this.players.get(round.gameMasterId);
    if (gm && this.settings.rotateGameMaster) {
      const gain = round.claims.filter(Boolean).length;
      gm.score += gain;
      gm.lastGain += gain;
    }

    const reached = this.activePlayers().filter(p => p.score >= this.settings.targetScore);
    if (reached.length > 0) {
      const top = Math.max(...reached.map(p => p.score));
      this.winners = reached.filter(p => p.score === top).map(p => p.id);
      this.phase = 'finished';
    } else {
      this.phase = 'reveal';
    }
    this.broadcast();
  }

  nextRound(playerId: string) {
    if (this.phase !== 'reveal') return;
    const next = this.nextGameMasterId();
    if (playerId !== this.hostId && playerId !== this.gameMasterId && playerId !== next) return;
    this.gameMasterId = next;
    this.phase = 'composing';
    this.broadcast();
  }

  rematch(playerId: string) {
    if (this.phase !== 'finished' || playerId !== this.hostId) return;
    this.backToLobby();
  }

  private backToLobby(message?: string) {
    this.clearTimers();
    this.generation++;
    this.phase = 'lobby';
    this.round = null;
    this.gameMasterId = null;
    this.winners = [];
    for (const p of this.players.values()) { p.score = 0; p.lastGain = 0; }
    this.broadcast();
    if (message) for (const p of this.players.values()) if (p.socketId) this.transport.emitTo(p.socketId, 'notice', { message, tone: 'info' });
  }

  // ───────────── GM の決め方 ─────────────

  private nextGameMasterId(): string | null {
    const current = this.gameMasterId ?? this.round?.gameMasterId ?? null;
    const cur = current ? this.players.get(current) : undefined;
    if (!this.settings.rotateGameMaster && cur?.socketId && !cur.spectator) return current;
    return this.pickNextGameMaster(current);
  }

  /** 参加順で current の次にいる、接続中で観戦者でないプレイヤー */
  private pickNextGameMaster(current: string | null): string | null {
    const ids = [...this.players.keys()];
    const start = current ? ids.indexOf(current) : -1;
    for (let i = 1; i <= ids.length; i++) {
      const p = this.players.get(ids[(start + i + ids.length) % ids.length])!;
      if (p.socketId && !p.spectator) return p.id;
    }
    return this.activePlayers()[0]?.id ?? null;
  }

  private activePlayers() {
    return [...this.players.values()].filter(p => !p.spectator);
  }

  // ───────────── 状態の配信 ─────────────

  stateFor(viewerId: string): RoomState {
    const round = this.round;
    const viewerIsGm = round?.gameMasterId === viewerId;
    const showAll = this.phase === 'reveal' || this.phase === 'finished';
    const remaining = this.phase === 'answering' ? this.remainingMs() : null;
    const lengthsVisible = remaining !== null && round !== null && remaining <= round.timeLimit * 1000 * HALF_TIME_RATIO;
    // 出題中・結果表示中は「そのラウンドの GM」、それ以外は次に出題する人
    const gmId = round && (this.phase === 'answering' || showAll) ? round.gameMasterId : this.gameMasterId;

    const players: PublicPlayer[] = [...this.players.values()].map(p => ({
      id: p.id,
      name: p.name,
      score: p.score,
      connected: p.socketId !== null,
      isHost: p.id === this.hostId,
      isGameMaster: p.id === gmId,
      lastGain: p.lastGain,
      spectator: p.spectator,
    }));

    return {
      id: this.id,
      phase: this.phase,
      settings: this.settings,
      players,
      gameMasterId: gmId,
      nextGameMasterId: this.phase === 'reveal' ? this.nextGameMasterId() : null,
      round: round && (this.phase === 'answering' || showAll) ? {
        number: round.number,
        imageUrl: round.image ? `/api/rooms/${this.id}/image/${round.imageId}` : null,
        slots: round.keywords.map((k, i) => {
          const claim = round.claims[i];
          const open = showAll || viewerIsGm || claim !== null;
          return {
            word: open ? k.display : null,
            claimedBy: claim?.playerName ?? null,
            length: open || lengthsVisible ? visibleLength(k.display) : null,
          };
        }),
        hints: round.hints,
        remainingMs: remaining,
        timeLimit: round.timeLimit,
        endReason: round.endReason,
      } : null,
      winners: this.winners,
      isMockImage: isMockMode(),
    };
  }

  broadcast() {
    for (const p of this.players.values()) {
      if (p.socketId) this.transport.emitTo(p.socketId, 'room:state', this.stateFor(p.id));
    }
  }

  image(imageId: string): GeneratedImage | null {
    if (!this.round || this.round.imageId !== imageId) return null;
    if (this.phase !== 'answering' && this.phase !== 'reveal' && this.phase !== 'finished') return null;
    return this.round.image;
  }

  dispose() {
    this.clearTimers();
    this.generation++;
    for (const p of this.players.values()) if (p.removeTimer) clearTimeout(p.removeTimer);
  }

  // ───────────── helpers ─────────────

  private remainingMs() {
    return Math.max(0, (this.round?.deadline ?? 0) - Date.now());
  }

  private clearTimers() {
    if (this.endTimer) clearTimeout(this.endTimer);
    if (this.halfTimer) clearTimeout(this.halfTimer);
    this.endTimer = this.halfTimer = null;
  }

  private emitAll<E extends keyof ServerToClientEvents>(event: E, ...args: Parameters<ServerToClientEvents[E]>) {
    for (const p of this.players.values()) if (p.socketId) this.transport.emitTo(p.socketId, event, ...args);
  }

  private notify(playerId: string, message: string) {
    const sid = this.players.get(playerId)?.socketId;
    if (sid) this.transport.emitTo(sid, 'notice', { message, tone: 'error' });
  }

  private firstConnected() {
    return [...this.players.values()].find(p => p.socketId);
  }

  private uniqueName(name: string) {
    if (!name) return name;
    const taken = new Set([...this.players.values()].map(p => p.name));
    if (!taken.has(name)) return name;
    for (let i = 2; ; i++) if (!taken.has(`${name}${i}`)) return `${name}${i}`;
  }
}

function sanitizeName(raw: string) {
  return String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH);
}
