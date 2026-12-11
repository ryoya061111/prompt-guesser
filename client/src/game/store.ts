import { useSyncExternalStore } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, RoomState, ServerToClientEvents, Session } from '../../../shared/protocol';

export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

// Vite のプロキシ経由（開発時）／サーバーが直接配信（本番時）なので同一オリジン
export const socket: GameSocket = io({ autoConnect: true });

const SESSION_KEY = 'pg:session';
const NAME_KEY = 'pg:name';

export interface Toast { id: number; message: string; tone: 'info' | 'error' | 'good' }

interface Snapshot {
  connected: boolean;
  session: Session | null;
  /** セッション復帰を試している最中 */
  resuming: boolean;
  room: RoomState | null;
  /** room.round.remainingMs を受け取った時刻から逆算した締め切り（performance.now 基準） */
  deadline: number | null;
  toasts: Toast[];
}

// タブごとに別プレイヤーとして遊べるよう sessionStorage（リロードでは消えない）
const saved = sessionStorage.getItem(SESSION_KEY);
let snapshot: Snapshot = {
  connected: socket.connected,
  session: saved ? (JSON.parse(saved) as Session) : null,
  resuming: !!saved,
  room: null,
  deadline: null,
  toasts: [],
};

const listeners = new Set<() => void>();
function set(patch: Partial<Snapshot>) {
  snapshot = { ...snapshot, ...patch };
  listeners.forEach(l => l());
}

export function useGame(): Snapshot {
  return useSyncExternalStore(
    cb => { listeners.add(cb); return () => listeners.delete(cb); },
    () => snapshot,
  );
}

let toastSeq = 0;
export function toast(message: string, tone: Toast['tone'] = 'info', ms = 2600) {
  const t = { id: ++toastSeq, message, tone };
  set({ toasts: [...snapshot.toasts, t].slice(-4) });
  setTimeout(() => set({ toasts: snapshot.toasts.filter(x => x.id !== t.id) }), ms);
}

function saveSession(session: Session | null) {
  if (session) sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  else sessionStorage.removeItem(SESSION_KEY);
  set({ session, room: session ? snapshot.room : null, deadline: session ? snapshot.deadline : null });
}

function resume() {
  const session = snapshot.session;
  if (!session) return set({ resuming: false });
  set({ resuming: true });
  socket.emit('room:resume', session, res => {
    if (!res.ok) {
      saveSession(null);
      toast(res.error, 'error');
    }
    set({ resuming: false });
  });
}

socket.on('connect', () => { set({ connected: true }); resume(); });
socket.on('disconnect', () => set({ connected: false }));
socket.on('room:state', room => {
  const ms = room.round?.remainingMs;
  set({ room, deadline: ms == null ? null : performance.now() + ms });
});
socket.on('notice', ({ message, tone }) => toast(message, tone));

// ───────────── actions ─────────────

export const savedName = () => localStorage.getItem(NAME_KEY) ?? '';

export function createRoom(name: string, spectator = false): Promise<string | null> {
  localStorage.setItem(NAME_KEY, name);
  return new Promise(resolve => socket.emit('room:create', { name, spectator }, res => {
    if (!res.ok) return resolve(res.error);
    saveSession(res.session);
    resolve(null);
  }));
}

export function joinRoom(roomId: string, name: string, spectator = false): Promise<string | null> {
  localStorage.setItem(NAME_KEY, name);
  return new Promise(resolve => socket.emit('room:join', { roomId, name, spectator }, res => {
    if (!res.ok) return resolve(res.error);
    saveSession(res.session);
    resolve(null);
  }));
}

export function setSpectator(spectator: boolean) {
  socket.emit('room:spectate', { spectator });
}

export function leaveRoom() {
  socket.emit('room:leave');
  saveSession(null);
}
