import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { registerHandlers, getRoom, type IO, type SocketData } from './socket/handlers.js';
import { isMockMode, providerLabel } from './services/imageGenerator.js';
import type { ClientToServerEvents, ServerToClientEvents } from '../../shared/protocol.js';

const PORT = Number(process.env.PORT) || 3001;
const app = express();
const httpServer = createServer(app);

// 開発時は Vite がプロキシするので同一オリジン。LAN 内の端末からも繋がるよう origin は絞らない
const io: IO = new Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>(httpServer, {
  cors: { origin: true },
  maxHttpBufferSize: 1e5,
});

io.on('connection', socket => registerHandlers(io, socket));

app.get('/api/rooms/:id/image/:imageId', (req, res) => {
  const image = getRoom(req.params.id)?.image(req.params.imageId);
  if (!image) return res.sendStatus(404);
  res.type(image.mime).set('Cache-Control', 'private, max-age=3600').send(image.data);
});

/** 招待リンク用：この PC の LAN 内アドレス */
app.get('/api/info', (_req, res) => {
  const addresses = Object.values(os.networkInterfaces())
    .flat()
    .filter(n => n && n.family === 'IPv4' && !n.internal)
    .map(n => n!.address);
  res.json({ lanAddresses: addresses, mock: isMockMode() });
});

// npm run build 済みならクライアントもここから配信（1 ポートで遊べる）
// tsx で src から動かす場合と、tsc 後の dist/server/src から動かす場合の両方を探す
const here = path.dirname(fileURLToPath(import.meta.url));
const distDir = ['../../client/dist', '../../../../client/dist']
  .map(rel => path.resolve(here, rel))
  .find(d => fs.existsSync(path.join(d, 'index.html')));
if (distDir) {
  app.use(express.static(distDir));
  app.get(/^(?!\/(api|socket\.io)\/).*/, (_req, res) => res.sendFile(path.join(distDir, 'index.html')));
}

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`Server: http://localhost:${PORT}${distDir ? '  (client を配信中)' : ''}`);
  console.log(`画像生成: ${providerLabel()}`);
});
