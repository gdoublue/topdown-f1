import { N, isLinear, cumDist, LAP_LENGTH, hw } from "../track/geometry.js";
import { barrierLine } from "../track/barriers.js";
import { applyWallContact, contactAt, footprint, radius } from "./contact.js";
import { clamp } from "../utils.js";

// 沿相邻墙段扫过车身投影。只挡从场内越过墙面的一侧，场外复位或老存档可返回。
export function resolveWallContact(car, oldX, oldY, near, fx) {
  const travel = Math.hypot(car.x - oldX, car.y - oldY);
  if (near.d + travel < hw[near.i] - 1) return;
  const body = footprint(car);
  let best = null, pushX = 0, pushY = 0;
  for (const side of [-1, 1]) {
    const wall = barrierLine(side);
    // 按距离搜索，兼容长直路和发卡弯不同的采样间隔。
    for (const dir of [-1, 1]) {
      let i = near.i;
      for (let k = 0; k < N; k++) {
        if (dir < 0) i--;
        if (isLinear && (i < 0 || i >= N - 1)) break;
        i = (i + N) % N;
        const j = (i + 1) % N, a = wall[i], b = wall[j];
        const ds = Math.abs(cumDist[dir < 0 ? j : i] - near.s);
        if ((isLinear ? ds : Math.min(ds, LAP_LENGTH - ds)) > 24 + travel * 2) break;
        if (dir > 0) i = j;
        if (a.open) continue;
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        if (len < 1e-5) continue;
        const tx = (b.x - a.x) / len, ty = (b.y - a.y) / len;
        const nx = -side * ty, ny = side * tx;
        const support = radius(body, nx, ny);
        const before = (oldX - a.x) * nx + (oldY - a.y) * ny + support;
        const depth = (car.x - a.x) * nx + (car.y - a.y) * ny + support;
        if (depth <= 0 || before > 0.35) continue;
        // 转向时投影尺寸也会发生变化。取最先压墙的车身角，平行时使用侧面中点。
        const t = before < 0 ? -before / (depth - before) : 0;
        const x = oldX + t * (car.x - oldX), y = oldY + t * (car.y - oldY);
        const face = d => Math.abs(d) < 0.015 ? 0 : Math.sign(d);
        const l = body.length * face(body.fx * nx + body.fy * ny);
        const w = body.width * face(body.fx * ny - body.fy * nx);
        const along = (x + l * body.fx - w * body.fy - a.x) * tx +
          (y + l * body.fy + w * body.fx - a.y) * ty;
        const span = (l === 0 ? body.length : 0) + (w === 0 ? body.width : 0) + 0.04;
        if (along < -span || along > len + span) continue;
        // 折角处可能同时碰到相邻两面。只补足尚未推出的距离，声音仍只发一次。
        const extra = depth + 0.001 - (pushX * nx + pushY * ny);
        if (extra > 0) {
          pushX += nx * extra;
          pushY += ny * extra;
        }
        if (best && best.depth >= depth) continue;
        const u = clamp(along, 0, len);
        best = { depth, nx, ny, x: a.x + tx * u, y: a.y + ty * u, material: a.material };
      }
    }
  }
  if (!best) return;
  const { nx, ny, x, y, material } = best;
  car.x -= pushX;
  car.y -= pushY;
  const hit = contactAt(car, null, x, y, nx, ny, material);
  fx?.addContact?.(car, null, hit);
  applyWallContact(car, hit);
}
