// Astra 的离线部分。s 始终是赛道中心线里程，刹车距离则沿实际赛车线积分。
import { N, pts, nor, hw, curv, cumDist, grade, bank, LAP_LENGTH, isLinear } from "../track/geometry.js";
import { PHYS } from "../config.js";
import { plannedDecel } from "../car/braking.js";
import { planningTopSpeed } from "../car/powertrain.js";
import { clamp } from "../utils.js";

const PLAN = { margin: 1.45, lengthCost: 0.000035, grip: 0.95, brake: 0.98, smooth: 3 };

// 在每个法向截面上优化横移量。目标为 ∫(κ²/2 + λ) dl，兼顾弯道半径和路程。
// 先解大跨度的入弯/出弯位置，再逐层插点消除短波折角，避免把多个连续弯单独处理。
function optimizeLine(nodes) {
  const n = nodes.length;
  // 全油门环道不需要为增大弯道半径绕远。
  const flatOut = curv.every(k => Math.abs(k) * PHYS.maxSpeed[0] ** 2 < PHYS.latGrip);
  const lengthCost = flatOut ? 0.00045 : PLAN.lengthCost;
  const tx = new Float64Array(n), ty = new Float64Array(n), len = new Float64Array(n);
  const gx = new Float64Array(n), gy = new Float64Array(n), k = new Float64Array(n);
  const offset = new Float64Array(n), trial = new Float64Array(n);
  for (let step = 8; step >= 1; step /= 2) {
    if (step < 8) {
      for (let i = step; i < n; i += 2 * step) {
        offset[i] = (offset[i - step] + offset[(i + step) % n]) * 0.5;
      }
    }
    trial.set(offset);
    for (let iter = 0; iter < 90; iter++) {
      for (let i = 0; i < n; i += step) {
        const j = (i + step) % n, a = nodes[i], b = nodes[j];
        const dx = b.cx - a.cx + b.nx * trial[j] - a.nx * trial[i];
        const dy = b.cy - a.cy + b.ny * trial[j] - a.ny * trial[i];
        const l = len[i] = Math.max(0.1, Math.sqrt(dx * dx + dy * dy));
        tx[i] = dx / l;
        ty[i] = dy / l;
      }
      for (let i = 0; i < n; i += step) {
        const p = i === 0 ? n - step : i - step;
        k[i] = 2 * (tx[p] * ty[i] - ty[p] * tx[i]) / (len[p] + len[i]);
      }
      // 对每段的方向角和长度求偏导，合成为该段向量的梯度。
      for (let i = 0; i < n; i += step) {
        const j = (i + step) % n;
        const turn = (k[i] - k[j]) / len[i];
        const stretch = lengthCost - 0.25 * (k[i] * k[i] + k[j] * k[j]);
        gx[i] = stretch * tx[i] - turn * ty[i];
        gy[i] = stretch * ty[i] + turn * tx[i];
      }
      const momentum = iter / (iter + 3);
      for (let i = 0; i < n; i += step) {
        const p = i === 0 ? n - step : i - step;
        const a = nodes[i], bound = a.width - PLAN.margin;
        const grad = (gx[p] - gx[i]) * a.nx + (gy[p] - gy[i]) * a.ny;
        const l = Math.min(len[p], len[i]);
        const next = clamp(trial[i] - 0.055 * l * l * l * grad, -bound, bound);
        trial[i] = next + momentum * (next - offset[i]);
        offset[i] = next;
      }
    }
  }
  for (let i = 0; i < n; i++) {
    const a = nodes[i];
    a.lat = offset[i];
    a.x = a.cx + a.nx * a.lat;
    a.y = a.cy + a.ny * a.lat;
  }
}

function buildLine() {
  const n = Math.max(64, Math.round(LAP_LENGTH / 24) * 8);
  const ds = LAP_LENGTH / n;
  const nodes = [];
  let seg = 0;
  for (let i = 0; i < n; i++) {
    const s = i * ds;
    while (seg < N - 1 && cumDist[seg + 1] < s) seg++;
    const j = (seg + 1) % N;
    const t = (s - cumDist[seg]) / Math.max(1e-6, cumDist[seg + 1] - cumDist[seg]);
    const lerp = (a, b) => a + (b - a) * t;
    const nx = lerp(nor[seg].x, nor[j].x), ny = lerp(nor[seg].y, nor[j].y);
    const norm = Math.hypot(nx, ny) || 1;
    nodes.push({
      cx: lerp(pts[seg].x, pts[j].x), cy: lerp(pts[seg].y, pts[j].y),
      nx: nx / norm, ny: ny / norm, width: lerp(hw[seg], hw[j]),
      bank: lerp(bank[seg], bank[j]), grade: lerp(grade[seg], grade[j]),
      x: 0, y: 0, lat: 0, length: 0, k: 0, bend: 0,
    });
  }
  optimizeLine(nodes);
  const raw = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = nodes[(i + n - 1) % n], b = nodes[i], c = nodes[(i + 1) % n];
    const dx = b.x - a.x, dy = b.y - a.y, ex = c.x - b.x, ey = c.y - b.y;
    b.length = Math.hypot(ex, ey);
    raw[i] = 2 * Math.atan2(dx * ey - dy * ex, dx * ex + dy * ey) / (Math.hypot(dx, dy) + b.length);
    b.bend = Math.atan2(a.nx * c.ny - a.ny * c.nx, a.nx * c.nx + a.ny * c.ny) / (2 * ds);
  }
  for (let i = 0; i < n; i++) {
    const r = PLAN.smooth;
    for (let j = -r; j <= r; j++) nodes[i].k += raw[(i + j + n) % n] * (r + 1 - Math.abs(j));
    nodes[i].k /= (r + 1) ** 2;
  }
  return { nodes, n, ds, source: pts };
}

function speedPlan(line, grip, omega, top, perf, useGrip, slipstream = 0) {
  const { nodes, n } = line;
  const v2 = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const { k, bank } = nodes[i];
    const radius = 1 / Math.max(1e-6, Math.abs(k));
    const lateral = grip / Math.sqrt(1 + bank * bank) - Math.sign(k) * 9.81 * bank;
    v2[i] = Math.min(top * top, lateral * useGrip * radius, (omega * radius) ** 2);
  }
  // v² 反向传播两遍，让跨起终点的刹车区闭合。满刹仍有部分横向抓地。
  for (let m = 2 * n - 1; m >= 0; m--) {
    const i = m % n, j = (i + 1) % n, a = nodes[i];
    const q = Math.abs(a.k) * v2[j] / grip;
    const use = q * q <= PHYS.frictionLatFloor ? 1 : Math.sqrt(Math.max(0.04, 1 - q * q));
    const decel = plannedDecel(perf, Math.sqrt(v2[j]), slipstream) * PLAN.brake * use + 9.81 * a.grade;
    v2[i] = Math.min(v2[i], v2[j] + 2 * a.length * decel);
  }
  return v2;
}

let line;
const profiles = new WeakMap();
const draftProfiles = new WeakMap();
export function astraPlan(car, draft = false) {
  const perf = car.perf || {};
  const grip = perf.latGrip ?? PHYS.latGrip, omega = perf.maxOmega ?? PHYS.maxOmega;
  const top = planningTopSpeed(perf);
  const cache = draft ? draftProfiles : profiles;
  let plan = cache.get(car);
  if (plan?.source !== pts || plan.grip !== grip || plan.omega !== omega || plan.top !== top || plan.brakeMult !== perf.brakeMult) {
    if (isLinear) {
      // 直线赛沿用接管时的车道，避免并排发车后所有车向中心合流。
      const lane = (car.x - pts[0].x) * nor[0].x + (car.y - pts[0].y) * nor[0].y;
      plan = { lane, grip, omega, top };
    } else {
      if (line?.source !== pts) line = buildLine();
      const v2 = speedPlan(line, grip, omega, top, perf, PLAN.grip);
      plan = { line, v2, grip, omega, top };
      if (draft) {
        // 有车时留出横向机动余量，并按最强尾流反算另一条制动包络。
        plan.wakeV2 = speedPlan(line, grip, omega, top, perf, PLAN.grip, PHYS.maxSlipstream);
        plan.clearV2 = speedPlan(line, grip, omega, top, perf, 0.99);
      }
    }
    plan.draft = draft;
    plan.source = pts;
    plan.brakeMult = perf.brakeMult;
    cache.set(car, plan);
  }
  return plan;
}

export function sample(plan, s, point = {}, slipstream = 0, clear = false) {
  if (isLinear) {
    const { x: nx, y: ny } = nor[0];
    point.x = pts[0].x + s * ny + plan.lane * nx;
    point.y = pts[0].y - s * nx + plan.lane * ny;
    point.nx = nx;
    point.ny = ny;
    point.lat = plan.lane;
    point.width = hw[0];
    point.k = point.bend = point.accel = 0;
    point.limit = plan.top;
    return point;
  }
  const { line } = plan;
  const v2 = clear && !slipstream && plan.clearV2 ? plan.clearV2 : plan.v2;
  const { nodes, n, ds } = line;
  const u = ((s % LAP_LENGTH + LAP_LENGTH) % LAP_LENGTH) / ds;
  const i = Math.floor(u), t = u - i, j = (i + 1) % n;
  const a = nodes[i], b = nodes[j];
  point.x = a.x + t * (b.x - a.x);
  point.y = a.y + t * (b.y - a.y);
  point.nx = a.nx + t * (b.nx - a.nx);
  point.ny = a.ny + t * (b.ny - a.ny);
  point.lat = a.lat + t * (b.lat - a.lat);
  point.width = a.width + t * (b.width - a.width);
  point.k = a.k + t * (b.k - a.k);
  point.bend = a.bend + t * (b.bend - a.bend);
  let from = v2[i], to = v2[j];
  if (slipstream > 0 && plan.wakeV2) {
    const weight = Math.min(1, slipstream / PHYS.maxSlipstream);
    from += weight * (plan.wakeV2[i] - from);
    to += weight * (plan.wakeV2[j] - to);
  }
  point.limit = Math.sqrt(from + t * (to - from));
  point.accel = (to - from) / (2 * a.length);
  return point;
}
