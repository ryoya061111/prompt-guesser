import type { Server, Socket } from 'socket.io';
import type { ClientToServerEvents, ServerToClientEvents, Session } from '../../../shared/protocol.js';
import { Room } from '../game/Room.js';

export interface SocketData { roomId?: string; playerId?: string }
export type IO = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

const rooms = new Map<string, Room>();

export function getRoom(id: string) {
  return rooms.get(id.toUpperCase());
}

function createRoom(io: IO): Room {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let id: string;
  do {
    id = Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  } while (rooms.has(id));

  const room = new Room(id, {
    emitTo: (socketId, event, ...args) => io.to(socketId).emit(event, ...args),
  }, r => rooms.delete(r.id));
  rooms.set(id, room);
  return room;
}

export function registerHandlers(io: IO, socket: GameSocket) {
  /** このソケットが今いるルームとプレイヤー */
  const current = () => {
    const { roomId, playerId } = socket.data;
    const room = roomId ? rooms.get(roomId) : undefined;
    return room && playerId && room.players.has(playerId) ? { room, playerId } : null;
  };

  const bind = (room: Room, playerId: string, token: string): Session => {
    leaveCurrent(false);
    socket.data.roomId = room.id;
    socket.data.playerId = playerId;
    return { roomId: room.id, playerId, token };
  };

  const leaveCurrent = (remove: boolean) => {
    const cur = current();
    if (!cur) return;
    if (remove) cur.room.removePlayer(cur.playerId);
    else cur.room.detach(cur.playerId, socket.id);
    socket.data.roomId = socket.data.playerId = undefined;
  };

  socket.on('room:create', ({ name, spectator }, ack) => {
    const room = createRoom(io);
    const player = room.addPlayer(name, socket.id, spectator === true);
    if (typeof player === 'string') {
      rooms.delete(room.id);
      return ack({ ok: false, error: player });
    }
    ack({ ok: true, session: bind(room, player.id, player.token) });
    room.broadcast();
  });

  socket.on('room:join', ({ roomId, name, spectator }, ack) => {
    const room = getRoom(String(roomId ?? ''));
    if (!room) return ack({ ok: false, error: 'ルームが見つかりません。IDを確認してください' });
    const player = room.addPlayer(name, socket.id, spectator === true);
    if (typeof player === 'string') return ack({ ok: false, error: player });
    ack({ ok: true, session: bind(room, player.id, player.token) });
    room.broadcast();
  });

  socket.on('room:resume', ({ roomId, playerId, token }, ack) => {
    const room = getRoom(String(roomId ?? ''));
    const player = room?.attach(String(playerId), String(token), socket.id);
    if (!room || !player) return ack({ ok: false, error: 'セッションの有効期限が切れました' });
    bind(room, player.id, player.token);
    ack({ ok: true });
    room.broadcast();
  });

  socket.on('room:leave', () => leaveCurrent(true));

  socket.on('room:spectate', ({ spectator }) => {
    const cur = current();
    cur?.room.setSpectator(cur.playerId, spectator === true);
  });

  socket.on('room:settings', patch => {
    const cur = current();
    cur?.room.updateSettings(cur.playerId, patch ?? {});
  });

  socket.on('game:start', () => {
    const cur = current();
    cur?.room.startGame(cur.playerId);
  });

  socket.on('round:submit-keywords', async ({ keywords }, ack) => {
    const cur = current();
    if (!cur) return ack({ ok: false, error: 'ルームに参加していません' });
    const error = await cur.room.submitKeywords(cur.playerId, Array.isArray(keywords) ? keywords : []);
    ack(error ? { ok: false, error } : { ok: true });
  });

  socket.on('round:answer', ({ text }) => {
    const cur = current();
    cur?.room.answer(cur.playerId, text);
  });

  socket.on('round:hint', ({ text }) => {
    const cur = current();
    cur?.room.sendHint(cur.playerId, text);
  });

  socket.on('round:end-early', () => {
    const cur = current();
    cur?.room.endEarly(cur.playerId);
  });

  socket.on('round:next', () => {
    const cur = current();
    cur?.room.nextRound(cur.playerId);
  });

  socket.on('game:rematch', () => {
    const cur = current();
    cur?.room.rematch(cur.playerId);
  });

  socket.on('disconnect', () => leaveCurrent(false));
}
