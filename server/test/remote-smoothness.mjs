// 端到端观战流畅度回归测试（需服务端已启动，如：PORT=8099 node index.js）
// 运行：node test/remote-smoothness.mjs
// A 以 60Hz 上报匀速圆弧，B 直接走正式客户端的快照、合包、插值与平滑逻辑。
import WebSocket from "ws";
import { conn } from "../../src/net/connection.js";
import { startNetRace, bindNetRaceHandlers, updateNetRace, netrace } from "../../src/net/netrace.js";

const PORT = process.env.PORT || 8099;
const SPEED = 60;            // m/s
const RENDER_HZ = 144;
const SEND_FPS = 60;

function client(tag) {
  const ws = new WebSocket(`ws://localhost:${PORT}/ws`);
  const c = { tag, ws, msgs: [], waiters: [], onSnapshot: null };
  ws.on("message", raw => {
    const m = JSON.parse(raw.toString());
    c.msgs.push(m);
    if (m.t === "snapshot" && c.onSnapshot) c.onSnapshot(m);
    if (m.t === "peer_state" && c.onPeerState) c.onPeerState(m);
    if (m.t === "peers_bundle" && c.onPeersBundle) c.onPeersBundle(m);
    for (const w of [...c.waiters]) if (w.t === m.t && (!w.pred || w.pred(m))) {
      c.waiters.splice(c.waiters.indexOf(w), 1); w.resolve(m);
    }
  });
  c.wait = (t, pred, ms = 8000) => new Promise((res, rej) => {
    const hit = c.msgs.find(m => m.t === t && (!pred || pred(m)));
    if (hit) return res(hit);
    c.waiters.push({ t, pred, resolve: res });
    setTimeout(() => rej(new Error(tag + " 等 " + t + " 超时")), ms);
  });
  c.send = o => ws.send(JSON.stringify(o));
  c.open = new Promise(r => ws.on("open", r));
  return c;
}

const A = client("A"), B = client("B");
await Promise.all([A.open, B.open]);
A.send({ t: "hello", fingerprint: "e2e-A", nickname: "甲" });
B.send({ t: "hello", fingerprint: "e2e-B", nickname: "乙" });
const wA = await A.wait("welcome");
await B.wait("welcome");
A.send({ t: "room_create", trackId: "monza", fillAI: true });
const ru = await A.wait("room_update");
A.send({ t: "room_set", carId: "vector-pursuit" });
B.send({ t: "room_join", roomId: ru.room.id });
await A.wait("room_update", m => m.room.players.length === 2);
B.send({ t: "room_set", carId: "apex-hunter", ready: true });
await A.wait("room_update", m => m.room.players.length === 2 && m.room.players.every(p => p.carId));
A.send({ t: "room_start" });
const start = await A.wait("race_start");
await B.wait("race_start");
const handlers = {};
conn.on = (type, fn) => { handlers[type] = fn; };
bindNetRaceHandlers();
const driver = startNetRace(start, "observer").find(c => c.sessionId === wA.sid);
const { x, y, angle } = driver;
B.onSnapshot = handlers.snapshot;
B.onPeersBundle = handlers.peers_bundle;
B.onPeerState = handlers.peer_state;
for (const c of [A, B]) c.send({ t: "load_progress", progress: 100 });
await A.wait("snapshot", m => m.state === "racing", 12000);

const startWall = performance.now();
const omega = 0.18;
const radius = SPEED / omega;
A.sendTimer = setInterval(() => {
  const now = performance.now();
  const tSec = (now - startWall) / 1000;
  const heading = angle + omega * tSec;
  A.send({
    t: "car_state", raceId: start.raceId, st: now,
    x: x + radius * (Math.sin(heading) - Math.sin(angle)),
    y: y + radius * (Math.cos(angle) - Math.cos(heading)),
    angle: heading, speed: SPEED, lap: 1, rd: SPEED * tSec,
    b: 0, u: 1, s: 0,
  });
}, 1000 / SEND_FPS);

const speeds = [];
let lastRender = startWall;
B.renderTimer = setInterval(() => {
  const now = performance.now();
  const dt = (now - lastRender) / 1000;
  lastRender = now;
  const px = driver.x, py = driver.y;
  updateNetRace(dt, {}, now, null);
  speeds.push(Math.hypot(driver.x - px, driver.y - py) / dt);
}, 1000 / RENDER_HZ);

await new Promise(r => setTimeout(r, 6000));
clearInterval(A.sendTimer);
clearInterval(B.renderTimer);
console.log("播放缓冲(ms)", netrace.stats.appliedMs, "跳变", netrace.jumps.length);

const steady = speeds.slice(Math.floor(speeds.length * 0.25));
const min = Math.min(...steady), max = Math.max(...steady);
const avg = steady.reduce((a, b) => a + b, 0) / steady.length;
console.log(`实测观战速度：min ${min.toFixed(1)} / avg ${avg.toFixed(1)} / max ${max.toFixed(1)} m/s · 波动 ${((max - min) / avg * 100).toFixed(1)}% · 样本 ${steady.length} 帧`);
if (steady.length < 200) throw new Error("采样帧数不足");
if (!(avg > SPEED * 0.9 && avg < SPEED * 1.1)) throw new Error("平均速度偏离真实车速");
if ((max - min) / avg > 0.15) throw new Error("速度波动过大，观感仍然卡顿");
console.log("END-TO-END SMOOTHNESS OK ✅");
process.exit(0);
