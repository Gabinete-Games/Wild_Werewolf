# Wild Werewolf

Online Werewolf for 5–15 players, one phone each. The host creates a room and the others join by scanning its
QR code or typing the 4-letter code.

## Rules used

- One Seer, one Doctor, and 1 Werewolf (5–6 players), 2 (7–11) or 3 (12–15); everyone else is a Villager.
- **Night:** everyone acts at once. Villagers tap a "suspect" with no effect, so tapping gives no role away. The
  Werewolves must agree on a victim; the Seer checks a player; the Doctor protects one (themselves included, but
  never the same player two nights in a row).
- **Day:** talk out loud until more than half the living players are ready or time runs out, then everyone votes.
  Whoever gets the most votes is eliminated; abstentions do not count, and a tie eliminates nobody.
- A death does not reveal the player's role. All roles are shown when the game ends.
- The village wins when no Werewolf is left; the Werewolves win when they are at least as many as the others.
- Time limits (Off / Fast / Normal / Relaxed) are set in the lobby. When time runs out, missing votes abstain, the
  Seer and Doctor skip, and the Werewolves use their top pick (a tied one at random, or nobody if none picked).

Card art credits: `CREDITS.md`.

## Run locally

```sh
npm install
npm run dev        # server on :3000, client on :5173 (open http://<your-LAN-ip>:5173 on phones)
npm test           # engine, bot and room tests
npm run typecheck
```

Production: `npm run build && npm start` serves the app and the socket server on `$PORT` (default 3000).

### Testing alone

With `npm run dev`, create a room and press **Fill to 5** (or **Add bot**) in the lobby, then start the game. Bots play
their own turns, a second or two apart. While you are the only human, **Play as** picks the role you are dealt.
Both are off in production (`NODE_ENV=production`).

## Deploy (Render, free tier)

Push the repo to GitHub, then in Render choose **New → Blueprint** and pick the repo; `render.yaml` sets it up.
Free instances sleep when idle, so the first visit after a while takes about 30 s, and a restart ends running games.

## Layout

- `src/shared/` rules, engine and bots (pure, no I/O) plus the client/server message types.
- `src/server/` Express + Socket.IO; rooms live in memory; each player only receives their own view.
- `src/client/` React (Vite) mobile UI.
