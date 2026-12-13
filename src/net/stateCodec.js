// v1 高频状态帧。大端，按局固定槽位，不因中途离开/观战而重新编号。
// 18 字节头：类型/版本、比赛 UUID、行数。控制消息继续走可靠 JSON。
export const STATE_CODEC = 1;
export const MAX_STATE_QUEUE = 16 * 1024;
const CAR = 0x11, BUNDLE = 0x12, SNAP = 0x13;
const HEADER = 18, POSE = 20, INFO = 15, CLOCK = 34;
const phases = ["loading", "countdown", "racing", "finished"];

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
  d.setUint8(p + 13, (c.b & 3) | (c.u ? 4 : 0) | (c.fin ? 8 : 0) | (pose ? 16 : 0));
  d.setInt8(p + 14, Math.round(c.s * 100));
}

function readInfo(d, p) {
  const bits = d.getUint8(p + 13);
  return {
    lap: d.getUint8(p), rd: d.getInt32(p + 1), tot: d.getUint32(p + 5), best: d.getUint32(p + 9),
    b: bits & 3, u: (bits >> 2) & 1, fin: (bits >> 3) & 1, s: d.getInt8(p + 14) / 100,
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
      const d = frame(CAR, 1, POSE + INFO);
      writePose(d, HEADER, msg.st, msg.x, msg.y, msg.angle, msg.speed);
      writeInfo(d, HEADER + POSE, msg);
      return d.buffer;
    }
    if (msg.t === "peers_bundle") {
      const d = frame(BUNDLE, msg.c.length, msg.c.length * (1 + POSE));
      let p = HEADER;
      for (const [id, st, x, y, a, v] of msg.c) {
        d.setUint8(p++, slots.get(id));
        writePose(d, p, st, x, y, a, v);
        p += POSE;
      }
      return d.buffer;
    }
    // 真人位置主要走合包，每五个快照补一次完整位置；AI 每个快照都有位置。
    const full = msg.tick % 5 === 0;
    const hasPose = c => full || c.i.startsWith("ai:");
    let size = CLOCK;
    for (const c of msg.cars) size += 1 + INFO + (hasPose(c) ? POSE : 0);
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
      d.setUint8(p++, slots.get(c.i));
      writeInfo(d, p, c, hasPose(c));
      p += INFO;
      if (hasPose(c)) {
        writePose(d, p, c.st, c.x, c.y, c.a, c.v);
        p += POSE;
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
      if (type !== CAR || n !== 1 || d.byteLength !== HEADER + POSE + INFO) return null;
      const { st, x, y, a, v } = readPose(d, HEADER);
      if (!Number.isFinite(st) || st <= 0) return null;
      return { t: "car_state", raceId, st, x, y, angle: a, speed: v, ...readInfo(d, HEADER + POSE) };
    }
    if (n > ids.length) return null;
    let p = HEADER;
    if (type === BUNDLE) {
      if (d.byteLength !== HEADER + n * (1 + POSE)) return null;
      const c = [];
      for (let i = 0; i < n; i++) {
        const id = ids[d.getUint8(p++)];
        if (!id) return null;
        const { st, x, y, a, v } = readPose(d, p);
        c.push([id, st, x, y, a, v]);
        p += POSE;
      }
      return { t: "peers_bundle", raceId, c };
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
      const id = ids[d.getUint8(p++)];
      if (!id) return null;
      const c = { i: id, ...readInfo(d, p) };
      const pose = d.getUint8(p + 13) & 16;
      p += INFO;
      if (pose) {
        if (p + POSE > d.byteLength) return null;
        Object.assign(c, readPose(d, p));
        p += POSE;
      }
      msg.cars.push(c);
    }
    return p === d.byteLength && msg.state ? msg : null;
  }
  return { encode, decode };
}
