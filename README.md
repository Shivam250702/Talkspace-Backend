# TalkSpace Backend

The API and real-time signalling server for TalkSpace, a voice-room app. Users sign in with a phone or email OTP, create rooms, and talk over WebRTC. This server handles auth, rooms, and the Socket.IO signalling and room state.

Frontend: [Shivam250702/TalkSpace](https://github.com/Shivam250702/TalkSpace)

## Stack

Node.js 22, Express 4, MongoDB (Mongoose 8), Socket.IO 4, JWT in httpOnly cookies, zod validation, pino logging, Jest + Supertest tests.

## Features

- **OTP sign-in by phone (Twilio) or email (SMTP).** The code is 6 digits, valid for 2 minutes, HMAC-signed so the server stays stateless, rate-limited, and never returned to the client.
- **Sessions.** Access token (1 h) and refresh token (30 d) live in httpOnly cookies. Refresh tokens rotate on every use, and each device keeps its own session.
- **Profile.** Set a name and avatar. Avatars are decoded, re-encoded and cropped to 150×150, max 2 MB.
- **Room types:**
  - `open`: listed publicly, stage-style. Listeners raise a hand to speak.
  - `social`: listed publicly, and everyone who joins can speak.
  - `private`: not listed. Join by invite link or code.
- **Live rooms.**
  - The server assigns roles (host, speaker, listener) and tracks mute state.
  - Raise hand, and host controls: promote, demote, mute, remove (removed users can't rejoin), end room.
  - Text chat (the last 50 messages are replayed to people who join late) and emoji reactions.
  - Live participant counts.
- **Housekeeping.** Rooms empty for 5 minutes end on their own. Search by topic.
- **Security.**
  - Sockets are authenticated from the cookie, and identity always comes from the token.
  - Signalling is only relayed between sockets in the same room.
  - Helmet, CORS allow-list, input validation on every endpoint, and a central error handler.

## Getting started

```bash
cp .env.example .env      # fill in DB_URL and three random secrets
npm install
npm run dev               # http://localhost:5500
```

With Docker (API + MongoDB):

```bash
cp .env.example .env      # secrets still needed; DB_URL is set by compose
docker compose up
```

In development, leave Twilio/SMTP blank and set `OTP_DEV_LOG=true`: the OTP is printed in the server log instead of sent. This is ignored when `NODE_ENV=production`.

Generate secrets with `openssl rand -hex 32`.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start with nodemon |
| `npm start` | Start for production |
| `npm test` | Jest suite (spins up an in-memory MongoDB, no setup needed) |
| `npm run lint` | ESLint |

## Environment

See [.env.example](.env.example). Required: `DB_URL`, `JWT_ACCESS_TOKEN_SECRET`, `JWT_REFRESH_TOKEN_SECRET`, `HASH_SECRET`. Set `CLIENT_ORIGINS` to your frontend URL(s). If the frontend and API are on different sites, set `COOKIE_SAMESITE=none` and serve both over HTTPS. Set `TRUST_PROXY=1` behind a load balancer.

## HTTP API

All room endpoints need a signed-in, activated user.

| Method | Path | |
|---|---|---|
| GET | `/api/health` | Liveness + DB status |
| POST | `/api/send-otp` | `{ phone }` or `{ email }` → `{ hash }` |
| POST | `/api/verify-otp` | `{ phone \| email, otp, hash }` → sets cookies, `{ user }` |
| GET | `/api/refresh` | Rotates tokens from the refresh cookie |
| POST | `/api/logout` | Revokes this device's refresh token |
| GET | `/api/me` | Current user |
| POST | `/api/activate` | `{ name, avatar }` (avatar as a data URL) |
| GET | `/api/rooms?q=` | Live open/social rooms, optional topic search |
| POST | `/api/rooms` | `{ topic, roomType }` |
| GET | `/api/rooms/:id?code=` | One room (`code` needed for private rooms) |
| GET | `/api/rooms/invite/:code` | Resolve an invite code to a room |
| DELETE | `/api/rooms/:id` | End a room (owner only) |

## Socket events

Names are in [actions.js](actions.js); keep the frontend copy identical. `join` takes `{ roomId, code? }` and acks with `{ ok, you, participants, chat }`. Host actions (`promote`, `demote`, `host-mute`, `kick`, `end-room`) take `{ userId }` and ack `{ ok, error? }`.

## Known limits

- **Single instance.** Room presence lives in memory. Running several API instances needs a Redis-backed presence store and the Socket.IO Redis adapter.
- **Mesh audio.** Each client connects to every other, which suits rooms of up to about 8 active participants. Larger rooms need an SFU (mediasoup or LiveKit). Add a TURN server for users behind strict NATs.
- **Local avatar storage.** Avatars are kept on disk under `storage/`. Mount it as a volume, or move it to S3/Cloudinary for production.
