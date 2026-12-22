# Letter Rip

A live party game for 2 to 10 phones. A category goes up, and on your turn you say something that fits it out loud, then rip off the letter it starts with. Ripped letters are gone, the clock is short, and the last player in wins the round.

Letter Rip is an original game in the word-against-the-clock tradition, with its own name, artwork, categories and rules for challenges and fresh sheets.

## Rules

- **Turns:** 10 seconds by default. Run out and you're out for the round.
- **Challenges:** anyone but the player who gave it can challenge the latest answer. The clock stops and everyone votes. A majority against it knocks the player out and puts the letter back; a tie means it counts. If your challenge fails, you can't make another that round.
- **Fresh sheet:** when every letter is gone, a new sheet goes up and the clock runs 25% shorter.
- **Winning:** first to 3 rounds by default.
- **Host settings:** seconds per turn, rounds to win, easy or tricky categories, whether to include Q, X, Y and Z, and your own categories.

Joining mid-game deals you into the next round. A dropped connection keeps its seat for 8 seconds.

## Run it locally

You need two terminals: one for the game server, one for the website.

```bash
npm install
```

```bash
npm run party
```

```bash
npm run dev
```

Open http://localhost:3000. To try multiplayer on one computer, open the room link in a private window (each browser counts as one player).

```bash
npm test
```

## Deploy

**Cloudflare** runs the game server (a Worker with one Durable Object per room) and **Netlify** serves the website.

1. **Game server.** In GitHub, open *Settings → Secrets and variables → Actions* and add `CLOUDFLARE_API_TOKEN` (made from the **Edit Cloudflare Workers** template) and `CLOUDFLARE_ACCOUNT_ID`. Then run *Actions → Deploy game server → Run workflow*. After that it redeploys itself when server code changes on `main`.
2. **Website.** In Netlify, choose *Add new project → Import an existing project* and pick this repo. `netlify.toml` has the settings. If the Worker's address isn't the one in `NEXT_PUBLIC_PARTYKIT_HOST` there, change it.

## Layout

- `src/game/engine.ts`: all the rules, as one pure function; tests sit next to it
- `src/game/categories.ts`: the built-in categories
- `party/server.ts`: the room server, which owns the clock and checks every tap
- `src/components/`: the lobby and game screens
