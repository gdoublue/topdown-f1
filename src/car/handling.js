import { PHYS } from "../config.js";
import { clamp } from "../utils.js";

// 游戏底盘尺寸（米）。前轮最大等效转角用弧度，yawResponse 用 1/s。
function chassis(spec) {
  const wheelbase = spec.frontX - spec.rearX;
  // 横摆惯量除以车重（m²），碰撞和两轴轮胎力使用同一标尺，方程式约为 3 m²。
  return Object.freeze({ ...spec, wheelbase, yawInertia: 0.245 * wheelbase ** 2 });
}

export const FORMULA = chassis({
  frontX: 1.75, rearX: -1.75, frontZ: 0.77, rearZ: 0.79, frontW: 0.31, rearW: 0.42,
  lock: 0.47, yawResponse: 34,
});
export const ROAD_EV = chassis({
  frontX: 1.501, rearX: -1.484, frontZ: 0.800, rearZ: 0.80, frontW: 0.28, rearW: 0.32,
  lock: 32 * Math.PI / 180, yawResponse: 23,
});
export const SPORT_EV = chassis({
  frontX: 1.361, rearX: -1.584, frontZ: 0.873, rearZ: 0.852, frontW: 0.28, rearW: 0.32,
  lock: 32 * Math.PI / 180, yawResponse: 23,
});
export const TRUCK = chassis({
  frontX: 1.75, rearX: -1.75, frontZ: 0.82, rearZ: 0.84, frontW: 0.34, rearW: 0.36,
  lock: 0.54, yawResponse: 19,
});
export const KART = chassis({
  // 单座卡丁车，含前唇和尾翼长 2.00 m，含后胎宽 1.32 m。
  frontX: 0.47, rearX: -0.64, frontZ: 0.52, rearZ: 0.54, frontW: 0.20, rearW: 0.24,
  halfLength: 1, wheelRadius: 0.19, lock: 0.51, yawResponse: 30,
});

export function chassisFor(car) {
  if (car.perf?.chassis === "kart") return KART;
  if (car.perf?.chassis === "truck") return TRUCK;
  if (car.perf?.chassis === "roadEV") return ROAD_EV;
  if (car.perf?.chassis === "sportEV") return SPORT_EV;
  return FORMULA;
}

// 本地读液压，远端仅有踏板档位。停稳仍亮灯，进入倒挡不再制动。
export function brakeLoad(car) {
  if (car.speed < 0 && car.inBrake === 2) return 0;
  if (!car.braking && !car.inBrake) return 0;
  return clamp(car.brakePress || (car.inBrake === 1 ? PHYS.lightBrakeFactor : 1), 0, 1);
}

// 单轨模型。低速看轴距和机械限位，高速看横向加速度预算。
function maxCurvature(car, v, grip, omega) {
  const body = chassisFor(car);
  // 电车的机械限位独立于横摆角速度上限。
  const lock = body === ROAD_EV || body === SPORT_EV ? body.lock
    : body.lock * clamp(Math.sqrt(omega / PHYS.maxOmega), 0.55, 1.12);
  const mechanical = Math.tan(lock) / body.wheelbase;
  return v > 0 ? Math.min(mechanical, omega / v, grip / (v * v)) : mechanical;
}

export function yawLimit(car, speed, grip, omega) {
  const v = Math.abs(speed);
  return v * maxCurvature(car, v, grip, omega);
}

export function steeringCommand(car, dt, analog) {
  const input = car.inSteer;
  const prev = car.steerCmd || 0;
  const rate = car.perf?.steerRate ?? 11;
  const v = clamp(Math.abs(car.speed) / (car.perf?.maxSpeed?.[0] || 95), 0, 1);
  let response;
  if (input === 0) response = rate * (1.9 + 0.6 * v);
  else if (prev * input < 0) response = rate * 2.25;
  else if (analog) response = Math.max(20, rate * 2.45);
  else response = rate * (1.03 - 0.40 * v);
  car.steerCmd = prev + (input - prev) * -Math.expm1(-dt * response);
  if (input === 0 && Math.abs(car.steerCmd) < 0.004) car.steerCmd = 0;
  const cmd = car.steerCmd;
  // 键盘轻点时压低前段增益，按住仍可用尽抓地。触屏在控件中已完成映射。
  if (input !== 0) car.analogSteering = analog;
  return car.analogSteering ? cmd : cmd * (1 - (0.15 + 0.46 * v) * (1 - Math.abs(cmd)));
}

export function integrateSteering(car, dt, command, grip, omega, traction) {
  const v = Math.abs(car.speed);
  const body = chassisFor(car);
  const maxK = maxCurvature(car, v, grip, omega);
  const curvature = command * maxK;
  car.wheelAngle = Math.atan(body.wheelbase * curvature);
  const target = car.speed * curvature * traction;
  const prev = car.yawRate || 0;
  const yaw = prev + (target - prev) * -Math.expm1(-dt * body.yawResponse);
  const limit = v * maxK * traction;
  car.yawRate = clamp(yaw, -limit, limit);
  car.angle += car.yawRate * dt;
  car.steer = command * 0.55; // 保持旧版仪表、音效和胎印信号的量程
}

// 远端快照仅有归一化输入，不反写车辆物理状态。
export function estimatedWheelAngle(car) {
  const k = maxCurvature(car, Math.abs(car.speed), car.perf?.latGrip ?? PHYS.latGrip,
    car.perf?.maxOmega ?? PHYS.maxOmega);
  return Math.atan(chassisFor(car).wheelbase * k * (car.inSteer || 0));
}

// +z 为右侧，右转内轮偏角更大。Three 的 +Y 旋转方向与平面航向相反。
export function wheelYaw(car, angle, z) {
  const t = Math.tan(angle);
  return -Math.atan2(t, 1 - z * t / chassisFor(car).wheelbase);
}

// 本地和联机胎印共用轮心坐标，沿用项目中 fl、rl 在 +z 一侧的约定。
export function wheelContacts(car, body = chassisFor(car)) {
  const cos = Math.cos(car.angle), sin = Math.sin(car.angle);
  function point(x, z) {
    return {
      x: car.x + x * cos - z * sin,
      y: car.y + x * sin + z * cos,
      h: (car.roadY || 0) + x * (car.roadPitch || 0) + z * (car.roadRoll || 0),
    };
  }
  return {
    fl: point(body.frontX, body.frontZ), fr: point(body.frontX, -body.frontZ),
    rl: point(body.rearX, body.rearZ), rr: point(body.rearX, -body.rearZ),
  };
}
