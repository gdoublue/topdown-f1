import { maxWheelSlip } from "../car/grassTraction.js";
import { snapshotThrottle } from "../car/kartEffects.js";
import { HZ, CHUNK, STRIDE, MAX_BYTES, MAX_EVENTS, PRESENT, CRASH, FINISHED, GHOST, wrap } from "./timeline.js";

const mix = (a, b, t) => a + (b - a) * t;

// 只拷贝渲染需要的量，不保留联机身份、脚本、物理对象或持续增长的对象数组。
function pose(row, c) {
  row.x = c.x;
  row.y = c.y;
  row.rd = c.raceDist || 0;
  row.a = wrap(c.angle);
  row.v = c.speed;
  row.steer = c.inSteer || 0;
  row.lap = c.lap || 1;
  row.best = c.best || 0;
  row.flags = (c.inBrake & 3) | (snapshotThrottle(c) ? 4 : 0) | (Math.min(31, Math.round(maxWheelSlip(c))) << 3);
  row.status = (c.retired || c.ghostHidden ? 0 : PRESENT) | (c.crash ? CRASH : 0)
    | (c.finished ? FINISHED : 0) | (c.ghostAlpha < 1 ? GHOST : 0);
  row.heading = c.crash ? Math.atan2(c.crash.vy, c.crash.vx) : 0;
  row.roll = c.crash ? wrap(c.crash.roll) : 0;
  row.h = c.crash?.h || 0;
}

function write(d, p, a, b, t, car, frame) {
  // 复位与重连时不能把赛车沿直线穿过半条赛道。
  if ((a.status ^ b.status) & PRESENT || Math.abs(b.x - a.x) + Math.abs(b.y - a.y) > 15) t = 1;
  const q = t < .5 ? a : b;
  // 只在刷新个人最快圈的那一帧追加计时，不扩展每车每帧的二进制格式。
  if (q.best > 0 && (!car.bests.length || q.best < car.bests.at(-1)[1])) {
    car.bests.push([frame, q.best]);
  }
  d.setInt32(p, Math.round(mix(a.x, b.x, t) * 100), true);
  d.setInt32(p + 4, Math.round(mix(a.y, b.y, t) * 100), true);
  d.setInt32(p + 8, Math.round(mix(a.rd, b.rd, t) * 100), true);
  d.setInt16(p + 12, Math.round(wrap(a.a + wrap(b.a - a.a) * t) * 10000), true);
  d.setInt16(p + 14, Math.round(mix(a.v, b.v, t) * 10), true);
  d.setInt8(p + 16, Math.round(Math.max(-1, Math.min(1, mix(a.steer, b.steer, t))) * 127));
  d.setUint8(p + 17, q.flags);
  d.setUint8(p + 18, q.lap);
  d.setUint8(p + 19, q.status);
  if (q.status & CRASH) {
    d.setInt16(p + 20, Math.round(q.heading * 10000), true);
    d.setInt16(p + 22, Math.round(q.roll * 10000), true);
    d.setUint16(p + 24, Math.round(Math.max(0, Math.min(6, q.h)) * 1000), true);
  }
}

function competing(c) {
  return !c.finished && !c.retired && !c.ghostHidden && !c.pit && !c.crash &&
    !(c.ghostAlpha < 1) && !(c.netAge > 350) && c.speed > 1;
}

// 进度来自服务器，远端显示位置还包含插值延迟。进度用来排除套圈，
// 车身纵向间距用来定位真正并排的一帧。先落后、再并排、再稳定领先才算一次。
function detect(meta, cars, states, dt) {
  const me = cars[meta.player];
  if (!me || meta.events.length >= MAX_EVENTS) return;
  const active = competing(me);
  const cos = Math.cos(me.angle), sin = Math.sin(me.angle);
  for (let i = 0; i < cars.length; i++) {
    const c = cars[i], s = states[i];
    if (c === me) continue;
    const dx = me.x - c.x, dy = me.y - c.y, rd = me.raceDist - c.raceDist;
    const gap = dx * cos + dy * sin;
    if (!active || !competing(c) || !(Math.abs(rd) < 55) || dx * dx + dy * dy > 45 * 45 ||
        Math.abs(wrap(me.angle - c.angle)) > 1.3 || Math.abs(gap - s.last) > 10) {
      s.behind = s.ahead = s.cross = 0;
    } else if (gap <= -2 && rd < 0) {
      s.behind += dt;
      s.ahead = s.cross = 0;
    } else if (s.behind >= .18) {
      if (gap >= 0 && s.last < 0 && dx * dx + dy * dy < 14 * 14) s.cross = meta.frames - 1;
      if (gap < 0) s.cross = 0;
      s.ahead = s.cross && gap >= 2 && rd > 0 ? s.ahead + dt : 0;
      if (s.ahead >= .35) {
        meta.events.push({ frame: s.cross, other: i });
        s.behind = s.ahead = s.cross = 0;
        if (meta.events.length >= MAX_EVENTS) return;
      }
    }
    s.last = gap;
  }
}

export function createRecorder(cars, trackId, laps) {
  const meta = {
    hz: HZ, trackId, laps, frames: 0, events: [], cuts: [], highlights: false, truncated: false,
    player: cars.findIndex(c => c.isPlayer),
    cars: cars.map(c => ({
      id: c.id, number: String(c.number),
      name: String(c.nickname || (c.isPlayer ? c.team : c.driverShort) || c.shortName || "").slice(0, 48),
      code: String(c.driverCode || "").slice(0, 12), seat: c.seat || 0, bests: [],
    })),
  };
  const blocks = [], width = cars.length * STRIDE;
  const states = cars.map(() => ({ behind: 0, ahead: 0, cross: 0, last: 0 }));
  let previous = cars.map(() => ({})), current = cars.map(() => ({}));
  let view, elapsed = 0;
  return {
    // 使用模拟步长，倍速与渲染帧率不改变回放速度。
    sample(dt, final = false) {
      if (meta.truncated) return;
      const step = dt * HZ;
      for (let i = 0; i < cars.length; i++) pose(current[i], cars[i]);
      if (!meta.frames) {
        for (let i = 0; i < cars.length; i++) pose(previous[i], cars[i]);
      } else elapsed += step;
      // 冲线恰好落在两个采样点之间时，补上最后的过线姿态。
      const through = final ? Math.ceil(elapsed - 1e-6) : elapsed;
      while (meta.frames <= through + 1e-6) {
        const index = meta.frames % CHUNK;
        if (!index) {
          if ((blocks.length + 1) * CHUNK * width > MAX_BYTES) { meta.truncated = true; return; }
          const bytes = new Uint8Array(width * CHUNK);
          blocks.push(bytes);
          view = new DataView(bytes.buffer);
        }
        const t = step > 0 ? Math.min(1, 1 - (elapsed - meta.frames) / step) : 1;
        for (let i = 0; i < cars.length; i++) {
          write(view, index * width + i * STRIDE, previous[i], current[i], t, meta.cars[i], meta.frames);
        }
        meta.frames++;
      }
      detect(meta, cars, states, dt);
      const temp = current;
      current = previous;
      previous = temp;
    },
    finish() {
      cars.forEach((c, i) => {
        if (c.finished && !c.retired && c.total > 0) meta.cars[i].total = c.total;
      });
      meta.events.sort((a, b) => a.frame - b.frame);
      return meta.frames > 1 ? { meta, blocks } : null;
    },
  };
}
