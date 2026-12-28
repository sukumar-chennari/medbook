import { useEffect, useEffectEvent, useState } from 'react';
import { io } from 'socket.io-client';
import { useAuthStore } from '../stores/auth';
import { API_URL } from './api';

// API_URL is http://localhost:4000 on a laptop, and only /api on the live site, where the web app and
// the API share one address. Socket.IO wants the address and the path separately.
export function liveAddress(apiUrl: string, page: string): { origin: string; path: string } {
  const { origin, pathname } = new URL(apiUrl, page);
  return { origin, path: `${pathname.replace(/\/$/, '')}/socket.io` };
}

// Keeps one connection to the API open while somebody is logged in. When something changed for this
// person the API rings, and we call `look`. The ring does not say what changed: `look` asks the
// normal endpoints. Returns whether the connection is there right now.
export function useDoorbell(look: () => void): boolean {
  const token = useAuthStore((s) => s.accessToken);
  const [connected, setConnected] = useState(false);
  // Always the newest `look`, without connecting again when it changes.
  const onRing = useEffectEvent(look);

  // A new token (every 15 minutes) means a new connection, because the API ends the old one.
  useEffect(() => {
    if (!token) return;
    const { origin, path } = liveAddress(API_URL, window.location.href);
    const socket = io(origin, { path, auth: { token }, transports: ['websocket'] });

    socket.on('changed', () => onRing());
    socket.on('connect', () => {
      setConnected(true);
      onRing(); // nobody could ring while there was no connection
    });
    // After a network problem Socket.IO tries again by itself, and `active` is true. If the API
    // said no, it does not. Then the token has run out: looking gets a new one (see api.ts), and
    // with the new token this effect runs again.
    const onLost = () => {
      setConnected(false);
      if (!socket.active) onRing();
    };
    socket.on('disconnect', onLost);
    socket.on('connect_error', onLost);

    return () => {
      socket.off(); // hanging up ourselves is not "lost"
      socket.close();
      setConnected(false);
    };
  }, [token]);

  return connected;
}
