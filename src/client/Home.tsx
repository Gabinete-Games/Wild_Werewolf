import { useState } from 'react';
import type { Session } from '../shared/protocol';
import { call } from './socket';
import type { Run } from './App';

export function Home({ run, onEnter }: { run: Run; onEnter: (s: Session) => void }) {
  const urlCode = new URLSearchParams(location.search).get('room')?.toUpperCase() ?? '';
  const [name, setName] = useState(() => localStorage.getItem('werewolf.name') ?? '');
  const [code, setCode] = useState(urlCode);
  const [busy, setBusy] = useState(false);

  const go = async (fn: () => Promise<Session>) => {
    localStorage.setItem('werewolf.name', name.trim());
    setBusy(true);
    let session: Session | null = null;
    await run(async () => { session = await fn(); });
    setBusy(false);
    if (session) onEnter(session);
  };

  const canJoin = name.trim() && code.trim().length === 4;

  return (
    <div className="home">
      <h1 className="title">Werewolf</h1>
      <p className="muted subtitle">Sleep, accuse, survive · one phone per player</p>

      <label className="field">
        <span>Your name</span>
        <input value={name} maxLength={20} autoComplete="nickname" onChange={(e) => setName(e.target.value)} placeholder="e.g. Ana" />
      </label>

      <form
        className="card stack"
        onSubmit={(e) => { e.preventDefault(); if (canJoin) go(() => call('joinRoom', { code, name })); }}
      >
        <h2>Join a game</h2>
        <input
          className="code-input"
          value={code}
          maxLength={4}
          placeholder="CODE"
          autoCapitalize="characters"
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
        />
        <button className="primary" disabled={!canJoin || busy}>Join</button>
      </form>

      <div className="card stack">
        <h2>Host a game</h2>
        <p className="muted">Create a room, then let everyone scan the QR code.</p>
        <button disabled={!name.trim() || busy} onClick={() => go(() => call('createRoom', { name }))}>Create room</button>
      </div>
    </div>
  );
}
