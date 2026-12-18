import { io, type Socket } from 'socket.io-client';
import type { ClientToServer, ServerToClient, Session } from '../shared/protocol';

export const socket: Socket<ServerToClient, ClientToServer> = io({ autoConnect: true });

type Events = ClientToServer;
type PayloadOf<E extends keyof Events> = Parameters<Events[E]> extends [infer A, unknown] ? A : never;
type DataOf<E extends keyof Events> = Parameters<Events[E]> extends [...unknown[], infer F]
  ? F extends (res: infer R) => void ? (R extends { ok: true; data: infer D } ? D : never) : never
  : never;

/** Emits an event and resolves with its data, or rejects with the server's error message. */
export function call<E extends keyof Events>(
  event: E,
  ...payload: PayloadOf<E> extends never ? [] : [PayloadOf<E>]
): Promise<DataOf<E>> {
  return new Promise((resolve, reject) => {
    const ack = (res: { ok: true; data: DataOf<E> } | { ok: false; error: string }) =>
      res.ok ? resolve(res.data) : reject(new Error(res.error));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (socket.timeout(8000).emit as any)(event, ...payload, (err: Error | null, res: never) =>
      err ? reject(new Error('The server did not answer. Check your connection.')) : ack(res),
    );
  });
}

const KEY = 'werewolf.session';
export const savedSession = (): Session | null => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    return null;
  }
};
export const saveSession = (s: Session | null) =>
  s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY);
