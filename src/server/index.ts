import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import express from 'express';
import { Server, type Socket } from 'socket.io';
import type { Ack, ClientToServer, ServerToClient } from '../shared/protocol';
import { RoomStore, UserError, type Player, type Room } from './rooms';

const PORT = Number(process.env.PORT) || 3000;
const distDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../dist');

const app = express();
app.get('/healthz', (_req, res) => { res.send('ok'); });
if (existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (_req, res) => { res.sendFile(path.join(distDir, 'index.html')); });
}

const httpServer = createServer(app);
type SocketData = { code?: string; playerId?: string };
const io = new Server<ClientToServer, ServerToClient, Record<string, never>, SocketData>(httpServer, {
  cors: process.env.NODE_ENV === 'production' ? undefined : { origin: true },
});

const store = new RoomStore(broadcast, { bots: process.env.NODE_ENV !== 'production' });
setInterval(() => store.sweep(), 10 * 60 * 1000).unref();

function broadcast(room: Room) {
  for (const p of room.players) {
    const state = store.stateFor(room, p.id);
    for (const sid of p.sockets) io.to(sid).emit('state', state);
  }
}

type S = Socket<ClientToServer, ServerToClient, Record<string, never>, SocketData>;

function detach(socket: S) {
  const { code, playerId } = socket.data;
  socket.data = {};
  if (!code) return;
  const room = store.rooms.get(code);
  const player = room?.players.find((p) => p.id === playerId);
  if (room && player) {
    player.sockets.delete(socket.id);
    broadcast(room);
  }
}

function attach(socket: S, room: Room, player: Player) {
  detach(socket);
  socket.data = { code: room.code, playerId: player.id };
  player.sockets.add(socket.id);
  broadcast(room);
}

function current(socket: S): { room: Room; playerId: string } {
  const { code, playerId } = socket.data;
  if (!code || !playerId) throw new UserError('You are not in a room');
  const room = store.get(code);
  if (!room.players.some((p) => p.id === playerId)) throw new UserError('You are not in this room');
  return { room, playerId };
}

/** Runs a handler, replies through the ack, and turns errors into messages. */
function handle<T>(ack: unknown, fn: () => T) {
  const reply = (typeof ack === 'function' ? ack : () => {}) as Ack<T>;
  try {
    reply({ ok: true, data: fn() });
  } catch (e) {
    if (e instanceof UserError) reply({ ok: false, error: e.message });
    else {
      console.error(e);
      reply({ ok: false, error: 'Something went wrong' });
    }
  }
}

io.on('connection', (socket: S) => {
  socket.on('createRoom', (p, ack) => handle(ack, () => {
    const { room, player } = store.create(p?.name);
    attach(socket, room, player);
    return store.session(room, player);
  }));

  socket.on('joinRoom', (p, ack) => handle(ack, () => {
    const { room, player } = store.join(p?.code, p?.name);
    attach(socket, room, player);
    return store.session(room, player);
  }));

  socket.on('resume', (p, ack) => handle(ack, () => {
    const { room, player } = store.resume(p?.code, p?.token);
    attach(socket, room, player);
    return store.session(room, player);
  }));

  socket.on('leaveRoom', (ack) => handle(ack, () => {
    const { room, playerId } = current(socket);
    socket.data = {};
    if (store.remove(room, playerId)) broadcast(room);
    return undefined;
  }));

  socket.on('kick', (p, ack) => handle(ack, () => {
    const { room, playerId } = current(socket);
    store.requireHost(room, playerId);
    const target = room.players.find((x) => x.id === p?.playerId);
    if (!target || target.id === playerId) throw new UserError('Choose another player');
    for (const sid of target.sockets) {
      io.to(sid).emit('kicked');
      const s = io.sockets.sockets.get(sid);
      if (s) s.data = {};
    }
    store.remove(room, target.id);
    broadcast(room);
    return undefined;
  }));

  const hostAction = (fn: (room: Room, playerId: string) => void) => (ack: unknown) => handle(ack, () => {
    const { room, playerId } = current(socket);
    fn(room, playerId);
    broadcast(room);
    return undefined;
  });

  socket.on('setTimers', (p, ack) => hostAction((r, id) => store.setTimers(r, id, p?.speed))(ack));
  socket.on('addBots', (p, ack) => hostAction((r, id) => store.addBots(r, id, p?.count))(ack));
  socket.on('setPlayAs', (p, ack) => hostAction((r, id) => store.setPlayAs(r, id, p?.role))(ack));
  socket.on('startGame', (ack) => hostAction((r, id) => store.start(r, id))(ack));
  socket.on('backToLobby', (ack) => hostAction((r, id) => store.endGame(r, id))(ack));
  socket.on('action', (p, ack) => hostAction((r, id) => store.act(r, id, p?.action))(ack));

  socket.on('disconnect', () => detach(socket));
});

httpServer.listen(PORT, () => {
  console.log(`Werewolf server on http://localhost:${PORT}`);
});
