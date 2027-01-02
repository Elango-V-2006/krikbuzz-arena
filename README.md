# Krikbuzz Live · Arena

A phone-first cricket match centre for the India AI Open. Chennai and Bengaluru alternate simulated 20-over innings. Each ball arrives every 2.4 seconds during active service. The scorecard is public. Sign in to predict the next over and join chat.

## Follow one delivery

Start with the [innings simulator](./cricket.js), then follow the event through the [Node.js server](./app.js) to the [browser scorecard](./web/match.js). The [inference layer](./intelligence.js) handles language features separately from scoring.

| To explore | Try this |
| --- | --- |
| Public scorecard | Watch a ball arrive and compare the score with the over history. |
| Fan predictions | Make a next-over pick, then check the leaderboard after the over ends. |
| Match questions | Ask “Last ball?” and compare the answer with the latest delivery. |

[Architecture decisions](./ARCHITECTURE.md) · [Integration tests](./arena.test.js)

## Run locally

Use Node 24 with built-in SQLite.

    npm ci
    cp .env.example .env
    node --env-file=.env app.js

Open http://localhost:3000. Run `npm test` for isolated tests on port 18472. They use an in-memory database, a random admin password and no external AI calls.

## Test logins

- Fan: click Sign in. Enter a new display name, email and a unique password of six or more characters, then Sign up. Log in again with the same email and password. No email verification or shared account.
- Admin: set ADMIN_EMAIL and ADMIN_PASSWORD before the first start with a fresh email and database. Use the normal login. Existing fans are never promoted by changing these variables. Keep credentials out of Git.
- For Render use Node 24, build with npm ci and start with npm start. Use /api/health. Supply GROQ_API_KEY in Environment to enable inference. GROQ_MODEL is optional. A free sleeping host may cold start and lose local SQLite on restart or redeployment. For durable hosting place DB_PATH on a persistent volume.

## Feature status

- Fan and admin roles, hashed passwords, expiring bearer tokens, live scorecard, ordered replay, next-over picks and cumulative leaderboard, moderated chat, Ask the match and asynchronous commentary.
- Groq receives delivery fields, chat text for moderation and questions for intent classification. Without a working key or during provider errors, the app uses factual play descriptions, keyword moderation and a limited question parser. Filters can miss abuse. Example questions include “Who is the top scorer?”, “What is the run rate?” and “Last ball?”.
- Bonus: speech input on supporting browsers with microphone permission, offline last-viewed scorecard after one online load. Realtime interactions require a connection. No push alerts, multi-instance Redis or generated innings recap.
- Simulator models singles, doubles, triples, boundaries, wickets, wides and simple no-balls. It loops innings without chase targets. Three points means the adjacent bucket. A pick for an unplayed over is void if the innings ends early.

## AI usage log

OpenAI ChatGPT/Codex generated the new implementation, interface, tests and documentation from the supplied brief and ran local tests. Groq is the optional runtime inference provider. Review the decisions and limitations in [ARCHITECTURE.md](ARCHITECTURE.md) before the walkthrough.
