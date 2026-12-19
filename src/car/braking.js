import { PHYS } from "../config.js";
import { clamp } from "../utils.js";

// 方程式干地直线标定，0..350 km/h 每 50 km/h 一个点，单位 g。
// 第一项为机械抓地，尾流只削弱其上的气动贡献。曲线已含风阻，制动时不另扣一次。
const FORMULA_G = [1.6, 1.7, 2.0, 2.6, 3.3, 4.0, 4.8, 5.5];

export function brakeDecel(perf, speed, slipstream = 0) {
  const mult = perf?.brakeMult ?? 1;
  if (perf?.chassis || speed < 0) return PHYS.brake * mult;
  const step = clamp(speed * 3.6 / 50, 0, FORMULA_G.length - 1);
  const i = Math.min(Math.floor(step), FORMULA_G.length - 2);
  const g = FORMULA_G[i] + (FORMULA_G[i + 1] - FORMULA_G[i]) * (step - i);
  return 9.81 * mult * (g - (g - FORMULA_G[0]) * slipstream);
}

// 锁胎随低速重压逐渐建立，松刹快速恢复。接近静止时消退，避免影响倒挡。
export function brakeLockTarget(speed, pressure) {
  return clamp((pressure - 0.94) / 0.06, 0, 1) * clamp((45 - speed) / 24, 0, 1)
    * clamp((speed - 1.5) / 3, 0, 1);
}

// 制动看液压占用，不能因抱死时减速变慢就恢复横向抓地。
// 大油门打满方向时给驱动保留一半请求量，其余能否传到路面由本步实际横向负荷决定。
export function longitudinalUse(car) {
  if (car.braking && !car.perf?.chassis) return car.brakePress || 0;
  if (car.driveUse > 0) return 0.5 * car.driveUse;
  const base = PHYS.brake * (car.perf?.brakeMult ?? 1);
  return Math.min(1, Math.abs(car.accel || 0) / Math.max(1, base));
}

// 自动驾驶在下压力减弱前预留松刹余量，避免液压滞后造成持续锁胎。
export function safeBrakePressure(perf, speed) {
  return perf?.chassis ? 1 : 0.93 + 0.07 * clamp((speed - 45) / 8, 0, 1);
}

export function plannedDecel(perf, speed, slipstream = 0) {
  return brakeDecel(perf, speed, slipstream) * safeBrakePressure(perf, speed);
}

// 长距离前瞻按 d = ∫ v/a(v) dv 用辛普森公式估算等效减速度。
// 只用当前高速的瞬时上限会低估减速到发夹弯的距离。
export function meanBrakeDecel(perf, from, to, slipstream = 0) {
  to = Math.max(0, to);
  if (perf?.chassis || from <= to) return plannedDecel(perf, from, slipstream);
  const mid = (from + to) / 2;
  return 3 * (from + to) / (from / plannedDecel(perf, from, slipstream)
    + 4 * mid / plannedDecel(perf, mid, slipstream) + to / plannedDecel(perf, to, slipstream));
}

// 预计算的速度表使用干净气流。跟车时只把入弯制动点前移，出弯不提前开油。
export function extraBrakeDistance(perf, speed, slipstream) {
  if (!slipstream || perf?.chassis || speed <= 0) return 0;
  return 0.5 * speed * speed * (1 / meanBrakeDecel(perf, speed, 0, slipstream)
    - 1 / meanBrakeDecel(perf, speed, 0));
}
