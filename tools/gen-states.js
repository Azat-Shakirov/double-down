'use strict';
// Regenerates src/states.json (one simplified SVG outline per state used on the board).
// Needs the public-domain map data, which is not a project dependency:
//   npm i --no-save us-atlas topojson-client   then   node tools/gen-states.js
const fs = require('fs'); const path = require('path');
const topojson = require('topojson-client');
const atlas = require('us-atlas/states-10m.json');
const { TILES } = require('../src/engine');
const want = [...new Set(TILES.filter((t) => t.t === 'prop').map((t) => t.state))];
const feats = topojson.feature(atlas, atlas.objects.states).features;
const dp = (pts, tol) => {                       // Douglas-Peucker
  if (pts.length < 3) return pts;
  const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1];
  let md = 0, mi = 0; const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1e-9;
  for (let i = 1; i < pts.length - 1; i++) { const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / len; if (d > md) { md = d; mi = i; } }
  if (md <= tol) return [pts[0], pts[pts.length - 1]];
  return dp(pts.slice(0, mi + 1), tol).slice(0, -1).concat(dp(pts.slice(mi), tol));
};
const out = {};
for (const name of want) {
  const f = feats.find((x) => x.properties.name === name); if (!f) throw new Error('missing ' + name);
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  let minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
  polys.forEach((p) => p[0].forEach(([x, y]) => { minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y); }));
  const k = Math.cos(((miny + maxy) / 2) * Math.PI / 180);          // flatten longitude so shapes are not stretched
  const w = (maxx - minx) * k, h = maxy - miny, s = 88 / Math.max(w, h), ox = (100 - w * s) / 2, oy = (100 - h * s) / 2;
  const proj = ([x, y]) => [ox + (x - minx) * k * s, oy + (maxy - y) * s];
  let d = '';
  for (const p of polys) {
    const pts = p[0].map(proj); let far = 1, fd = 0;                 // a closed ring has no chord: split it at the point farthest from the start
    pts.forEach((q, i) => { const d = Math.hypot(q[0] - pts[0][0], q[1] - pts[0][1]); if (d > fd) { fd = d; far = i; } });
    const ring = dp(pts.slice(0, far + 1), 0.3).slice(0, -1).concat(dp(pts.slice(far), 0.3).slice(0, -1));
    if (ring.length < 4) continue;
    // keep islands only if they are visible at tile size
    const area = Math.abs(ring.reduce((a, [x, y], i) => { const [x2, y2] = ring[(i + 1) % ring.length]; return a + (x * y2 - x2 * y); }, 0) / 2);
    if (area < 6) continue;
    d += 'M' + ring.map(([x, y]) => x.toFixed(1) + ' ' + y.toFixed(1)).join('L') + 'Z';
  }
  out[name] = d;
}
fs.writeFileSync(path.join(__dirname, '../src/states.json'), JSON.stringify(out));
console.log('wrote src/states.json', Object.keys(out).length, 'states', (JSON.stringify(out).length / 1024).toFixed(1) + ' KB');
