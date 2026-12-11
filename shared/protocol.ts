// サーバー・クライアント共通の型と定数。
// クライアントからは実行時にも import するので、Node 専用 API は使わないこと。

export type Phase =
  | 'lobby'       // 参加者待ち
  | 'composing'   // GM がキーワードを考えている
  | 'generating'  // 画像生成中
  | 'answering'   // 回答受付中
  | 'reveal'      // ラウンド結果
  | 'finished';   // 勝者決定

export interface Settings {
  targetScore: number;
  timeLimit: number;      // 秒
  rotateGameMaster: boolean;
}

export const TARGET_SCORE_OPTIONS = [5, 10, 15, 20] as const;
export const TIME_LIMIT_OPTIONS = [45, 60, 90, 120] as const;
export const MAX_KEYWORDS = 5;
export const MAX_NAME_LENGTH = 12;
export const DEFAULT_SETTINGS: Settings = { targetScore: 10, timeLimit: 90, rotateGameMaster: true };

/** 早押しボーナス・文字数ヒントが切り替わるタイミング（制限時間に対する残り時間の割合） */
export const HALF_TIME_RATIO = 0.5;

export interface PublicPlayer {
  id: string;
  name: string;
  score: number;
  connected: boolean;
  isHost: boolean;
  isGameMaster: boolean;
  /** 直近ラウンドで得た点（結果画面用） */
  lastGain: number;
  /** 観戦者（回答・得点・GM なし） */
  spectator: boolean;
}

export interface KeywordSlot {
  /** 当てられた・結果発表後のみ中身が入る */
  word: string | null;
  claimedBy: string | null;   // プレイヤー名
  /** 文字数ヒント（後半になったら公開） */
  length: number | null;
}

export interface Round {
  number: number;
  imageUrl: string | null;
  slots: KeywordSlot[];
  hints: string[];
  /** 回答中のみ。受信時点からの残りミリ秒 */
  remainingMs: number | null;
  timeLimit: number;
  endReason: 'timeup' | 'cleared' | 'skipped' | null;
}

export interface RoomState {
  id: string;
  phase: Phase;
  settings: Settings;
  players: PublicPlayer[];
  gameMasterId: string | null;
  /** 結果画面で「次の GM」を表示するため */
  nextGameMasterId: string | null;
  round: Round | null;
  winners: string[];          // プレイヤー id
  isMockImage: boolean;
}

export type AnswerResult = 'correct' | 'wrong' | 'close' | 'taken' | 'duplicate';

export interface Session {
  roomId: string;
  playerId: string;
  token: string;
}

export interface ServerToClientEvents {
  'room:state': (state: RoomState) => void;
  'answer:result': (data: { text: string; result: AnswerResult; word?: string; points?: number }) => void;
  'round:claimed': (data: { playerName: string; word: string }) => void;
  'round:hint': (data: { text: string }) => void;
  'notice': (data: { message: string; tone: 'info' | 'error' }) => void;
}

type Ack<T> = (res: { ok: true } & T | { ok: false; error: string }) => void;

export interface ClientToServerEvents {
  'room:create': (data: { name: string; spectator?: boolean }, ack: Ack<{ session: Session }>) => void;
  'room:join': (data: { roomId: string; name: string; spectator?: boolean }, ack: Ack<{ session: Session }>) => void;
  'room:resume': (data: Session, ack: Ack<object>) => void;
  'room:leave': () => void;
  'room:spectate': (data: { spectator: boolean }) => void;
  'room:settings': (data: Partial<Settings>) => void;
  'game:start': () => void;
  'round:submit-keywords': (data: { keywords: string[] }, ack: Ack<object>) => void;
  'round:answer': (data: { text: string }) => void;
  'round:hint': (data: { text: string }) => void;
  'round:end-early': () => void;
  'round:next': () => void;
  'game:rematch': () => void;
}
