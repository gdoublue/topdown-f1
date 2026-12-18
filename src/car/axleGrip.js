import { PHYS } from "../config.js";
import { clamp } from "../utils.js";
import { chassisFor, FORMULA } from "./handling.js";

export const AXLE_MIN_SPEED = 10; // m/s，低速挪车时沿用短时的碰撞缓冲

export function resetAxleGrip(car) {
  car.axleSlipRef = null;
  car.frontSlide = car.rearSlide = 0;
  car.recoveringGrip = false;
}

// 保留接触点的力臂。冲量先改变横向速度和横摆角速度，下一物理步由两轴轮胎接住。
export function disturbAxles(car, hit, magnitude) {
  const chassis = chassisFor(car);
  const side = magnitude * (Math.cos(car.angle) * hit.ny - Math.sin(car.angle) * hit.nx);
  const arm = (hit.x - car.x) * hit.ny - (hit.y - car.y) * hit.nx;
  const change = -arm * magnitude / (chassis.yawInertia + arm * arm);
  // 低速挪车、微小重叠仍走原来的缓冲。连续剐蹭不能把当前滑移当成新的稳态。
  const frontKick = side - chassis.frontX * change;
  const rearKick = side - chassis.rearX * change;
  const kick = Math.max(Math.abs(frontKick), Math.abs(rearKick));
  if (kick < 1e-8) return;
  car.slideV = clamp((car.slideV || 0) - side, -5, 5);
  car.contactYaw = clamp((car.contactYaw || 0) + change, -2.5, 2.5);
  if (car.speed > AXLE_MIN_SPEED && kick > 0.6) {
    car.axleSlipRef ??= car.slipAngle || 0;
  }
}

// 各轴的力均除以整车质量，单位 m/s²。按轴荷分配抓地，再扣掉该轴的纵向占用。
function capacity(load, longitudinal, grip, looseGrip, left, right) {
  const grass = (left.grass ? 0.5 : 0) + (right.grass ? 0.5 : 0);
  const use = longitudinal / load;
  const pavement = grip * Math.sqrt(Math.max(PHYS.frictionLatFloor, 1 - use * use));
  return load * (pavement * (1 - grass) + looseGrip * grass);
}

// 峰值以前按侧偏刚度提供侧向力，超过峰值后逐渐滑动，回到峰值内可重新咬地。
function sliding(demand) {
  const excess = Math.max(0, Math.abs(demand) - 1);
  return excess / (0.55 + excess);
}

// 碰撞后的双轴单轨模型。以无碰撞时的转向和侧偏为参考，积分真实横摆和速度方向。
// yawRate 继续跟随方向盘，contactYaw 保存实际横摆与它的差，连续碰撞可直接叠加。
export function stepAxleGrip(car, dt, { chassis, wheels, oldYaw, desired, peak, latAvail, usedLong, traction, looseGrip }) {
  const v = car.speed;
  const a = chassis.frontX, b = -chassis.rearX, L = chassis.wheelbase;
  const front = b / L;
  const transfer = car.braking ? 0.055 * usedLong : -0.045 * usedLong * car.throttlePress;
  const bias = car.braking ? 0.59 : chassis === FORMULA && car.throttlePress > 0 ? 0 : front;
  // latAvail 已扣过整车的摩擦圆，先还原，避免重复扣减。
  const grip = latAvail * traction / Math.sqrt(Math.max(PHYS.frictionLatFloor, 1 - usedLong ** 2));
  const frontCap = capacity(front + transfer, usedLong * bias, grip, looseGrip, wheels.fl, wheels.fr)
    * (1 - 0.4 * car.brakeLock);
  const rearCap = capacity(1 - front - transfer, usedLong * (1 - bias), grip, looseGrip, wheels.rl, wheels.rr);

  // 只把新增的侧向冲量折进速度方向一次，不把碰撞当成额外的发动机动力。
  const beta = Math.atan2(v * Math.sin(car.slipAngle) - car.slideV, v * Math.cos(car.slipAngle));
  car.slideV = 0;
  const yaw = oldYaw + car.contactYaw;
  const deltaYaw = yaw - car.yawRate;
  const deltaSlip = beta - car.axleSlipRef;
  // 正常高速转向限制了舵角。反打时可用剩余舵量把前轮朝向滑行方向，后轮仍按原侧偏受力。
  const counter = car.steerCmd * beta < 0 && car.steerCmd * deltaSlip < 0
    ? car.steerCmd * Math.min(Math.abs(beta), Math.abs(deltaSlip), Math.max(0, chassis.lock - Math.abs(car.wheelAngle)))
    : 0;
  car.wheelAngle += counter;
  // 轴心侧向速度相差 L * yaw。相同的横向推力撞在前后两处，力矩方向相反。
  const turn = v * car.yawRate;
  const demandF = turn * front / frontCap + (deltaSlip - a * deltaYaw / v + counter) / peak;
  const demandR = turn * (1 - front) / rearCap + (deltaSlip + b * deltaYaw / v) / peak;
  car.frontSlide = sliding(demandF);
  car.rearSlide = sliding(demandR);
  // 低速时保留较多滑动抓地和横摆阻尼，避免发夹弯轻擦就打转。
  const fast = clamp((v - AXLE_MIN_SPEED) / 45, 0, 1);
  const falloff = 0.08 + 0.18 * fast;
  const forceF = frontCap * clamp(demandF, -1, 1) * (1 - falloff * car.frontSlide ** 2);
  const forceR = rearCap * clamp(demandR, -1, 1) * (1 - falloff * car.rearSlide ** 2);

  // 力矩改变车头，合力改变速度方向。用中点角速度修正 integrateSteering 已积分的角度。
  const damping = 2.4 + 8 * (1 - fast);
  const nextYaw = yaw + ((a * forceF - b * forceR) / chassis.yawInertia - damping * deltaYaw) * dt;
  const meanYaw = (yaw + nextYaw) / 2;
  const lateral = forceF + forceR;
  car.angle += (meanYaw - car.yawRate) * dt;
  car.contactYaw = nextYaw - car.yawRate;
  car.slipAngle = beta + (meanYaw - lateral / v) * dt;
  car.axleSlipRef = desired;

  if (Math.abs(car.slipAngle - desired) < 0.0015 && Math.abs(car.contactYaw) < 0.012) {
    resetAxleGrip(car);
    car.contactYaw = 0;
  }
  return lateral;
}
