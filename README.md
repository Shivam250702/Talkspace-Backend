# TalkSpace Backend

The API and real-time signalling server for TalkSpace, a voice-room app. Users sign in with a phone or email OTP, create rooms, and talk over WebRTC. This server handles auth, rooms, and the Socket.IO signalling and room state.

Frontend: [Shivam250702/TalkSpace](https://github.com/Shivam250702/TalkSpace)

## Stack

Node.js 22, Express 4, MongoDB (Mongoose 8), Socket.IO 4, JWT in httpOnly cookies, zod validation, pino logging, Jest + Supertest tests.

## Features

- **OTP sign-in by phone (Twilio) or email (SMTP).** The code is 6 digits, valid for 2 minutes, HMAC-signed so the server stays stateless, rate-limited, and never returned to the client.
- **Sessions.** Access token (1 h) and refresh token (30 d) live in httpOnly cookies. Refresh tokens rotate on every use, and each device keeps its own session.
- **Local development.** With `OTP_DEV_LOG=true` (never in production) the code is logged and also returned as `devOtp`, so the sign-in screen can show it.
- **Profiles.** Name, a 160-character bio and an optional photo (without one, the app shows a default avatar). Photos are decoded, re-encoded and cropped to 150×150, max 2 MB. A profile shows follower counts and the live rooms the person is in, never their phone or email.
- **Following.** Follow people; rooms with people you follow are listed first.
- **Blocking and reports.** A block hides each person's rooms from the other, stops the blocked person joining the blocker's rooms, and removes follows both ways. Reports (harassment, hate, spam, impersonation, other) are stored for review in the `reports` collection.
- **Scheduled rooms.** Pick a start time up to 30 days ahead. People tap "Notify me"; the host starts the room with one call, and everyone who asked is told. A scheduled room that never starts leaves the upcoming list 2 hours after its time.
- **Notifications.** "Someone you follow is live" and "the room you asked about started" go to every open tab over the socket, and by Web Push to browsers that opted in (needs `VAPID_*` keys; without them only in-app notices are sent).
- **Room types:**
  - `open`: listed publicly, stage-style. Listeners raise a hand to speak.
  - `social`: listed publicly, and everyone who joins can speak.
  - `private`: not listed. Join by invite link or code.
- **Live rooms.**
  - The server assigns roles (host, co-host, speaker, listener) and tracks mute state.
  - Raise hand (hands carry the time they went up, so they queue in order), and moderation: promote, demote, mute, remove (removed users can't rejoin). Co-hosts can moderate speakers and listeners; only the host can make co-hosts and end the room.
  - A description, and up to 3 pinned links (http/https only) that the host or co-hosts manage.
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
| GET | `/api/refresh?soft=1` | Rotates tokens from the refresh cookie. With `soft=1`, "not signed in" is a 200 `{ auth: false }` instead of a 401 |
| POST | `/api/logout` | Revokes this device's refresh token |
| GET | `/api/me` | Current user |
| POST | `/api/activate` | `{ name, avatar? }` (avatar as a data URL) |
| GET | `/api/rooms?q=` | Live open/social rooms, optional topic search |
| POST | `/api/rooms` | `{ topic, roomType, description?, scheduledFor? }` (ISO time; empty starts now) |
| GET | `/api/rooms/:id?code=` | One room (`code` needed for private rooms) |
| GET | `/api/rooms/invite/:code` | Resolve an invite code to a room |
| DELETE | `/api/rooms/:id` | End a room (owner only) |
| GET | `/api/rooms/upcoming` | Scheduled rooms, soonest first |
| POST | `/api/rooms/:id/start` | Start a scheduled room (owner only) |
| POST / DELETE | `/api/rooms/:id/subscribe?code=` | Ask, or stop asking, to be notified when it starts |
| PATCH | `/api/me` | `{ name?, bio?, avatar? }` |
| GET | `/api/users/:id` | Profile with counts, follow state and live rooms |
| GET | `/api/users/:id/followers`, `/following` | Lists |
| POST / DELETE | `/api/users/:id/follow` | Follow or unfollow |
| POST / DELETE | `/api/users/:id/block` | Block or unblock |
| GET | `/api/blocks` | People you blocked |
| POST | `/api/reports` | `{ userId, roomId?, reason, details? }` |
| GET | `/api/push/key` | `{ enabled, publicKey }` |
| POST / DELETE | `/api/push/subscribe` | Save or remove this browser's push subscription |

## Socket events

Names are in [actions.js](actions.js); keep the frontend copy identical. `join` takes `{ roomId, code? }` and acks with `{ ok, you, participants, chat }`. Moderation actions (`promote`, `demote`, `host-mute`, `kick`) and host-only ones (`make-cohost`, `remove-cohost`, `end-room`) take `{ userId }` and ack `{ ok, error? }`. `pin-link` takes `{ title, url }` and `unpin-link` `{ linkId }`; both broadcast `room-updated { links }`. Every socket also joins a personal `user:<id>` channel that receives `notification { kind, title, body, url, roomId }`.

## Deploying to Render

[render.yaml](render.yaml) is a Render Blueprint. It deploys the `main` branch, so merge first.

1. **Database.**
   - Create a MongoDB Atlas cluster and a database user with a fresh password.
   - Under Network Access, allow Render. The free plan has no fixed IP, so use `0.0.0.0/0` and rely on the password.
2. **Create the service.** In Render, choose New > Blueprint and pick this repo. Render generates the JWT and hash secrets and asks for the rest:
   - `DB_URL`: the Atlas connection string.
   - `CLIENT_ORIGINS`: the Netlify URL, e.g. `https://talkspace.netlify.app`, with no trailing slash.
   - Sign-in codes, at least one of these:
     - Twilio (`SMS_*`) for phone.
     - SMTP (`SMTP_*`, `MAIL_FROM`) for email. If outgoing SMTP is blocked on your plan, use a provider with an HTTP API.
   - Optional: `VAPID_*` for browser notifications (`npx web-push generate-vapid-keys`).
3. **Check it.** `https://<service>.onrender.com/api/health` should answer `{"status":"ok","db":true}`. Render uses the same path as its health check.

Notes:
- **Cookies.**
  - `COOKIE_SAMESITE=none` is needed while the site is on `netlify.app` and the API is on `onrender.com`, because those are different sites. Safari may still block these cookies.
  - With a custom domain for both, such as `app.example.com` and `api.example.com`, set `COOKIE_SAMESITE=lax` and sign-in works in every browser.
- **Development settings.** `OTP_DEV_LOG` is ignored when `NODE_ENV=production`. Never set `RATE_LIMIT_DISABLED` in production.
- **Free plan.**
  - The service sleeps after 15 idle minutes, so the first request afterwards takes up to a minute.
  - Avatars in `storage/` are lost on every deploy or restart. Add a disk (paid plans; see the comment in `render.yaml`) or move avatars to object storage.
- **Avatar links** use `RENDER_EXTERNAL_URL`, which Render sets itself. Set `BASE_URL` only when you put the API on a custom domain.

## Known limits

- **Single instance.** Room presence lives in memory. Running several API instances needs a Redis-backed presence store and the Socket.IO Redis adapter.
- **Mesh audio.** Each client connects to every other, which suits rooms of up to about 8 active participants. Larger rooms need an SFU (mediasoup or LiveKit). Add a TURN server for users behind strict NATs.
- **Local avatar storage.** Avatars are kept on disk under `storage/`. Mount it as a volume, or move it to S3/Cloudinary for production.
