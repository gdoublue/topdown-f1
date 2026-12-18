import test from "node:test";
import assert from "node:assert/strict";
import { AI_CONFIGS, applyCarConfig, createAIInput, driveAI, rosterForPlayer } from "../../src/game/ai.js";
import { BUILTIN_DRIVERS } from "../../src/game/builtinDrivers.js";
import { botConfig, createPrixGrid, swapGridSlots, validBot } from "../../src/game/startingGrid.js";
import { createCar } from "../../src/car/physics.js";
import { switchTrack } from "../../src/track/geometry.js";
import { Room } from "../core/room.js";
import { RaceSim } from "../core/sim.js";

const session = id => ({ id, player: { nickname: id } });
const bot = (gridPos, driverId = "astraDriver", carId = "mercedes-w15") => ({ aiSlot: { gridPos, carId, driverId } });
const empty = gridPos => ({ aiSlot: { gridPos, carId: null } });

function lobby(maxPlayers = 8) {
  const room = new Room(session("host"), { maxPlayers });
  room.addMember(session("host"));
  room.setMember("host", { carId: "apex-hunter" });
  return room;
}

test("大奖赛保留双车默认阵容，换位时车型和算法一起移动", () => {
  for (const cfg of AI_CONFIGS) {
    const { aiSlots, playerPos } = createPrixGrid(cfg.id);
    const entries = aiSlots.filter(Boolean);
    assert.equal(entries.length, rosterForPlayer(AI_CONFIGS, cfg.id).length * 2 - 1);
    assert.ok(entries.every(validBot));
    const teams = rosterForPlayer(AI_CONFIGS, cfg.id).length;
    assert.equal(cfg.driver, BUILTIN_DRIVERS.zenithDriver.fn);
    assert.equal(entries.filter(b => b.driverId === "zenithDriver").length, teams);
    assert.equal(entries.filter(b => b.driverId === "superDriver").length, teams - 1);
    assert.equal(aiSlots[playerPos], null);
    const to = aiSlots.findIndex(Boolean);
    const chosen = aiSlots[to];
    swapGridSlots(aiSlots, playerPos, to);
    assert.equal(aiSlots[playerPos], chosen);
    assert.equal(aiSlots[to], null);
  }
});

test("房间默认用 zenithDriver 补位，保留房主手选的 geminiDriver", () => {
  const room = lobby(4);
  assert.deepEqual(room.view().aiSlots.slice(1).map(b => b.driverId), Array(3).fill("zenithDriver"));
  assert.equal(room.editGrid("host", bot(2, "geminiDriver")), null);
  const sim = new RaceSim(room, [{ sid: "host", carId: "apex-hunter", gridPos: 0 }]);
  const zenith = BUILTIN_DRIVERS.zenithDriver.fn;
  assert.deepEqual(sim.aiEntries.map(e => e.car.driver), [zenith, BUILTIN_DRIVERS.geminiDriver.fn, zenith]);
});

test("每种赛车可独立装配全部内置算法，实际调用时不改写车型的性能和默认车手", () => {
  switchTrack("shanghai");
  for (const cfg of AI_CONFIGS) {
    const before = cfg.driver;
    for (const [driverId, { fn }] of Object.entries(BUILTIN_DRIVERS)) {
      const slots = [{ carId: cfg.id, driverId }];
      const car = applyCarConfig(createCar(0), botConfig(slots, 0));
      assert.equal(car.driver, fn);
      assert.equal(car.algorithm, driverId);
      assert.equal(car.id, cfg.id);
      assert.deepEqual(car.perf, cfg.perf);
      assert.notEqual(car.perf, cfg.perf);
      const out = createAIInput();
      driveAI(car, out, 1 / 30, [car]);
      assert.ok(Number.isFinite(out.steer), cfg.id + "/" + driverId);
    }
    assert.equal(cfg.driver, before);
  }
});

test("真人优先入空位，换位不会抢占真人，观赛和房主移交不打乱其他位置", () => {
  const room = lobby(4);
  assert.equal(room.editGrid("host", empty(2)), null);
  room.addMember(session("other"));
  assert.equal(room.members.get("other").gridPos, 2);
  assert.equal(room.editGrid("host", bot(1)), null);
  assert.equal(room.editGrid("other", { gridPos: 0 }), "grid_taken");
  assert.equal(room.editGrid("other", { gridPos: 1 }), null);
  assert.deepEqual(room.view().aiSlots[2], { carId: "mercedes-w15", driverId: "astraDriver" });
  assert.equal(room.view().aiSlots[1], null);
  room.setSpectating("other", true);
  assert.equal(room.editGrid("other", { gridPos: 3 }), "invalid_grid");
  assert.equal(room.view().players[1].gridPos, null);
  room.setSpectating("other", false);
  assert.equal(room.members.get("other").gridPos, 1);
  room.setMember("other", { ready: true, carId: "AiMotor" });
  assert.equal(room.canAutoStart(), true);
  assert.equal(room.editGrid("host", { editingGrid: true }), null);
  assert.equal(room.canAutoStart(), false);
  room.removeMember("host");
  assert.equal(room.hostId, "other");
  assert.equal(room.view().editingGrid, false);
  assert.equal(room.editGrid("other", bot(0)), null);
  assert.equal(room.members.get("other").gridPos, 1);
});

test("拒绝无权限、过界、非内置算法及开赛后改位，满员时观众不能占位", () => {
  const room = lobby(3);
  room.addMember(session("guest"));
  const before = room.view();
  assert.equal(room.editGrid("guest", bot(2)), "not_host");
  assert.equal(room.editGrid("guest", { editingGrid: true }), "not_host");
  assert.equal(room.editGrid("host", bot(1)), "grid_taken");
  for (const pos of [-1, "2", 1.5, 3]) assert.equal(room.editGrid("host", bot(pos)), "invalid_grid");
  for (const id of ["constructor", "custom", "__proto__", [], null]) {
    assert.equal(room.editGrid("host", bot(2, id)), "invalid_grid");
  }
  assert.equal(room.editGrid("host", bot(2, "astraDriver", "missing")), "invalid_grid");
  assert.deepEqual(room.view(), before);
  room.addMember(session("third"));
  room.addMember(session("watch"), { spectate: true });
  assert.equal(room.setSpectating("watch", false), null);
  assert.equal(room.racerCount(), 3);
  room.state = "loading";
  assert.equal(room.editGrid("guest", { gridPos: 1 }), "already_racing");
  assert.equal(room.editGrid("host", empty(0)), "already_racing");
});

test("联机相同车型不同算法具有独立快照和成绩，保留空格和真实发车距离", () => {
  const room = lobby(5);
  room.editGrid("host", { gridPos: 4 });
  room.editGrid("host", empty(1));
  for (const [pos, id] of [[0, "astraDriver"], [2, "smoothCruiser"], [3, "zenithDriver"]]) {
    assert.equal(room.editGrid("host", bot(pos, id)), null);
  }
  room.fillAI = false;
  assert.ok(room.view().aiSlots.every(x => x === null));
  room.fillAI = true;
  room.sameCar = true;
  assert.equal(room.view().aiSlots[0].carId, "apex-hunter");
  room.sameCar = false;
  const sim = new RaceSim(room, [{ sid: "host", carId: "mercedes-w15", gridPos: 4 }]);
  assert.equal(sim.ghosts.get("host").car.raceDist, -44);
  assert.deepEqual(sim.aiEntries.map(e => e.car.raceDist), [-12, -28, -36]);
  const bots = room.view().aiSlots;
  for (const { car } of sim.aiEntries) {
    assert.equal(car.id, "mercedes-w15");
    assert.equal(car.driver, BUILTIN_DRIVERS[bots[car.gridPos].driverId].fn);
  }
  assert.equal(new Set(sim.aiEntries.map(e => e.car.driverShort)).size, 3);
  assert.equal(new Set([sim.ghosts.get("host").number, ...sim.aiEntries.map(e => e.car.number)]).size, 4);
  const ids = new Set(sim.aiEntries.map(e => e.id));
  assert.equal(ids.size, 3);
  assert.deepEqual(new Set(sim.snapshot().cars.map(c => c.i)), new Set(["host", ...ids]));
  assert.deepEqual(new Set(sim.results().filter(r => !r.sessionId).map(r => r.netId)), ids);
});
