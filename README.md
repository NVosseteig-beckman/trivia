# Trivia

Live multiplayer trivia: the host puts a QR code on the projector, players join on their phones (scan, or type the
4-letter code), and everyone answers at once. Styled after the Beckman Coulter Life Sciences industrial design guide
(white surfaces, silver bottom bar, PMS 185 red accent, BCLS secondary palette, Montserrat), without the logo.

## Screens

| URL | Who | What |
|---|---|---|
| `/` | players | enter a game code |
| `/ABCD` | players | the QR code lands here: pick a name and avatar, then play |
| `/host` | host | pick a question set and game options, open the lobby |
| `/host/ABCD` | host (private) | live control: players and who has answered, live response breakdown, timer controls (±10 s, 10 s left, pause, end), reveal, skip, kick, live options, results CSV |
| `/display/ABCD` | projector (public) | QR/lobby, board, questions, timer, reveal, leaderboard, podium. `F` = full screen, `M` = mute |
| `/designer` | host | build question sets: classic or category board; multiple choice, true/false, free response, number, poll; per-question options; question bank and Open Trivia DB import; JSON import/export |

The host's private view is tied to the browser that created the game. **Remote** copies a link that unlocks it on another
device (for example, the host's phone).

## How a game runs

- **Formats**: *classic* (questions in order) or *board* (category columns, tiles 100–500, picked by the host or by the
  fastest correct player on their phone). The default set is the 30-tile **Holiday Category Board**.
- **Timer**: server-authoritative. When everyone has answered, it cuts to 10 s ("Everyone's in!"). This is configurable.
  The host can change it live.
- **Live responses** are always on the host view, and on the projector only when the host flips **On big screen** or
  sets "Always show live responses" when creating the game. Players never see others' answers.
- **Scoring**: points per question (or tile value), optional speed bonus (50–100%), optional penalty for wrong answers,
  closest guess wins number questions, and the host can mark free-text answers right or wrong after the fact.
- Phones reconnect automatically (screen locks, Wi-Fi blips) and resume with their score.
- Game options are one schema (`frontend/src/lib/meta.ts` `SETTINGS` + `backend/app/game.py` `DEFAULT_SETTINGS`);
  question types are a registry (`backend/app/questions.py` `TYPES` + `TYPE_INFO`), so new formats and options are
  small additions.

## Develop

```sh
# backend (Python 3.12+)
cd backend
python -m venv .venv && .venv/Scripts/pip install -r requirements.txt pytest   # (.venv/bin on macOS/Linux)
.venv/Scripts/python dev.py            # auto-reloads on code changes; add --lan to let phones on your network join

# frontend (Node 20+), proxies /api and /ws to :8000
cd frontend
npm install
npm run dev          # http://localhost:5173 ; use --host to test from phones on the same network
```

**Games survive restarts.** Every change is saved to `backend/.state/rooms.pickle` and restored on start, so a hot
reload (or a crash) doesn't end a game. Browsers reconnect by themselves, and the question clock keeps its deadline.
`dev.py` sets a 1 s graceful-shutdown timeout, because open WebSockets would otherwise stall uvicorn's reload. Set
`STATE_FILE=""` to keep games in memory only. While testing, the host's **🤖 Test bots** buttons add simulated players
who answer at random.

Tests: `cd backend && .venv/Scripts/python -m pytest -q` (game engine), then against a running server that serves the
built frontend (`npm run build` and uvicorn serves `frontend/dist`):
`python tests/e2e.py http://127.0.0.1:8000 [--set holiday-board]` (headless Edge: host + display + 4 phones, screenshots
in `tests/shots/`) and `python tests/load.py http://127.0.0.1:8000 150` (150 simulated phones).

## Deploy to Render (free)

1. Push this repo to GitHub.
2. In Render: **New → Blueprint**, pick the repo (it reads `render.yaml`: one free web service on the native Python runtime; the build also compiles the frontend with Node, which Render preinstalls).
3. Open `https://<service>.onrender.com/host`.

Notes on the free plan:
- It sleeps after 15 minutes with no traffic and takes about 30–60 s to wake. **Open the host page a minute before
  you start.** While a game is open, the clients' keepalive pings hold it awake.
- Games live in memory. A redeploy or restart ends running games, so don't deploy mid-game.
- Question sets you design are saved in the host's browser (localStorage). Export them as JSON to keep or share them.
  Built-in sets live in `backend/sets/*.json`.

## Questions

Built-in sets (129 questions, written for this audience and fact-checked) are in `backend/sets/`. Where to get more,
and the license terms, are in [docs/question-sources.md](docs/question-sources.md). In short: Open Trivia DB (CC BY-SA 4.0,
built into the designer's importer, attribution kept on each imported question) is the main free source. Review
imported questions before playing.
