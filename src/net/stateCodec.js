// v2 高频状态帧。普通位姿长度不变，失控时额外发送运动方向、翻滚角和抬升高度。
// 18 字节头：类型/版本、比赛 UUID、行数。控制消息继续走可靠 JSON。
export const STATE_CODEC = 2;
export const MAX_STATE_QUEUE = 16 * 1024;
const CAR = 0x11, BUNDLE = 0x12, SNAP = 0x13;
const HEADER = 18, POSE = 20, INFO = 15, CLOCK = 34;
const CRASH = 6;
const phases = ["loading", "countdown", "racing", "finished"];

export function crashPose(car) {
  const c = car.crash;
  return c ? [Math.atan2(c.vy, c.vx), Math.atan2(Math.sin(c.roll), Math.cos(c.roll)), c.h] : undefined;
}

export function readCrash(pose, speed) {
  if (!Array.isArray(pose) || pose.length !== 3 || !pose.every(Number.isFinite)) return null;
  const [heading, roll, h] = pose;
  if (Math.abs(heading) > 3.142 || Math.abs(roll) > 3.142 || h < 0 || h > 6) return null;
  return { vx: Math.cos(heading) * speed, vy: Math.sin(heading) * speed, roll, h };
}

function writeCrash(d, p, pose) {
  d.setInt16(p, Math.round(pose[0] * 10000));
  d.setInt16(p + 2, Math.round(pose[1] * 10000));
  d.setUint16(p + 4, Math.round(pose[2] * 1000));
}

function readAngles(d, p) {
  return [d.getInt16(p) / 10000, d.getInt16(p + 2) / 10000, d.getUint16(p + 4) / 1000];
}

function writePose(d, p, st, x, y, a, v) {
  d.setFloat64(p, st);
  d.setInt32(p + 8, Math.round(x * 100));
  d.setInt32(p + 12, Math.round(y * 100));
  d.setInt16(p + 16, Math.round(Math.atan2(Math.sin(a), Math.cos(a)) * 10000));
  d.setInt16(p + 18, Math.round(v * 10));
}

function readPose(d, p) {
  return {
    st: d.getFloat64(p), x: d.getInt32(p + 8) / 100, y: d.getInt32(p + 12) / 100,
    a: d.getInt16(p + 16) / 10000, v: d.getInt16(p + 18) / 10,
  };
}

function writeInfo(d, p, c, pose = true) {
  d.setUint8(p, c.lap);
  d.setInt32(p + 1, c.rd);
  d.setUint32(p + 5, c.tot);
  d.setUint32(p + 9, c.best);
  // 高三位按 4 m/s 一档传递草地轮速差，普通状态及旧版解码器不受影响。
  const spin = Math.min(7, Math.max(0, Math.round((c.ws || 0) / 4)));
  d.setUint8(p + 13, (c.b & 3) | (c.u ? 4 : 0) | (c.fin ? 8 : 0) | (pose ? 16 : 0) | (spin << 5));
  d.setInt8(p + 14, Math.round(c.s * 100));
}

function readInfo(d, p) {
  const bits = d.getUint8(p + 13);
  return {
    lap: d.getUint8(p), rd: d.getInt32(p + 1), tot: d.getUint32(p + 5), best: d.getUint32(p + 9),
    b: bits & 3, u: (bits >> 2) & 1, fin: (bits >> 3) & 1, s: d.getInt8(p + 14) / 100,
    ...(bits >> 5 ? { ws: (bits >> 5) * 4 } : {}),
  };
}

export function createStateCodec(raceId, ids) {
  const uuid = raceId.replaceAll("-", "");
  if (!/^[0-9a-f]{32}$/i.test(uuid) || !Array.isArray(ids)) throw new Error("Invalid race header");
  const key = Uint8Array.from(uuid.match(/../g), hex => parseInt(hex, 16));
  const slots = new Map(ids.map((id, i) => [id, i]));

  function frame(type, count, size) {
    const d = new DataView(new ArrayBuffer(HEADER + size));
    d.setUint8(0, type);
    new Uint8Array(d.buffer).set(key, 1);
    d.setUint8(17, count);
    return d;
  }

  function encode(msg) {
    if (msg.raceId !== raceId) throw new Error("Wrong race");
    if (msg.t === "car_state") {
      const d = frame(CAR, 1, POSE + INFO + (msg.cr ? CRASH : 0));
      writePose(d, HEADER, msg.st, msg.x, msg.y, msg.angle, msg.speed);
      writeInfo(d, HEADER + POSE, msg);
      if (msg.cr) writeCrash(d, HEADER + POSE + INFO, msg.cr);
      return d.buffer;
    }
    if (msg.t === "peers_bundle") {
      const size = msg.c.reduce((n, row) => n + 1 + POSE + (row[6] ? CRASH : 0), 0);
      const d = frame(BUNDLE, msg.c.length, size);
      let p = HEADER;
      for (const [id, st, x, y, a, v, cr] of msg.c) {
        d.setUint8(p++, slots.get(id) | (cr ? 128 : 0));
        writePose(d, p, st, x, y, a, v);
        p += POSE;
        if (cr) { writeCrash(d, p, cr); p += CRASH; }
      }
      return d.buffer;
    }
    // 真人位置主要走合包，每五个快照补一次完整位置；AI 每个快照都有位置。
    const full = msg.tick % 5 === 0;
    const hasPose = c => full || c.i.startsWith("ai:");
    let size = CLOCK;
    for (const c of msg.cars) size += 1 + INFO + (hasPose(c) ? POSE + (c.cr ? CRASH : 0) : 0);
    const d = frame(SNAP, msg.cars.length, size);
    d.setUint32(HEADER, msg.tick);
    d.setFloat64(HEADER + 4, msg.ts);
    d.setFloat64(HEADER + 12, msg.wall);
    d.setFloat64(HEADER + 20, msg.goAt);
    d.setFloat32(HEADER + 28, msg.countdown);
    d.setUint8(HEADER + 32, phases.indexOf(msg.state));
    d.setUint8(HEADER + 33, msg.lights);
    let p = HEADER + CLOCK;
    for (const c of msg.cars) {
      d.setUint8(p++, slots.get(c.i) | (hasPose(c) && c.cr ? 128 : 0));
      writeInfo(d, p, c, hasPose(c));
      p += INFO;
      if (hasPose(c)) {
        writePose(d, p, c.st, c.x, c.y, c.a, c.v);
        p += POSE;
        if (c.cr) { writeCrash(d, p, c.cr); p += CRASH; }
      }
    }
    return d.buffer;
  }

  function decode(raw, uplink = false) {
    const d = ArrayBuffer.isView(raw)
      ? new DataView(raw.buffer, raw.byteOffset, raw.byteLength) : new DataView(raw);
    if (d.byteLength < HEADER) return null;
    const type = d.getUint8(0), n = d.getUint8(17);
    for (let k = 0; k < key.length; k++) if (d.getUint8(k + 1) !== key[k]) return null;
    if (uplink) {
      const extra = d.byteLength - HEADER - POSE - INFO;
      if (type !== CAR || n !== 1 || (extra !== 0 && extra !== CRASH)) return null;
      const { st, x, y, a, v } = readPose(d, HEADER);
      if (!Number.isFinite(st) || st <= 0) return null;
      const msg = { t: "car_state", raceId, st, x, y, angle: a, speed: v, ...readInfo(d, HEADER + POSE) };
      if (extra) msg.cr = readAngles(d, HEADER + POSE + INFO);
      return msg;
    }
    if (n > ids.length) return null;
    let p = HEADER;
    if (type === BUNDLE) {
      const c = [];
      for (let i = 0; i < n; i++) {
        if (p + 1 + POSE > d.byteLength) return null;
        const slot = d.getUint8(p++), id = ids[slot & 127];
        if (!id) return null;
        const { st, x, y, a, v } = readPose(d, p);
        c.push([id, st, x, y, a, v]);
        p += POSE;
        if (slot & 128) {
          if (p + CRASH > d.byteLength) return null;
          c[i].push(readAngles(d, p));
          p += CRASH;
        }
      }
      return p === d.byteLength ? { t: "peers_bundle", raceId, c } : null;
    }
    if (type !== SNAP || d.byteLength < HEADER + CLOCK) return null;
    const msg = {
      t: "snapshot", raceId, tick: d.getUint32(p), ts: d.getFloat64(p + 4),
      wall: d.getFloat64(p + 12), goAt: d.getFloat64(p + 20), countdown: d.getFloat32(p + 28),
      state: phases[d.getUint8(p + 32)], lights: d.getUint8(p + 33), cars: [],
    };
    p += CLOCK;
    for (let i = 0; i < n; i++) {
      if (p + 1 + INFO > d.byteLength) return null;
      const slot = d.getUint8(p++), id = ids[slot & 127];
      if (!id) return null;
      const c = { i: id, ...readInfo(d, p) };
      const pose = d.getUint8(p + 13) & 16;
      p += INFO;
      if (pose) {
        if (p + POSE > d.byteLength) return null;
        Object.assign(c, readPose(d, p));
        p += POSE;
        if (slot & 128) {
          if (p + CRASH > d.byteLength) return null;
          c.cr = readAngles(d, p);
          p += CRASH;
        }
      }
      msg.cars.push(c);
    }
    return p === d.byteLength && msg.state ? msg : null;
  }
  return { encode, decode };
}
