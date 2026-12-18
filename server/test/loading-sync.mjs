// 启动本地测试服后运行。LOAD_WAIT_MS=31000 可覆盖旧版 30 秒强制发车的回归场景。
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import WebSocket from "ws";

const url = "ws://127.0.0.1:" + (process.env.PORT || 8099) + "/ws";
const sockets = [];
async function client(name) {
  const ws = new WebSocket(url), events = [];
  sockets.push(ws);
  const send = msg => ws.send(JSON.stringify(msg));
  ws.on("message", data => events.push(JSON.parse(data)));
  async function wait(type, accept = () => true, timeout = 8000) {
    const until = Date.now() + timeout;
    while (Date.now() < until) {
      const msg = events.find(m => m.t === type && accept(m));
      if (msg) return msg;
      const error = events.find(m => m.t === "error");
      if (error) throw Error(JSON.stringify(error));
      await sleep(10);
    }
    throw Error(name + " 等待 " + type + " 超时");
  }
  await new Promise((resolve, reject) => { ws.once("open", resolve); ws.once("error", reject); });
  send({ t: "hello", nickname: name, fingerprint: "test-grid-" + name });
  const { sid } = await wait("welcome");
  return { ws, send, wait, events, sid, progress: (raceId, progress) => send({ t: "load_progress", raceId, progress }) };
}

async function grid(label) {
  const [a, b] = await Promise.all([client("A" + label), client("B" + label)]);
  a.send({ t: "room_create", trackId: "shanghai", fillAI: true });
  const roomId = (await a.wait("room_update")).room.id;
  a.send({ t: "room_set", carId: "vector-pursuit" });
  b.send({ t: "room_join", roomId });
  await b.wait("room_update");
  b.send({ t: "room_set", carId: "apex-hunter", ready: true });
  await a.wait("room_update", m => m.room.players.length === 2 && m.room.players.every(p => p.carId && p.ready));
  a.send({ t: "room_start" });
  const { raceId } = await a.wait("race_start");
  assert.equal((await b.wait("race_start")).raceId, raceId);
  a.progress(raceId, 100);
  b.progress(raceId, 75);
  await a.wait("load_progress", m => m.players.length === 2 && m.players.every(p => p.progress >= 75));
  return { a, b, raceId, roomId };
}

try {
  const { a, b, raceId, roomId } = await grid("wait");
  const watcher = await client("watch");
  watcher.send({ t: "room_join", roomId, spectate: true });
  assert.equal((await watcher.wait("race_start")).spectate, true);
  watcher.progress(raceId, 100);
  b.progress("previous-race", 100);
  b.progress(raceId, 99.9);
  await sleep(Number(process.env.LOAD_WAIT_MS) || 400);
  const latest = a.events.findLast(m => m.t === "snapshot");
  assert.equal(latest.state, "loading");
  assert.equal(latest.goAt, 0);
  assert.equal(latest.lights, 0);
  assert.ok(!a.events.some(m => m.t === "race_countdown"));
  b.progress(raceId, 100);
  b.progress(raceId, 100);
  const times = await Promise.all([a, b].map(async c => {
    assert.equal((await c.wait("race_countdown")).raceId, raceId);
    const s = await c.wait("snapshot", m => m.state === "countdown");
    await c.wait("snapshot", m => m.state === "racing");
    assert.equal(c.events.filter(m => m.t === "race_countdown").length, 1);
    return s.wall + s.goAt - s.ts;
  }));
  assert.ok(Math.abs(times[0] - times[1]) < 1);
  console.log("同步发车通过，灭灯时间差", Math.abs(times[0] - times[1]), "ms");
  const [host, viewer] = await Promise.all([client("host"), client("replay")]);
  host.send({ t: "room_create", trackId: "monza", fillAI: false });
  const nextId = (await host.wait("room_update")).room.id;
  host.send({ t: "room_set", carId: "apex-hunter" });
  viewer.send({ t: "room_join", roomId: nextId });
  await viewer.wait("room_update");
  viewer.send({ t: "room_set", carId: "vector-pursuit", replaying: true });
  await host.wait("room_update", m => m.room.players.some(p => p.id === viewer.sid && p.replaying));
  host.send({ t: "room_start" });
  const nextRace = await host.wait("race_start");
  assert.deepEqual(nextRace.cars.map(c => c.id), [host.sid]);
  host.progress(nextRace.raceId, 100);
  await host.wait("snapshot", m => m.state === "countdown");
  assert.ok(!viewer.events.some(m => ["race_start", "snapshot", "peers_bundle"].includes(m.t)));
  viewer.send({ t: "room_set", replaying: false });
  await host.wait("room_update", m => m.room.state === "countdown" &&
    m.room.players.some(p => p.id === viewer.sid && !p.replaying && p.gridPos === 1));
  console.log("回放不占发车名单、不中断观看，返回时保留原房间位置");

  for (const action of ["surrender", "disconnect", "room_spectate"]) {
    const round = await grid(action);
    if (action === "disconnect") round.b.ws.close();
    else round.b.send({ t: action, on: true });
    const go = await round.a.wait("race_countdown");
    assert.equal(go.raceId, round.raceId);
    assert.equal(round.a.events.findLast(m => m.t === "load_progress").players.length, 1);
    console.log(action, "已移出等待名单");
  }
} finally {
  for (const ws of sockets) ws.close();
}
