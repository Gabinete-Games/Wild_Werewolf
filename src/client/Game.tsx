import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { PlayerAction, PlayerView, VoteRecord } from '../shared/engine';
import type { RoomState } from '../shared/protocol';
import { ROLE_INFO } from '../shared/rules';
import { call } from './socket';
import { MoonIcon, SunIcon, roleArt } from './art';
import type { Run } from './App';

type Props = { room: RoomState; receivedAt: number; me: string; run: Run };
type Name = (id: string) => string;
type Act = (action: PlayerAction) => void;

export function Game({ room, receivedAt, me, run }: Props) {
  const g = room.game!;
  const name: Name = (id) => g.seats.find((s) => s.id === id)?.name ?? '?';
  const isHost = room.hostId === me;
  const modal = useResultQueue(g);
  const daytime = g.phase === 'discussion' || g.phase === 'vote';
  const deadline: Deadline | null = room.deadline
    ? { endsAt: receivedAt + room.deadline.msLeft, totalMs: room.deadline.totalMs }
    : null;

  useEffect(() => {
    document.documentElement.dataset.theme = daytime ? 'day' : 'night';
    return () => { delete document.documentElement.dataset.theme; };
  }, [daytime]);

  if (g.phase === 'reveal') {
    return <Reveal g={g} name={name} endsAt={deadline?.endsAt ?? receivedAt} />;
  }

  return (
    <DeadlineContext.Provider value={deadline}>
      <div className="game stack">
        <Sky g={g} />
        {/* The key gives every phase a fresh panel, so no choice carries over from the last one. */}
        <ActionPanel key={`${g.phase}:${g.day}`} g={g} name={name} run={run} isHost={isHost} />
        <Players g={g} room={room} />
        {g.nights.length > 0 && <History g={g} name={name} />}
        {g.phase !== 'gameOver' && (
          <HoldToReveal label="Hold to see your role">
            <RoleCardView g={g} name={name} />
          </HoldToReveal>
        )}
        {isHost && g.phase !== 'gameOver' && (
          <button
            className="link danger"
            onClick={() => confirm('End this game for everyone and go back to the lobby?') && run(() => call('backToLobby'))}
          >
            End game
          </button>
        )}
        {modal.current && (
          <div className="modal-backdrop" onClick={modal.dismiss}>
            <div className="modal card" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
              {modal.current.kind === 'night'
                ? <NightResult killed={modal.current.killed} me={me} name={name} />
                : <VoteResult v={modal.current.vote} me={me} name={name} />}
              <button className="primary" onClick={modal.dismiss}>OK</button>
            </div>
          </div>
        )}
      </div>
    </DeadlineContext.Provider>
  );
}

// ---------------------------------------------------------------------------

interface Deadline { endsAt: number; totalMs: number }
const DeadlineContext = createContext<Deadline | null>(null);

function useNow(intervalMs = 250) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

/** Circular countdown for the current timed phase; red in the last 10 seconds. */
function Countdown({ deadline }: { deadline: Deadline }) {
  const now = useNow();
  const msLeft = Math.min(deadline.totalMs, Math.max(0, deadline.endsAt - now));
  const secs = Math.ceil(msLeft / 1000);
  const fraction = deadline.totalMs ? msLeft / deadline.totalMs : 0;
  const r = 20;
  const c = 2 * Math.PI * r;
  const label = secs >= 60 ? `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` : `${secs}`;
  return (
    <div className={`countdown-ring ${secs <= 10 ? 'urgent' : ''}`} role="timer" aria-label={`${secs} seconds left`}>
      <svg viewBox="0 0 48 48" width="48" height="48">
        <circle cx="24" cy="24" r={r} className="track" />
        <circle cx="24" cy="24" r={r} className="progress" strokeDasharray={c} strokeDashoffset={c * (1 - fraction)} />
      </svg>
      <span>{label}</span>
    </div>
  );
}

function Reveal({ g, name, endsAt }: { g: PlayerView; name: Name; endsAt: number }) {
  const now = useNow();
  const secs = Math.max(0, Math.ceil((endsAt - now) / 1000));
  return (
    <div className="reveal stack">
      <p className="center muted">Keep your screen to yourself</p>
      <RoleCardView g={g} name={name} />
      <p className="center countdown">Night falls in {secs}s</p>
    </div>
  );
}

function RoleCardView({ g, name }: { g: PlayerView; name: Name }) {
  const c = g.card;
  return (
    <div className={`role-card ${c.side}`}>
      <div className="role-art">
        <img src={roleArt(c.role, g.me)} alt="" draggable={false} />
        <div className="role-title">
          <div className="side-label">{c.side === 'village' ? 'On the side of the village' : 'On the side of the Werewolves'}</div>
          <div className="role-name">{c.name}</div>
        </div>
      </div>
      <p className="blurb">{c.blurb}</p>
      {c.pack && (
        <div className="sees">
          <div className="small">Your pack:</div>
          <div className="sees-names">{c.pack.length ? c.pack.map(name).join(', ') : 'you hunt alone'}</div>
        </div>
      )}
      {g.checks && g.checks.length > 0 && (
        <div className="sees">
          <div className="small">What you have seen:</div>
          <Checks g={g} name={name} />
        </div>
      )}
    </div>
  );
}

function Checks({ g, name }: { g: PlayerView; name: Name }) {
  return (
    <ul className="checks">
      {g.checks!.map((c) => (
        <li key={c.day}>
          {name(c.target)}: <strong className={c.isWerewolf ? 'wolf-text' : 'village-text'}>{c.isWerewolf ? 'Werewolf' : 'not a Werewolf'}</strong>
        </li>
      ))}
    </ul>
  );
}

function HoldToReveal({ label, children }: { label: string; children: ReactNode }) {
  const [shown, setShown] = useState(false);
  const hide = () => setShown(false);
  return (
    <div className="hold">
      {shown && <div className="hold-overlay">{children}</div>}
      <button
        className="hold-button"
        onPointerDown={(e) => { e.preventDefault(); setShown(true); }}
        onPointerUp={hide}
        onPointerLeave={hide}
        onPointerCancel={hide}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') setShown(true); }}
        onKeyUp={hide}
        onBlur={hide}
      >
        {label}
      </button>
    </div>
  );
}

function Sky({ g }: { g: PlayerView }) {
  const night = g.phase === 'night';
  const alive = g.seats.length - g.dead.length;
  return (
    <div className="sky">
      {night || g.phase === 'gameOver' ? <MoonIcon /> : <SunIcon />}
      <div>
        <h1>{g.phase === 'gameOver' ? 'Game over' : `${night ? 'Night' : 'Day'} ${g.day}`}</h1>
        <div className="muted small">{alive} of {g.seats.length} alive</div>
      </div>
    </div>
  );
}

function Players({ g, room }: { g: PlayerView; room: RoomState }) {
  const connected = new Map(room.players.map((p) => [p.id, p.connected]));
  const marked = g.phase === 'discussion' ? g.readyIds : g.phase === 'vote' ? g.votedIds : [];
  return (
    <div className="card stack">
      <h2>Players</h2>
      <ul className="players">
        {g.seats.map((s) => {
          const dead = g.dead.includes(s.id);
          const role = g.allRoles?.[s.id];
          return (
            <li key={s.id} className={dead ? 'dead' : ''}>
              {role && <img className="avatar" src={roleArt(role, s.id)} alt="" />}
              <span className="grow">
                <span className="player-name">{s.name}</span>
                {s.id === g.me && <span className="tag">you</span>}
                {dead && <span className="tag">dead</span>}
                {!connected.get(s.id) && <span className="tag">offline</span>}
                {role && <span className={`tag ${ROLE_INFO[role].side}`}>{ROLE_INFO[role].name}</span>}
              </span>
              {marked.includes(s.id) && <span className="check">{g.phase === 'vote' ? 'voted' : 'ready'} ✓</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ActionPanel({ g, name, run, isHost }: { g: PlayerView; name: Name; run: Run; isHost: boolean }) {
  const act: Act = (action) => { run(() => call('action', { action })); };

  if (g.phase === 'gameOver') {
    return (
      <Panel title={g.winner === 'village' ? 'The village wins!' : 'The Werewolves win!'} className={g.winner ?? ''}>
        <p>{g.winReason}.</p>
        {isHost ? (
          <button className="primary" onClick={() => run(() => call('backToLobby'))}>Back to lobby</button>
        ) : (
          <p className="muted small">The host can take everyone back to the lobby for another game.</p>
        )}
      </Panel>
    );
  }

  if (g.dead.includes(g.me)) {
    return (
      <Panel title="You are dead">
        <p>{{ night: 'The others are acting in the dark.', discussion: 'The village is talking.', vote: 'The village is voting.', reveal: '' }[g.phase]}</p>
        <p className="muted small">Keep watching, but say nothing and keep your role to yourself.</p>
      </Panel>
    );
  }

  switch (g.phase) {
    case 'night': return <NightPanel g={g} name={name} act={act} />;
    case 'discussion': return <DiscussionPanel g={g} name={name} act={act} />;
    case 'vote': return <VotePanel g={g} name={name} act={act} />;
    default: return null;
  }
}

function NightPanel({ g, name, act }: { g: PlayerView; name: Name; act: Act }) {
  const pick = (target: string) => act({ type: 'nightPick', target });
  const mine = g.myNightPick;

  if (g.card.role === 'werewolf') {
    const pack = g.card.pack!.filter((id) => !g.dead.includes(id));
    const picks = g.packPicks ?? [];
    const agreed = mine !== null && picks.length === pack.length && picks.every((p) => p.target === mine);
    return (
      <PickPlayer
        title="Choose a victim"
        prompt={pack.length ? 'Your pack must agree on one victim. You can change your pick until you do.' : 'Choose who dies tonight.'}
        options={g.nightTargets}
        name={name}
        current={mine}
        confirmLabel={mine ? 'Change victim' : 'Attack'}
        onConfirm={pick}
      >
        {pack.length > 0 && (
          <ul className="votes">
            {pack.map((id) => {
              const target = picks.find((p) => p.actor === id)?.target;
              return (
                <li key={id}>
                  <span className="grow">{name(id)}</span>
                  <span className={target ? 'wolf-text' : 'muted'}>{target ? `picks ${name(target)}` : 'choosing…'}</span>
                </li>
              );
            })}
          </ul>
        )}
        {mine && <p className="muted">{agreed ? `You attack ${name(mine)}. Waiting for the night to end.` : `You picked ${name(mine)}.`}</p>}
      </PickPlayer>
    );
  }

  if (mine) {
    const check = g.checks?.find((c) => c.day === g.day);
    return (
      <Panel title="Waiting for the night to end">
        {check ? (
          <p>
            {name(mine)} is <strong className={check.isWerewolf ? 'wolf-text' : 'village-text'}>{check.isWerewolf ? 'a Werewolf' : 'not a Werewolf'}</strong>.
          </p>
        ) : (
          <p>{g.card.role === 'doctor' ? `You are protecting ${mine === g.me ? 'yourself' : name(mine)}.` : `You suspect ${name(mine)}.`}</p>
        )}
        <p className="muted small">Only you can see this.</p>
      </Panel>
    );
  }

  const text = g.card.role === 'seer'
    ? { title: 'Choose someone to check', prompt: 'You will learn whether they are a Werewolf.', confirm: 'Check' }
    : g.card.role === 'doctor'
      ? {
        title: 'Choose someone to protect',
        prompt: 'If the Werewolves attack them tonight, they survive.' +
          (g.lastProtected && !g.dead.includes(g.lastProtected)
            ? ` You protected ${g.lastProtected === g.me ? 'yourself' : name(g.lastProtected)} last night, so not again tonight.` : ''),
        confirm: 'Protect',
      }
      : {
        title: 'Who do you suspect?',
        prompt: 'This has no effect and nobody sees it. Everyone taps at night, so nobody can tell who has a power.',
        confirm: 'Suspect',
      };
  return (
    <PickPlayer title={text.title} prompt={text.prompt} options={g.nightTargets} name={(id) => (id === g.me ? `${name(id)} (you)` : name(id))}
      confirmLabel={text.confirm} onConfirm={pick} />
  );
}

function DiscussionPanel({ g, name, act }: { g: PlayerView; name: Name; act: Act }) {
  const killed = g.nights[g.nights.length - 1]?.killed ?? null;
  const ready = g.readyIds.includes(g.me);
  return (
    <Panel title="Talk it over">
      <p>{killed ? <><strong>{name(killed)}</strong> was killed last night.</> : 'Nobody died last night.'} Who are the Werewolves?</p>
      <button className="primary" disabled={ready} onClick={() => act({ type: 'ready' })}>
        {ready ? 'You are ready to vote' : 'Ready to vote'}
      </button>
      <p className="muted small">{g.readyIds.length} of the {g.readyNeeded} needed are ready.</p>
    </Panel>
  );
}

function VotePanel({ g, name, act }: { g: PlayerView; name: Name; act: Act }) {
  const living = g.seats.filter((s) => !g.dead.includes(s.id));
  if (g.votedIds.includes(g.me)) {
    const waiting = living.filter((s) => !g.votedIds.includes(s.id)).map((s) => s.name);
    return (
      <Panel title="Your vote is in">
        <p>{g.myVote ? <>You voted for <strong>{name(g.myVote)}</strong>.</> : 'You abstained.'}</p>
        <p className="muted">Waiting for {waiting.join(', ')}.</p>
      </Panel>
    );
  }
  return (
    <PickPlayer
      title="Vote someone out"
      prompt="Whoever gets the most votes is eliminated. On a tie, nobody is. Votes are shown once everyone has voted."
      options={living.map((s) => s.id).filter((id) => id !== g.me)}
      name={name}
      confirmLabel="Vote"
      onConfirm={(target) => act({ type: 'vote', target })}
    >
      <button onClick={() => act({ type: 'vote', target: null })}>Abstain</button>
    </PickPlayer>
  );
}

function Panel({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  const deadline = useContext(DeadlineContext);
  return (
    <div className={`card stack panel ${className}`}>
      <div className="panel-head">
        <h2>{title}</h2>
        {deadline && <Countdown deadline={deadline} />}
      </div>
      {children}
    </div>
  );
}

function PickPlayer(props: {
  title: string; prompt: string; options: string[]; name: Name; confirmLabel: string; onConfirm: (id: string) => void;
  /** The choice already sent, when it can still be changed. */
  current?: string | null;
  children?: ReactNode;
}) {
  const [picked, setPicked] = useState<string | null>(props.current ?? null);
  return (
    <Panel title={props.title}>
      <p>{props.prompt}</p>
      <div className="choices">
        {props.options.map((id) => (
          <button key={id} aria-pressed={picked === id} className={picked === id ? 'chosen' : ''} onClick={() => setPicked(id)}>{props.name(id)}</button>
        ))}
      </div>
      <button className="primary" disabled={!picked || picked === props.current} onClick={() => picked && props.onConfirm(picked)}>
        {props.confirmLabel}
      </button>
      {props.children}
    </Panel>
  );
}

// ---------------------------------------------------------------------------

function NightResult({ killed, me, name }: { killed: string | null; me: string; name: Name }) {
  return (
    <div className="stack center">
      <div><SunIcon size={56} /></div>
      <h2>{killed === null ? 'Nobody died last night' : killed === me ? 'You were killed in the night' : `${name(killed)} was killed in the night`}</h2>
    </div>
  );
}

function VoteResult({ v, me, name }: { v: VoteRecord; me: string; name: Name }) {
  const counts = new Map<string, number>();
  for (const t of Object.values(v.votes)) if (t) counts.set(t, (counts.get(t) ?? 0) + 1);
  const tally = [...counts].sort((a, b) => b[1] - a[1]);
  return (
    <div className="stack">
      <h2>{v.eliminated === null ? 'Nobody was voted out' : v.eliminated === me ? 'You were voted out' : `${name(v.eliminated)} was voted out`}</h2>
      <p className="small muted">
        {tally.length ? tally.map(([id, c]) => `${name(id)} ${c}`).join(' · ') : 'Everyone abstained.'}
        {v.eliminated === null && tally.length > 0 && ' (tie)'}
      </p>
      <ul className="votes">
        {Object.entries(v.votes).map(([id, target]) => (
          <li key={id}>
            <span className="grow">
              {name(id)}
              {v.timedOut.includes(id) && <span className="tag">timed out</span>}
            </span>
            <span className={target ? '' : 'muted'}>{target ? name(target) : 'abstained'}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function History({ g, name }: { g: PlayerView; name: Name }) {
  return (
    <details className="card history" open={g.phase === 'gameOver' || undefined}>
      <summary>History</summary>
      {[...g.nights].reverse().map((n) => {
        const vote = g.votes.find((v) => v.day === n.day);
        const d = n.details;
        return (
          <div key={n.day} className="history-item small stack">
            {vote && (
              <div>
                <strong>Day {n.day}</strong> · {vote.eliminated ? `${name(vote.eliminated)} was voted out` : 'nobody was voted out'}
                <div className="muted">
                  {Object.entries(vote.votes).map(([id, t]) => `${name(id)} → ${t ? name(t) : 'abstained'}`).join(', ')}
                </div>
              </div>
            )}
            <div>
              <strong>Night {n.day}</strong> · {n.killed ? `${name(n.killed)} was killed` : 'nobody died'}
              {d && (
                <div className="muted">
                  Werewolves attacked {d.attacked ? name(d.attacked) : 'nobody'}
                  {d.protected && ` · Doctor protected ${name(d.protected)}`}
                  {d.checked && ` · Seer checked ${name(d.checked)}`}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </details>
  );
}

// ---------------------------------------------------------------------------

type Result = { kind: 'night'; killed: string | null } | { kind: 'vote'; vote: VoteRecord };

/** Queues a popup for each night or vote result that arrives while this screen is open. */
function useResultQueue(g: PlayerView) {
  const seen = useRef({ nights: g.nights.length, votes: g.votes.length });
  const [queue, setQueue] = useState<Result[]>([]);

  useEffect(() => {
    const add: Result[] = [
      ...g.votes.slice(seen.current.votes).map((vote): Result => ({ kind: 'vote', vote })),
      ...g.nights.slice(seen.current.nights).map((n): Result => ({ kind: 'night', killed: n.killed })),
    ];
    seen.current = { nights: g.nights.length, votes: g.votes.length };
    if (add.length) setQueue((q) => [...q, ...add]);
  }, [g]);

  return { current: queue[0], dismiss: () => setQueue((q) => q.slice(1)) };
}
