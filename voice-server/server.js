// Pilikia Link voice server — WebSocket SIGNALING ONLY.
// No audio passes through this server. Rooms are keyed by node id
// (e.g. *PILIKIA*, *PACIFIC*). Clients in the same room exchange
// WebRTC offers/answers/ICE peer-to-peer (mesh); this server only
// relays those messages and tells the room who is talking.
//
// Message protocol (all JSON):
//   Client -> server:
//     { type: 'join', room, callsign }
//     { type: 'leave' }
//     { type: 'offer', to, offer }            // WebRTC offer, relayed to peer `to`
//     { type: 'answer', to, answer }          // WebRTC answer, relayed to peer `to`
//     { type: 'ice-candidate', to, candidate }// ICE candidate, relayed to peer `to`
//     { type: 'talking', talking: true|false }// PTT state, broadcast to the room
//   Server -> client:
//     { type: 'joined', id, room, peers: [{ id, callsign }] }
//     { type: 'peer-joined', id, callsign }
//     { type: 'peer-left', id, callsign }
//     { type: 'offer'|'answer'|'ice-candidate', from, ... }  // relayed, with sender id
//     { type: 'talking', id, callsign, talking }
//     { type: 'error', message }
//
// Standalone Pilikia Link network only. This server never connects to,
// bridges, or talks to any other radio network.

const http = require('http');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8080;

// rooms: Map<roomName, Map<peerId, { ws, callsign }>>
const rooms = new Map();
let nextId = 1;

const server = http.createServer((req, res) => {
  if (req.url === '/health' || req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, service: 'pilikia-link-voice', rooms: rooms.size }));
    return;
  }
  res.writeHead(404);
  res.end();
});

const wss = new WebSocketServer({ server });

function send(ws, msg) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

function peersIn(room) {
  const r = rooms.get(room);
  if (!r) return [];
  return [...r.entries()].map(([id, p]) => ({ id, callsign: p.callsign }));
}

function broadcast(room, msg, exceptId) {
  const r = rooms.get(room);
  if (!r) return;
  for (const [id, p] of r) {
    if (id !== exceptId) send(p.ws, msg);
  }
}

wss.on('connection', (ws) => {
  const peerId = 'peer-' + (nextId++);
  let room = null;
  let callsign = '';

  function leaveRoom() {
    if (!room) return;
    const members = rooms.get(room);
    if (members) {
      members.delete(peerId);
      broadcast(room, { type: 'peer-left', id: peerId, callsign }, peerId);
      console.log(`[leave] ${callsign} (${peerId}) <- ${room} (${members.size} left)`);
      if (members.size === 0) rooms.delete(room);
    }
    room = null;
  }

  ws.on('message', (data) => {
    let msg;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }

    if (msg.type === 'join') {
      room = String(msg.room || '').trim();
      callsign = (String(msg.callsign || 'UNKNOWN').trim().toUpperCase() || 'UNKNOWN').slice(0, 16);
      if (!room) {
        send(ws, { type: 'error', message: 'join needs a room' });
        return;
      }
      if (!rooms.has(room)) rooms.set(room, new Map());
      const members = rooms.get(room);
      // Tell the new peer who is already in the room (before adding them).
      send(ws, { type: 'joined', id: peerId, room, peers: peersIn(room) });
      members.set(peerId, { ws, callsign });
      broadcast(room, { type: 'peer-joined', id: peerId, callsign }, peerId);
      console.log(`[join] ${callsign} (${peerId}) -> ${room} (${members.size} in room)`);
      return;
    }

    // Everything below needs a joined room first.
    if (!room) return;

    if (msg.type === 'leave') {
      leaveRoom();
      return;
    }

    if (msg.type === 'offer' || msg.type === 'answer' || msg.type === 'ice-candidate') {
      const target = rooms.get(room) && rooms.get(room).get(msg.to);
      if (target) send(target.ws, { ...msg, from: peerId });
      return;
    }

    if (msg.type === 'talking') {
      broadcast(room, { type: 'talking', id: peerId, callsign, talking: !!msg.talking }, peerId);
      return;
    }
  });

  ws.on('close', leaveRoom);
  ws.on('error', () => {});
});

server.listen(PORT, () => {
  console.log(`Pilikia Link voice server listening on port ${PORT}`);
});
