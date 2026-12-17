'use strict';
// Room storage. Two interchangeable stores with the same two methods:
//   get(code) -> room object or null
//   cas(code, room, expectedRev) -> true if written. expectedRev 0 means "the room must not exist yet",
//   otherwise the stored room's `rev` must still equal expectedRev (optimistic concurrency: two players acting at the same
//   moment cannot overwrite each other, the loser re-reads and retries).
// Production uses Upstash Redis through its REST API (plain fetch, no dependency). The credentials come from environment
// variables set in the Vercel project; nothing secret lives in the repository.

const TTL_SECONDS = 24 * 3600;          // an abandoned room disappears a day after its last write

function memoryStore() {
  const m = new Map();
  return {
    kind: 'memory',
    async get(code) { const r = m.get(code); return r ? JSON.parse(r) : null; },
    async cas(code, room, expectedRev) {
      const cur = m.get(code);
      if (expectedRev === 0 ? cur != null : (cur == null || JSON.parse(cur).rev !== expectedRev)) return false;
      m.set(code, JSON.stringify(room)); return true;
    },
    _map: m,
  };
}

const CAS_LUA = "local cur = redis.call('GET', KEYS[1]) " +
  "if tonumber(ARGV[1]) == 0 then if cur then return 0 end " +
  "else if not cur then return 0 end if cjson.decode(cur).rev ~= tonumber(ARGV[1]) then return 0 end end " +
  "redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3]) return 1";

function upstashStore(url, token) {
  const call = async (cmd) => {
    const res = await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(cmd) });
    if (!res.ok) throw new Error('store ' + res.status);
    const j = await res.json();
    if (j.error) throw new Error('store: ' + j.error);
    return j.result;
  };
  const key = (code) => 'dd:room:' + code;
  return {
    kind: 'upstash',
    async get(code) { const r = await call(['GET', key(code)]); return r ? JSON.parse(r) : null; },
    async cas(code, room, expectedRev) {
      return (await call(['EVAL', CAS_LUA, '1', key(code), String(expectedRev), JSON.stringify(room), String(TTL_SECONDS)])) === 1;
    },
  };
}

function storeFromEnv(env) {
  env = env || process.env;
  const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL, token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
  return url && token ? upstashStore(url, token) : null;
}
module.exports = { memoryStore, upstashStore, storeFromEnv };
