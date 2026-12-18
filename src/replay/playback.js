import { readCrash } from "../net/stateCodec.js";
import { CHUNK, HZ, STRIDE, PRESENT, CRASH, GHOST, FINISHED, wrap } from "./timeline.js";

// 按目标帧直接读取相邻两个样本，拖到比赛末尾也无需从头模拟。
export function makeSampler({ meta, blocks }) {
  const views = blocks.map(b => new DataView(b.buffer, b.byteOffset, b.byteLength));
  const cuts = new Set(meta.cuts);
  const width = STRIDE * meta.cars.length;
  // 旧文件只存了冲线标记。按需二分第一次冲线，跳到最后一帧也不必扫描整场。
  const finish = [];
  function firstFinish(i, high) {
    let low = 0;
    while (low < high) {
      const mid = (low + high) >> 1;
      const status = views[Math.floor(mid / CHUNK)].getUint8(mid % CHUNK * width + i * STRIDE + 19);
      if (status & FINISHED) high = mid;
      else low = mid + 1;
    }
    return low;
  }
  return function sample(cars, frame) {
    const f = Math.floor(frame);
    const g = cuts.has(f + 1) ? f : Math.min(f + 1, meta.frames - 1);
    const a = views[Math.floor(f / CHUNK)], b = views[Math.floor(g / CHUNK)];
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      const p = f % CHUNK * width + i * STRIDE, q = g % CHUNK * width + i * STRIDE;
      const x = a.getInt32(p, true), y = a.getInt32(p + 4, true);
      const dx = b.getInt32(q, true) - x, dy = b.getInt32(q + 4, true) - y;
      const angle = a.getInt16(p + 12, true) / 10000;
      const da = wrap(b.getInt16(q + 12, true) / 10000 - angle);
      const v = a.getInt16(p + 14, true) / 10, dv = b.getInt16(q + 14, true) / 10 - v;
      const flags = a.getUint8(p + 17), status = a.getUint8(p + 19);
      const teleport = dx * dx + dy * dy > 1000 * 1000;
      const t = teleport ? 0 : frame - f;
      c.x = (x + dx * t) / 100;
      c.y = (y + dy * t) / 100;
      c.angle = wrap(angle + da * t);
      c.speed = v + dv * t;
      c.raceDist = a.getInt32(p + 8, true) / 100;
      c.lap = a.getUint8(p + 18);
      c.yawRate = teleport ? 0 : da * HZ;
      c.gLat = Math.abs(c.speed * c.yawRate) / 9.81;
      c.accel = teleport ? 0 : dv * HZ;
      c.inSteer = c.steer = a.getInt8(p + 16) / 127;
      c.inBrake = flags & 3;
      c.braking = c.inBrake > 0;
      c.inUp = !!(flags & 4);
      c.finished = !!(status & FINISHED);
      c.ghostHidden = !(status & PRESENT);
      c.retired = c.ghostHidden && c.finished;
      c.finishFrame = c.finished ? (finish[i] ??= firstFinish(i, f)) : null;
      const record = meta.cars[i];
      c.total = c.finished ? record.total || null : null;
      c.best = null;
      if (record.bests) {
        for (const [at, time] of record.bests) {
          if (at > f) break;
          c.best = time;
        }
      }
      c.ghostAlpha = status & GHOST ? .45 : 1;
      const slip = flags >> 3;
      c.wheelSlip = slip ? { fl: 0, fr: 0, rl: slip, rr: slip } : null;
      c.crash = status & CRASH ? readCrash([
        a.getInt16(p + 20, true) / 10000, a.getInt16(p + 22, true) / 10000,
        a.getUint16(p + 24, true) / 1000,
      ], c.speed) : null;
    }
  };
}
