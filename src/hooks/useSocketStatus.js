// src/hooks/useSocketStatus.js
import { useEffect, useRef, useState } from 'react';
import { connectSocket } from '../services/socket';

/*
 * Tracks the shared socket: 'connecting' | 'online' | 'offline'.
 *
 * onConnect fires on EVERY (re)connect. After a reconnect the server has
 * forgotten this socket, so the screen must register the user and rejoin its
 * room there, then catch up on missed messages.
 */
export default function useSocketStatus({ enabled = true, onConnect, onDisconnect } = {}) {
  const [status, setStatus] = useState('connecting');
  const handlers = useRef({});
  handlers.current = { onConnect, onDisconnect };

  useEffect(() => {
    if (!enabled) return undefined;

    const socket = connectSocket();
    setStatus(socket.connected ? 'online' : 'connecting');

    const up = () => {
      setStatus('online');
      handlers.current.onConnect?.();
    };
    const down = () => {
      setStatus('offline');
      handlers.current.onDisconnect?.();
    };
    const attempt = () => setStatus('connecting');

    socket.on('connect', up);
    socket.on('connect_error', down);
    socket.on('disconnect', down);
    socket.io?.on?.('reconnect_attempt', attempt);

    return () => {
      socket.off('connect', up);
      socket.off('connect_error', down);
      socket.off('disconnect', down);
      socket.io?.off?.('reconnect_attempt', attempt);
    };
  }, [enabled]);

  return status;
}