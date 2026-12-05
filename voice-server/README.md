# Pilikia Link Voice Server

A small WebSocket **signaling** server for Pilikia Link. It lets people who are
connected to the same node (for example `*PILIKIA*`) hear each other's real
voice over WebRTC.

**No audio passes through this server.** It only introduces the users in a room
to each other so their browsers/phones can connect peer-to-peer and send voice
directly to one another. Rooms are keyed by node id, so each node is its own
room.

Standalone Pilikia Link network only — this server never connects to, bridges,
or talks to any other radio network.

## What it does

- `GET /health` returns `{"ok": true}` — used by DigitalOcean to check the app is up.
- WebSocket messages: `join` / `leave` / `offer` / `answer` / `ice-candidate` /
  `talking` (PTT state, so other users light their RX indicator).
- Logs every join and leave to stdout, so you can see who is online in the
  DigitalOcean runtime logs.

## How to put it online — DigitalOcean App Platform, $5/month

You do this once, on your own computer. Nothing here is deployed yet.

### 1. Put this folder on GitHub

1. In your `pilikia` repo (GitHub, user `wh6vp230-ship-it`), upload this whole
   folder as `voice-server/` in the repo root, so the repo has:
   - `voice-server/server.js`
   - `voice-server/package.json`
   - `voice-server/README.md`
2. Commit to `main`.

### 2. Create the app in DigitalOcean

1. Go to https://cloud.digitalocean.com/apps and tap **Create App**.
2. Choose **GitHub**, pick the `wh6vp230-ship-it/pilikia` repo, branch `main`.
3. DigitalOcean finds the source — set the **source directory** to
   `/voice-server`.
4. It should detect Node.js. Check these settings:
   - **Run command:** `npm start` (this runs `node server.js`)
   - **HTTP port:** leave as DigitalOcean sets it (the server reads the
     `PORT` it is given — do not hardcode a port)
   - **Plan:** Basic, **$5/month** (`apps-s-1vcpu-0.5gb`)
5. No environment variables are needed. The server reads `PORT` from
   DigitalOcean automatically.
6. Tap **Create Resources**. Wait for the build and deploy to finish
   (a few minutes).

### 3. Health check

In the app's **Settings → Health Checks**, or just open the app URL in a
browser:

```
https://YOUR-APP-NAME.ondigitalocean.app/health
```

You should see `{"ok":true,...}`. If you see that, the server is up.

### 4. Plug the URL into Pilikia Link

1. Copy your app URL, for example:
   `https://pilikia-link-voice-xxxxx.ondigitalocean.app`
2. Open Pilikia Link (web, Windows, Mac, or Android), go to the **Sysop
   panel**, and paste that URL into the **Voice server URL** field.
3. **Important:** the URL starts with `https://` — Pilikia Link turns it into
   a secure WebSocket (`wss://`) by itself. Just paste the `https://` address
   as shown; do not add `/health` or anything after it.

That is all. Everyone who pastes the same URL and connects to the same node
can now hear each other while holding PTT.

## How to test it (before you tell anyone)

1. Open Pilikia Link on two devices (for example your MacBook and your
   Android phone).
2. On both, paste the voice server URL in the Sysop panel.
3. On both, connect to the same node — `*PILIKIA*`.
4. Allow the microphone when the browser asks.
5. Hold PTT on one device and talk — the other device should light its RX
   indicator, show your callsign, and play your voice through its speaker.
6. Let go of PTT — you should hear the courtesy beep on the other device.

## If voice does not connect

- Check the URL is pasted exactly, starting with `https://`, with nothing
  after it.
- Check the app is running in DigitalOcean (runtime logs show
  `Pilikia Link voice server listening on port ...`).
- Check both devices are connected to the **same** node.
- Check the microphone permission is allowed in the browser.
- Both devices must be able to reach the internet — voice goes directly
  between them, so a very strict network (some workplaces, hotels) can
  block it.

## Running it on your own computer (test only)

```bash
cd voice-server
npm install
npm start
```

Then open `http://localhost:8080/health` in a browser — you should see
`{"ok":true,...}`. This is only for testing; the real server lives on
DigitalOcean as above.
