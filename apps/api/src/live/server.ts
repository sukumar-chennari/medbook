import type { Server as HttpServer } from 'node:http';
import { createAdapter } from '@socket.io/redis-adapter';
import type { Redis } from 'ioredis';
import { Server } from 'socket.io';
import { verifyAccessToken, type AuthConfig } from '../services/token.service';
import { roomOf } from './doorbell';

interface LiveServerOptions {
  auth: AuthConfig;
  // Two connections, because one that listens to Redis cannot do anything else.
  // Without them the server only knows its own browsers (enough for most tests).
  redis?: { commands: Redis; listener: Redis };
}

// Keeps one open connection (a WebSocket) per browser tab. Browsers only listen: there is not one
// thing they can ask or change here.
export function createLiveServer(
  httpServer: HttpServer,
  { auth, redis }: LiveServerOptions,
): Server {
  const io = new Server(httpServer, {
    // Socket.IO normally starts with many small requests, and all of them must reach the same copy
    // of the API. A WebSocket is one connection, so it does not matter which copy answers.
    transports: ['websocket'],
    serveClient: false,
    connectTimeout: 5_000, // show a token within 5 seconds, or goodbye
    maxHttpBufferSize: 4_000, // that token is all a browser ever sends
    adapter: redis && createAdapter(redis.commands, redis.listener),
  });

  // The same token and the same check as for every request. It comes in the first message and not in
  // the address, because addresses end up in log files. And it is not a cookie: a browser would
  // send that along from any website.
  io.use((socket, next) => {
    try {
      const { id, expiresAt } = verifyAccessToken(socket.handshake.auth.token, auth);
      socket.data = { userId: id, expiresAt };
      next();
    } catch (err) {
      next(err as Error);
    }
  });

  io.on('connection', (socket) => {
    const { userId, expiresAt } = socket.data as { userId: string; expiresAt: Date };
    void socket.join(roomOf(userId));

    // A request is over in a moment, but a connection can stay open for days. When the token runs
    // out, so does the connection. The browser comes back with a new token, if it can get one.
    const timer = setTimeout(() => socket.disconnect(true), expiresAt.getTime() - Date.now());
    socket.on('disconnect', () => clearTimeout(timer));
  });

  return io;
}
