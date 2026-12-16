import { clamp } from "../utils.js";

// 同一物理帧可能包含多次子步。每对物体只保留最重的一次接触，持续滑擦独立计时。
const pairs = [];
export const impacts = [];
let clock = 0;
let kicks = new WeakMap();
export let impactVersion = 0;

export function addContact(a, b, hit) {
  if (a.finished || a.retired || a.ghostHidden || b?.finished || b?.retired || b?.ghostHidden) return;
  let pair = pairs.find(p => (p.a === a && p.b === b) || (b && p.a === b && p.b === a));
  if (!pair) {
    pair = { a, b, nextRub: 0, lastHit: -Infinity, last: -Infinity, closing: 0 };
    pairs.push(pair);
  }
  const start = clock - pair.last > 0.16 || pair.pending?.strike > 0;
  const peak = hit.closing > pair.closing + 3.5 && clock - pair.lastHit > 0.16;
  pair.last = clock;
  pair.closing = hit.closing;
  const strike = start || peak ? 1 - Math.exp(-Math.max(0, hit.closing - 0.45) / 11) : 0;
  const rub = clock >= pair.nextRub ? clamp((hit.slip - 1.1) / 16, 0, 1) ** 0.62 : 0;
  if (strike < 0.015 && !rub) return;
  if (strike > 0) pair.lastHit = clock;
  if (rub > 0) pair.nextRub = clock + 0.084;
  const previous = pair.pending;
  if (!previous || strike > previous.strike) {
    pair.pending = { ...hit, a, b, strike, rub: Math.max(rub, previous?.rub || 0) };
  } else previous.rub = Math.max(rub, previous.rub);
}

function kick(car, hit, sign) {
  const last = kicks.get(car);
  if (last && last.time === clock && last.force > hit.strike) return;
  kicks.set(car, { time: clock, force: hit.strike, x: hit.nx * sign, y: hit.ny * sign });
}

// 弹簧的衰减回摆只作用于可见车身和跟车镜头，轮胎接地点保持在路面。
export function impactMotion(car) {
  const k = kicks.get(car);
  if (!k || clock - k.time >= 0.42) return null;
  const t = clock - k.time;
  const amplitude = k.force * Math.exp(-10.5 * t) * Math.sin(42 * t + 0.75);
  return { x: k.x * amplitude, y: k.y * amplitude, amplitude };
}

export function updateImpacts(dt) {
  clock += dt;
  impacts.length = 0;
  for (let i = pairs.length - 1; i >= 0; i--) {
    const p = pairs[i];
    if (p.pending) {
      const h = p.pending;
      impacts.push(h);
      if (h.strike > 0.035) {
        kick(h.a, h, 1);
        if (h.b) kick(h.b, h, -1);
      }
      p.pending = null;
    } else if (clock - p.last > 0.3) pairs.splice(i, 1);
  }
}

export function clearImpacts() {
  clock = 0;
  impacts.length = pairs.length = 0;
  kicks = new WeakMap();
  impactVersion++;
}
