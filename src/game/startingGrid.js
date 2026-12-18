import { GRID_CAPACITY } from "../config.js";
import { AI_CONFIGS, buildGridSlots, rosterForPlayer, secondSeatConfig } from "./ai.js";
import { BUILTIN_DRIVERS } from "./builtinDrivers.js";

// 数组下标就是实际发车位（P1 = 0）。null 留空，玩家的占位单独保存。
const standardCars = rosterForPlayer(AI_CONFIGS, null);
const defaultDriver = cfg => Object.values(BUILTIN_DRIVERS).find(d => d.fn === cfg.driver).id;

export function defaultBot(gridPos) {
  const cfg = standardCars[gridPos % standardCars.length];
  return { carId: cfg.id, driverId: defaultDriver(cfg) };
}

export function validBot(bot) {
  return AI_CONFIGS.some(c => c.id === bot?.carId)
    && typeof bot.driverId === "string" && Object.hasOwn(BUILTIN_DRIVERS, bot.driverId);
}

export function createRoomSlots(count) {
  return Array.from({ length: count }, (_, i) => defaultBot((i + count - 1) % count));
}

// 房间预览与服务端模拟共用。真人优先，关闭补位或启用同车竞技都不会覆盖房主的原始选择。
export function activeRoomBots(room, racers) {
  const occupied = new Set(racers.map((r, i) => r.gridPos ?? i));
  const sameId = room.sameCar && (AI_CONFIGS.find(c => c.id === racers[0]?.carId) || AI_CONFIGS[0]).id;
  return (room.aiSlots || createRoomSlots(room.maxPlayers)).map((bot, pos) => {
    if (!room.fillAI || !bot || occupied.has(pos)) return null;
    return sameId ? { ...bot, carId: sameId } : bot;
  });
}

// 保留大奖赛原有的同队双车和随机排位。进备赛页时抽一次，发车和重开沿用同一张表。
export function createPrixGrid(carId) {
  const field = rosterForPlayer(AI_CONFIGS, carId).flatMap(cfg => [cfg, secondSeatConfig(cfg)]);
  const positions = buildGridSlots(field);
  const playerIndex = field.findIndex((c, i) => c.id === carId && i % 2 === 1);
  const aiSlots = Array(GRID_CAPACITY).fill(null);
  field.forEach((cfg, i) => {
    if (i !== playerIndex) aiSlots[positions[i]] = { carId: cfg.id, driverId: defaultDriver(cfg) };
  });
  return { aiSlots, playerPos: positions[playerIndex] };
}

// 真人驶入电脑占位时，电脑连同车型和算法换到原位。房间隐藏在真人下的补位配置随之交换。
export function swapGridSlots(slots, from, to) {
  [slots[from], slots[to]] = [slots[to], slots[from]];
}

// 车型决定性能，算法只负责驾驶。相同车型重复出场时仍需不同的车号、车手和计时塔标识。
export function botConfig(slots, gridPos) {
  const { carId, driverId } = slots[gridPos];
  const cfg = AI_CONFIGS.find(c => c.id === carId);
  const seat = slots.slice(0, gridPos).filter(b => b?.carId === carId).length + 1;
  let driver = seat === 2 ? secondSeatConfig(cfg) : cfg;
  if (seat > 2) {
    const number = String(70 + gridPos);
    driver = { ...cfg, number, driverName: "AI " + number, driverShort: "AI " + number, driverCode: "A" + number };
  }
  return {
    ...driver, seat: seat <= 2 ? seat : 0, driverId, driver: BUILTIN_DRIVERS[driverId].fn,
    shortName: cfg.shortName.replace(/#\d+$/, "#" + driver.number)
  };
}
