// 在本地测试服务器运行；TEST_RTC=1 使用本机 WebRTC，另一端保持 JSON / WS。
import assert from "node:assert/strict";
import WebSocket from "ws";
import { STATE_CODEC } from "../../src/net/stateCodec.js";
import { setTimeout as sleep } from "node:timers/promises";
import { conn } from "../../src/net/connection.js";
import { bindNetRaceHandlers, startNetRace, netrace, setNetAutopilot, updateNetRace } from "../../src/net/netrace.js";
if (process.env.TEST_RTC === "1") {
  const { RTCPeerConnection } = await import("node-datachannel/polyfill");
  globalThis.RTCPeerConnection = RTCPeerConnection;
}
globalThis.WebSocket = WebSocket;
const url = "ws://127.0.0.1:" + (process.env.PORT || 8099) + "/ws";
const messages = [];
for (const t of ["room_update", "race_start", "peers_bundle", "snapshot", "pong", "error"]) {
  conn.on(t, m => messages.push(m));
}
async function wait(test, label) {
  for (let i = 0; i < 300; i++) {
    const result = test();
    if (result) return result;
    await sleep(20);
  }
  throw Error(label + " timeout " + JSON.stringify(messages.filter(m => m.t === "error")));
}
bindNetRaceHandlers();
const hello = await conn.connect(url, { nickname: "Host", fingerprint: "wire-host" });
assert.equal(hello.stateCodec, STATE_CODEC);
if (process.env.TEST_RTC === "1") await wait(() => conn.transport === "udp", "rtc");
conn.send({ t: "room_create", trackId: "dragstrip", fillAI: true, allowAutopilot: false });
const room = (await wait(() => messages.find(m => m.room), "room")).room;
assert.equal(room.allowAutopilot, false);
assert.equal(room.fillAI, true);
// 不认识手动规则的旧客户端可以观战，但不能先观战再切回参赛席。
const legacy = new WebSocket(url);
const oldMessages = [];
legacy.on("message", (data, binary) => {
  assert.equal(binary, false);
  oldMessages.push(JSON.parse(data));
});
await wait(() => legacy.readyState === 1, "legacy ws");
const oldSend = obj => legacy.send(JSON.stringify(obj));
oldSend({ t: "hello", nickname: "Legacy", fingerprint: "wire-legacy" });
oldSend({ t: "room_join", roomId: room.id });
await wait(() => oldMessages.some(m => m.code === "client_update"), "legacy join denied");
oldSend({ t: "room_join", roomId: room.id, spectate: true });
await wait(() => oldMessages.some(m => m.t === "room_update"), "legacy watch");
oldSend({ t: "room_spectate", on: false });
await wait(() => oldMessages.filter(m => m.code === "client_update").length === 2, "legacy switch denied");
const guest = new WebSocket(url);
const plain = [];
guest.on("message", (raw, binary) => {
  assert.ok(!binary);
  plain.push(JSON.parse(raw));
});
const send = m => guest.send(JSON.stringify(m));
await wait(() => guest.readyState === 1, "ws");
send({ t: "hello", nickname: "Guest", fingerprint: "wire-guest", manualRules: true });
send({ t: "room_join", roomId: room.id });
send({ t: "room_set", allowAutopilot: true, carId: "apex-hunter", ready: true });
const joined = await wait(() => plain.find(m => m.room?.players.some(p => p.ready && p.carId)), "guest");
assert.equal(joined.room.allowAutopilot, false);
conn.send({ t: "room_set", allowAutopilot: true, carId: "vector-pursuit" });
await wait(() => plain.find(m => m.room?.allowAutopilot), "enable");
conn.send({ t: "room_set", allowAutopilot: false });
conn.send({ t: "room_start" });
const start = await wait(() => messages.find(m => m.t === "race_start"), "start");
assert.equal(start.allowAutopilot, false);
assert.equal(conn.binary, true);
const cars = startNetRace(start, hello.sid);
conn.send({ t: "room_set", allowAutopilot: true });
await wait(() => messages.some(m => m.code === "already_racing"), "locked");
const other = cars.find(c => !c.isPlayer && !c.isAI);
assert.equal(cars.filter(c => c.isAI).length, 6);
const me = cars.find(c => c.isPlayer);
const timer = setInterval(() => {
  const st = performance.now();
  const obj = { t: "car_state", raceId: start.raceId, st, speed: 0, lap: 1, rd: 0, angle: 0, b: 1, u: 0, s: -0.32 };
  conn.send({ ...obj, x: me.x, y: me.y, ws: 23.1 });
  send({ ...obj, x: other.x, y: other.y, ws: 11.5 });
}, 17);
await wait(() => messages.some(m => m.c?.some(r => r[0] === other.sessionId)), "binary bundle");
await wait(() => plain.some(m => m.c?.some(r => r[0] === hello.sid)), "json bundle");
await wait(() => messages.some(m => m.t === "snapshot" && m.cars[0].b === 1), "snapshot");
await wait(() => messages.some(m => m.t === "snapshot" && m.cars.some(c => c.ws === 12)), "wheel slip via binary");
await wait(() => plain.some(m => m.t === "snapshot" && m.cars.some(c => c.ws === 24)), "wheel slip via JSON");
await wait(() => oldMessages.some(m => m.t === "snapshot"), "legacy spectator");
await wait(() => messages.some(m => m.t === "snapshot" && m.cars[0].x == null &&
  m.cars.filter(c => c.i.startsWith("ai:") && Number.isFinite(c.x)).length === 6), "AI positions");
await sleep(2100);
clearInterval(timer);
assert.equal(other.inSteer, -0.32);
const d = netrace.diagnostics;
console.log(d);
assert.equal(d.transport, conn.transport);
assert.equal(d.pingPath, conn.transport);
assert.ok(d.rttMs !== null && d.downKiB > 0 && d.upKiB > 0);
assert.equal(netrace.allowAutopilot, false);
setNetAutopilot(true, () => { throw Error("manual race unexpectedly invoked AI"); });
conn.send({ t: "load_progress", progress: 100 });
send({ t: "load_progress", progress: 100 });
for (let i = 0; i < 110 && netrace.state !== "racing"; i++) await sleep(100);
assert.equal(netrace.state, "racing");
updateNetRace(1/60, { up: true, steer: 0.4 }, performance.now(), {});
assert.ok(me.inUp && me.inSteer === 0.4);
legacy.close();
guest.close();
conn.close();
console.log("wire + manual race OK");
process.exit(0);
