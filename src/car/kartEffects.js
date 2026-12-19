import { KART } from "./handling.js";

// 车体局部坐标（米），面向行驶方向时右侧为 +Z。
export const KART_EXHAUST = Object.freeze({ x: -.998, y: .113, z: .195 });
export const JET_THROTTLE = .75;

export function kartJetPower(car) {
  if (car.retired || car.crash || car.braking || car.inBrake || car.inUp === false) return 0;
  const throttle = car.isRemote ? Number(!!car.inUp) : (car.throttlePress ?? Number(!!car.inUp));
  if (throttle < JET_THROTTLE) return 0;
  return .55 + .45 * Math.min(1, (throttle - JET_THROTTLE) / (1 - JET_THROTTLE));
}

// 联机和回放的油门各只有一位，板车存重油门状态，避免轻油门被回放成全油门。
export function snapshotThrottle(car) {
  return car.livery === "kart" ? kartJetPower(car) > 0 : !!car.inUp;
}

// 仅标记已经落到铺装路面的板车后轮印。轮位符号与 wheelContacts 的侧向坐标一致。
export function kartSkidMeta(chassis, wheel, meta = null) {
  if (chassis !== KART || (wheel !== "rl" && wheel !== "rr")) return meta;
  return { ...meta, kartSide: wheel === "rl" ? 1 : -1 };
}
