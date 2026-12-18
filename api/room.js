'use strict';
// Vercel serverless function: every online-game request is a POST with a JSON body {op: ..., ...}.
// All the game logic is in src/room.js; this file only does transport, size limits and the store lookup.
const { handle } = require('../src/room.js');
const { storeFromEnv } = require('../src/store.js');

let store = null;
module.exports = async function (req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.statusCode = 405; return res.end(JSON.stringify({ ok: false, error: 'POST only' })); }
  store = store || storeFromEnv();
  if (!store) { res.statusCode = 503; return res.end(JSON.stringify({ ok: false, error: 'Online play is not set up on this server yet (no Redis connection).' })); }
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = null; } }
  if (body && JSON.stringify(body).length > 4096) body = null;
  const ip = String(req.headers['x-real-ip'] || (req.headers['x-forwarded-for'] || '').split(',')[0] || (req.socket && req.socket.remoteAddress) || '').trim();
  const out = await handle(store, body, Date.now(), { ip });
  res.statusCode = out.status; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(out.json));
};
