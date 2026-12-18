import assert from "node:assert/strict";
import { createStateCodec } from "../../src/net/stateCodec.js";
import { createNetworkStats } from "../../src/net/networkStats.js";
import { createBundleEncoder } from "../net/peerBundle.js";

const raceId = "01234567-89ab-4def-8123-456789abcdef";
const ids = Array.from({ length: 8 }, (_, i) => "sid_" + String(i).padStart(16, "0"));
const codec = createStateCodec(raceId, ids);
const info = { lap: 2, rd: 6080, fin: 0, tot: 0, best: 71285, b: 0, u: 1, s: -0.38 };
const up = { t: "car_state", raceId, st: 123456.78, x: 1245.33, y: -207.82, angle: 1.5789, speed: 76.5, ...info };
const raw = codec.encode(up);
assert.equal(raw.byteLength, 53);
assert.deepEqual(codec.decode(raw, true), up);
const spinning = codec.encode({ ...up, ws: 23.1 });
assert.equal(spinning.byteLength, raw.byteLength);
assert.deepEqual(codec.decode(spinning, true), { ...up, ws: 24 });
const reverse = { ...up, x: -22.123, rd: -4, b: 2, u: 0, speed: -9.1, angle: up.angle - 4 * Math.PI };
assert.deepEqual(codec.decode(codec.encode(reverse), true), { ...reverse, x: -22.12, angle: up.angle });
assert.equal(codec.decode(raw), null);
assert.equal(codec.decode(raw.slice(0, -1), true), null);
assert.equal(codec.decode(codec.encode({ ...up, st: NaN }), true), null);
assert.equal(createStateCodec("f" + raceId.slice(1), ids).decode(raw, true), null);

const cars = ids.map((i, k) => ({ i, st: up.st, x: up.x + 10 * k, y: up.y, a: up.angle, v: up.speed, ...info }));
const snap = { t: "snapshot", raceId, tick: 1800, ts: 60000, wall: 79136.66, goAt: 5250.42,
  state: "racing", lights: 0, countdown: 0, cars };
const bundle = { t: "peers_bundle", raceId, c: cars.map(c => [c.i, c.st, c.x, c.y, c.a, c.v]) };
const cr = [-0.7854, 3.1342, 1.203];
const tumbling = { ...up, cr };
assert.deepEqual(codec.decode(codec.encode(tumbling), true), tumbling);
assert.equal(codec.decode(codec.encode(tumbling).slice(0, -1), true), null);
for (const msg of [
  { ...snap, cars: [cars[0], { ...cars[1], cr }, cars[2]] },
  { ...bundle, c: [bundle.c[0], [...bundle.c[1], cr], bundle.c[2]] },
]) assert.deepEqual(codec.decode(codec.encode(msg)), msg);
for (const m of [snap, bundle, { ...snap, cars: cars.slice(3) }]) {
  const data = Buffer.from(codec.encode(m));
  const view = Buffer.concat([Buffer.alloc(11), data]).subarray(11);
  assert.deepEqual(codec.decode(view), m);
  assert.equal(codec.decode(view, true), null);
  assert.equal(codec.decode(view.subarray(0, -1)), null);
  view[17] = 255;
  assert.equal(codec.decode(view), null);
}
const ai = { ...cars[0], i: "ai:test" };
const mixed = createStateCodec(raceId, [...ids, ai.i]);
const sparse = { ...snap, tick: 1801, cars: [cars[6], ai] };
assert.deepEqual(mixed.decode(mixed.encode(sparse)).cars, [{ i: ids[6], ...info }, ai]);
const launch = { ...sparse, cars: [{ ...cars[6], ws: 24 }, ai] };
assert.deepEqual(mixed.decode(mixed.encode(launch)).cars, [{ i: ids[6], ...info, ws: 24 }, ai]);

// 距离变化、观众、低频上报和同组复用。
const sim = { codec, ghosts: new Map(cars.map(car => [car.i, { car: { ...car } }])) };
sim.ghosts.get(ids[0]).car.y += 500;
assert.deepEqual(codec.decode(createBundleEncoder(sim, bundle, 0)(ids[0])), bundle);
const next = createBundleEncoder(sim, bundle, 16);
assert.equal(next(ids[0]), null);
assert.deepEqual(codec.decode(next("spectator")), bundle);
assert.equal(next(ids[1]), next(ids[2]));
assert.deepEqual(codec.decode(next(ids[1])), bundle);
assert.deepEqual(codec.decode(createBundleEncoder(sim, bundle, 33)(ids[0])), bundle);
sim.ghosts.get(ids[0]).car.y -= 500;
assert.deepEqual(codec.decode(createBundleEncoder(sim, bundle, 49)(ids[0])), bundle);

const stats = createNetworkStats();
const receive = (tick, now) => stats.receive(now, 1024, "udp", { t: "snapshot", tick, ts: tick * 33 });
assert.equal(stats.read(0).lossPct, null);
for (let i = 0; i <= 22; i++) {
  if (i !== 3 && i !== 7) receive(i, i * 33);
  if (i === 5) receive(3, 166); // 乱序补到
}
stats.sent(800, 1024);
stats.sent(810, 0);
stats.frame(820, true);
stats.frame(830, false);
assert.deepEqual(stats.read(1000), { transport: "udp", jitterMs: 0, ageMs: 274,
  lossPct: 5, extrapPct: 50, upKiB: 1, downKiB: 22, skipped: 1 });
receive(23, 1120);
assert.ok(stats.read(1120).jitterMs > 0);
assert.equal(stats.read(7100).downKiB, null);

// 每位车手一秒车辆数据载荷，不含协议头、控制消息及额外的远距降频。
const jsonSize = m => Buffer.byteLength(JSON.stringify(m));
const binarySize = m => codec.encode(m).byteLength;
function measure(size) {
  let down = 60 * size(bundle);
  for (let k = 0; k < 30; k++) down += size({ ...snap, tick: snap.tick + k });
  return { up: 60 * size(up), down };
}
const json = measure(jsonSize), binary = measure(binarySize);
assert.ok(binary.up < json.up * 0.3 && binary.down < json.down * 0.3);
console.log("8 cars, 60 Hz uplink + bundles, 30 Hz snapshots (bytes/s)", { json, binary });
