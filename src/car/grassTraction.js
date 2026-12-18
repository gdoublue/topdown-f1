import { chassisFor, FORMULA, TRUCK } from "./handling.js";
import { clamp } from "../utils.js";

const REAR = ["rl", "rr"];
const ALL = ["fl", "fr", ...REAR];
const WHEEL_INERTIA = 0.10;

// 只积分超出纯滚动的胎面线速度 rω - v（m/s）。方程式后驱，其余底盘按四驱分配。
// 力均除以整车质量，以 m/s² 表示。轮系等效惯量和滑转曲线是游戏标定值。
export function grassDrive(car, wheels, dt, demand, grip) {
  const body = chassisFor(car);
  const driven = body === FORMULA ? REAR : ALL;
  const speed = Math.abs(car.speed);
  // 起步时后轴承载约六成车重，四驱可利用前后轴的附着。
  const peak = grip * (body === FORMULA ? 0.62 : 1);
  const loss = body === TRUCK ? 0.22 : 0.48;
  const slipScale = 0.6 * Math.max(2, speed);
  const slip = car.wheelSlip ??= { fl: 0, fr: 0, rl: 0, rr: 0 };
  let total = 0, loose = 0, yaw = 0;
  for (const key of driven) {
    if (wheels && !wheels[key].grass) {
      slip[key] = 0;
      total += demand;
      continue;
    }
    loose++;
    // 未饱和时轮胎随车滚动。超过峰值后，多余扭矩加速车轮，刨松的草皮能传递的力下降。
    const excess = slip[key];
    const limit = peak * (1 - loss * excess / (slipScale + excess));
    // 收油后胎面仍比地面快，轮系储存的角动量会在重新咬地前继续传力。
    const traction = Math.min(demand + excess * WHEEL_INERTIA / Math.max(dt, 1e-6), limit);
    const wheelAccel = (demand - traction - 0.46 * excess) / WHEEL_INERTIA;
    slip[key] = clamp(excess + wheelAccel * dt, 0, 25);
    // 左右驱动轮附着不同，力差乘半轮距产生转矩。+z 侧沿用 fl、rl。
    yaw += (key[1] === "l" ? 1 : -1) * (demand - traction);
    total += traction;
  }
  // 大滑转时纵向力虽下降，横向附着也已耗尽。
  car.grassYaw = yaw * 0.32 / driven.length;
  car.grassUse = loose ? Math.min(1, demand / peak + maxWheelSlip(car) / slipScale) : 0;
  return total / driven.length;
}

export function maxWheelSlip(car) {
  const s = car.wheelSlip;
  return s ? Math.max(s.fl, s.fr, s.rl, s.rr) : 0;
}

export function drivenSpeed(car) {
  return Math.abs(car.speed || 0) + maxWheelSlip(car);
}

// 远端只同步空转强度，再按显示位置筛选正在压草的驱动轮。
export function showRemoteSpin(car, wheels, speed) {
  if (!speed || !car.grassFraction || car.crash) {
    car.wheelSlip = null;
    return;
  }
  const keys = chassisFor(car) === FORMULA ? REAR : ALL;
  const slip = car.wheelSlip ??= { fl: 0, fr: 0, rl: 0, rr: 0 };
  for (const key of keys) slip[key] = wheels[key].grass ? speed : 0;
}
