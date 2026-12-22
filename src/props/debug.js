// Test-mode helper: ?pv=barn:40:3:0.6 parks the truck near the nearest feature of that kind and aims the camera at it.
// kind : distance m : camera height m : azimuth rad : index (0 = nearest) : look-at height m
import { groundHeight } from '../core/world.js';

export function debugView(ctx, api, spec) {
  if (!ctx.test) return; spec ||= new URLSearchParams(location.search).get('pv'); if (!spec) return;
  const [kind, D = 40, H = 2, az = 0.6, idx = 0, look = 3] = spec.split(':').map((v, i) => (i ? +v : v)), c = ctx.car, all = [];
  for (const S of api.sections.values()) {
    for (const p of S.marks[kind] || []) all.push(p);
    for (const r of S.rigid) if (r.kind === kind) all.push([r.x, r.z]);
    if (/^v\d$/.test(kind)) for (const t of S.trees) if (t.v === +kind[1]) all.push([t.x, t.z]);
  }
  if (!all.length) { console.warn('props debug: no ' + kind); return; }
  all.sort((a, b) => Math.abs(a[1] - c.z) - Math.abs(b[1] - c.z)); const [x, z] = all[Math.min(idx, all.length - 1)];
  const front = ctx.storm.distance, X = x + Math.sin(az) * D, Z = z + Math.cos(az) * D;
  c.reset(Z); c.x = X; c.y = groundHeight(X, Z); ctx.storm.place(front);
  const y = c.y + H, ty = groundHeight(x, z) + look; ctx.params.cam = [0, H, 0]; ctx.params.yaw = Math.atan2(X - x, Z - z); ctx.params.pitch = Math.atan2(ty - y, D);
}
