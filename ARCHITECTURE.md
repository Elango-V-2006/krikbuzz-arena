# How a ball reaches the stands

```mermaid
flowchart TD
  Clock[2.4 second timer] --> Engine[Cricket engine]
  Admin[Authorized simulation] --> Engine
  Engine --> TX[SQLite transaction]
  TX --> Hub[WebSocket hub]
  Hub --> Fans[Browser clients]
  Fans --> API[Express API]
  API --> TX
  API --> Model[Groq]
  Engine --> Model
  Model --> Hub
```

## Data and ordering

The service owns one match, demo. The delivery table uses an increasing seq primary key and a JSON snapshot containing batting, bowling, current over outcomes and the score. A restart continues from the latest snapshot when the database survives. The trade-off is repeated data. Fan email is unique. Sessions store a SHA-256 digest of a random bearer token, fan ID and expiry. Passwords use salted scrypt. Message rows store display name, text and ID. Pick has one primary key per fan, innings and over.

The server validates the next available over against the latest delivery. Even a wide opens the over. Only legal balls advance the overs counter. On closure the same transaction inserts the ball and awards 10, 3 or 0 points. A crash cannot commit a ball without settling that over.

## Walkthrough

1. On first visit the browser requests the last 30 deliveries. It opens /ws?matchId=demo&since=N with its highest sequence. The server reads rows above N in order synchronously on the same event loop as the timer. New broadcasts cannot interleave with that replay. The browser discards duplicates. Reconnection after a database reset checks the server cursor. Replay covers balls, while chat and rankings refresh from HTTP.
2. The model classifies questions into allowed intents. The server computes the answer from the stored innings snapshot. Unsupported questions receive a refusal. A wrong intent may show an unrelated fact. Commentary broadcasts a factual description first and appends a short model reaction by sequence later. Model reactions can still be inaccurate. Chat enforces five attempts per ten seconds per fan before inference.
3. At 100,000 fans, socket memory, outbound bandwidth and synchronous replay compete with the simulation. Slow consumers are disconnected. Move to a single fenced writer per match, Postgres with a unique match/sequence index, bounded replay pages, Redis streams and independent WebSocket workers. Subscribe before replay, buffer arrivals, then drain by sequence. Share rate limits across workers. Move inference to a bounded queue.

## API

GET /api/health and /api/matches are public. POST /api/auth/signup and /api/auth/login return token and user. Under /api/matches/demo use GET /balls?since=0, /leaderboard and /chat. POST /ask takes question. With Authorization Bearer token, POST /chat takes text, /predictions takes innings, over and bucket (0-5, 6-10 or 11+), and /simulate requires admin. Over numbers are one-based. WebSocket event types are ball, leaderboard, chat and commentary.
