import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import type { RoomState } from '../shared/protocol';
import {
  MAX_PLAYERS, MIN_PLAYERS, ROLE_INFO, TIMER_SPEEDS, phaseSeconds, roleSet, type Role, type Side, type TimerSpeed,
} from '../shared/rules';
import { call } from './socket';
import type { Run } from './App';

export function Lobby({ room, me, run, onLeave }: { room: RoomState; me: string; run: Run; onLeave: () => void }) {
  const isHost = room.hostId === me;
  const n = room.players.length;
  const joinUrl = `${location.origin}/?room=${room.code}`;
  const [qr, setQr] = useState('');

  useEffect(() => {
    QRCode.toDataURL(joinUrl, { margin: 1, width: 240 }).then(setQr, () => setQr(''));
  }, [joinUrl]);

  const share = async () => {
    if (navigator.share) {
      await navigator.share({ title: 'Join my Werewolf game', url: joinUrl }).catch(() => {});
    } else {
      await navigator.clipboard?.writeText(joinUrl);
    }
  };

  const valid = n >= MIN_PLAYERS && n <= MAX_PLAYERS;

  return (
    <div className="lobby stack">
      <div className="card join-box">
        <div>
          <div className="muted small">Room code</div>
          <div className="room-code">{room.code}</div>
          <button className="link" onClick={share}>Share link</button>
        </div>
        {qr && <img className="qr" src={qr} alt={`QR code to join room ${room.code}`} />}
      </div>

      <div className="card">
        <h2>Players ({n}/{MAX_PLAYERS})</h2>
        <ol className="seat-list">
          {room.players.map((p, i) => (
            <li key={p.id} className={p.connected ? '' : 'offline'}>
              <span className="seat-no">{i + 1}</span>
              <span className="grow">
                {p.name}
                {p.id === me && <span className="tag">you</span>}
                {p.id === room.hostId && <span className="tag">host</span>}
                {p.isBot && <span className="tag">bot</span>}
              </span>
              {isHost && p.id !== me && (
                <span className="seat-actions">
                  <button aria-label={`Remove ${p.name}`} onClick={() => run(() => call('kick', { playerId: p.id }))}>✕</button>
                </span>
              )}
            </li>
          ))}
        </ol>
        {import.meta.env.DEV && isHost && <BotControls room={room} run={run} />}
      </div>

      <div className="card">
        <div className="small"><strong>Time limits</strong></div>
        <div className="segmented" role="radiogroup" aria-label="Time limits">
          {(Object.keys(TIMER_SPEEDS) as TimerSpeed[]).map((speed) => (
            <button
              key={speed}
              role="radio"
              aria-checked={room.timerSpeed === speed}
              className={room.timerSpeed === speed ? 'chosen' : ''}
              disabled={!isHost}
              onClick={() => run(() => call('setTimers', { speed }))}
            >
              {TIMER_SPEEDS[speed].label}
            </button>
          ))}
        </div>
        <p className="muted small" style={{ marginBottom: 12 }}>{timerSummary(room.timerSpeed)}</p>
        {valid ? <Setup n={n} /> : <p className="muted">Waiting for players: you need {MIN_PLAYERS}–{MAX_PLAYERS}.</p>}
      </div>

      {isHost ? (
        <button className="primary big" disabled={!valid} onClick={() => run(() => call('startGame'))}>
          Start game
        </button>
      ) : (
        <p className="center muted">Waiting for the host to start…</p>
      )}
      <button className="link" onClick={onLeave}>Leave room</button>
    </div>
  );
}

/** Solo testing tools. Development only: the server refuses these calls in production. */
function BotControls({ room, run }: { room: RoomState; run: Run }) {
  const n = room.players.length;
  const add = (count: number) => run(() => call('addBots', { count }));
  const roles = [...new Set(roleSet(n))];
  const solo = room.players.filter((p) => !p.isBot).length === 1;
  return (
    <div className="bot-controls stack">
      <div className="row">
        <button disabled={n >= MAX_PLAYERS} onClick={() => add(1)}>Add bot</button>
        <button disabled={n >= MIN_PLAYERS} onClick={() => add(MIN_PLAYERS - n)}>Fill to {MIN_PLAYERS}</button>
      </div>
      {solo && roles.length > 0 && (
        <label className="field small">
          <span>Play as</span>
          <select
            value={room.playAs ?? ''}
            onChange={(e) => run(() => call('setPlayAs', { role: (e.target.value || null) as Role | null }))}
          >
            <option value="">Random</option>
            {roles.map((r) => <option key={r} value={r}>{ROLE_INFO[r].name}</option>)}
          </select>
        </label>
      )}
    </div>
  );
}

function Setup({ n }: { n: number }) {
  const counts = new Map<Role, number>();
  roleSet(n).forEach((r) => counts.set(r, (counts.get(r) ?? 0) + 1));
  const label = (r: Role, c: number) => `${c} ${c === 1 ? ROLE_INFO[r].name : r === 'werewolf' ? 'Werewolves' : `${ROLE_INFO[r].name}s`}`;
  const list = (side: Side) =>
    [...counts].filter(([r]) => ROLE_INFO[r].side === side).map(([r, c]) => label(r, c)).join(', ');
  return (
    <div className="stack small">
      <div><span className="village-text">Village:</span> {list('village')}</div>
      <div><span className="wolf-text">Against it:</span> {list('wolf')}</div>
    </div>
  );
}

function timerSummary(speed: TimerSpeed): string {
  if (speed === 'off') return 'No time limits.';
  const fmt = (phase: string) => {
    const secs = phaseSeconds(phase, speed)!;
    return secs >= 60 ? `${Math.round((secs / 60) * 10) / 10} min` : `${secs} s`;
  };
  return `Night ${fmt('night')} · discussion ${fmt('discussion')} · vote ${fmt('vote')}. ` +
    'When time runs out: missing votes abstain, the Seer and Doctor skip, and the Werewolves use their top pick.';
}
