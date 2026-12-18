import { useCallback, useEffect, useState } from 'react';
import type { RoomState, Session } from '../shared/protocol';
import { call, saveSession, savedSession, socket } from './socket';
import { Home } from './Home';
import { Lobby } from './Lobby';
import { Game } from './Game';

export interface Received { room: RoomState; at: number }

/** Runs a server call and shows its error, if any, in the toast. */
export type Run = (fn: () => Promise<unknown>) => Promise<boolean>;

export function App() {
  const [session, setSession] = useState<Session | null>(savedSession);
  const [received, setReceived] = useState<Received | null>(null);
  const [connected, setConnected] = useState(socket.connected);
  const [toast, setToast] = useState<string | null>(null);

  const run: Run = useCallback(async (fn) => {
    try {
      await fn();
      return true;
    } catch (e) {
      setToast((e as Error).message);
      return false;
    }
  }, []);

  const enter = useCallback((s: Session) => {
    saveSession(s);
    setSession(s);
    const url = new URL(location.href);
    url.searchParams.set('room', s.code);
    history.replaceState(null, '', url);
  }, []);

  const forget = useCallback((message?: string) => {
    saveSession(null);
    setSession(null);
    setReceived(null);
    if (message) setToast(message);
  }, []);

  useEffect(() => {
    const onConnect = () => {
      setConnected(true);
      const s = savedSession();
      if (s) call('resume', { code: s.code, token: s.token }).then(enter, () => forget());
    };
    const onDisconnect = () => setConnected(false);
    const onState = (room: RoomState) => setReceived({ room, at: Date.now() });
    const onKicked = () => forget('The host removed you from the room');
    if (socket.connected) onConnect();
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('state', onState);
    socket.on('kicked', onKicked);
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('state', onState);
      socket.off('kicked', onKicked);
    };
  }, [enter, forget]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const room = session && received?.room.code === session.code ? received.room : null;
  const me = session?.playerId ?? '';

  return (
    <div className="app">
      {!connected && <div className="banner">Connecting to the server…</div>}
      {!session || !room ? (
        session ? (
          <div className="center">
            <p className="muted">Rejoining room {session.code}…</p>
            <button className="link" onClick={() => forget()}>Cancel</button>
          </div>
        ) : <Home run={run} onEnter={enter} />
      ) : room.game ? (
        <Game room={room} receivedAt={received!.at} me={me} run={run} />
      ) : (
        <Lobby room={room} me={me} run={run} onLeave={() => run(() => call('leaveRoom')).then((ok) => ok && forget())} />
      )}
      {toast && <div className="toast" onClick={() => setToast(null)}>{toast}</div>}
    </div>
  );
}
