import { clamp } from "../utils.js";
import { chassisFor, FORMULA, TRUCK, SPORT_EV, KART } from "./handling.js";
import { resetAxleGrip } from "./axleGrip.js";

// 翻滚围绕车体中线，h 是中线相对正常行驶时抬高的米数。
export function rollPivot(car) {
  const body = chassisFor(car);
  if (body === KART) return .56;
  return body === FORMULA ? 0.52 : body === TRUCK ? 0.98 : body === SPORT_EV ? 0.66 : 0.74;
}

export function canRollOnWheels(car) {
  return !car.crash || (!car.crash.roll && !car.crash.h && !car.crash.omega);
}

export function planarVelocity(car) {
  if (car.crash) return car.crash;
  const dir = car.angle - (car.slipAngle || 0);
  return {
    vx: Math.cos(dir) * car.speed - Math.sin(car.angle) * (car.slideV || 0),
    vy: Math.sin(dir) * car.speed + Math.cos(car.angle) * (car.slideV || 0),
  };
}

// 重撞和失稳后的打转共用惯性滑行。只接管已有速度与横摆，不额外施加冲量。
export function beginSpin(car) {
  car.crash = {
    ...planarVelocity(car), spin: (car.yawRate || 0) + (car.contactYaw || 0),
    roll: 0, omega: 0, h: 0, vh: 0, age: 0,
  };
  resetAxleGrip(car);
  car.yawRate = car.contactYaw = car.slideV = car.slipAngle = 0;
  car.brakeLock = car.lockShake = car.accel = car.gLat = car.gLon = car.gTotal = 0;
  car.steer = car.steerCmd = car.wheelAngle = car.throttlePress = car.brakePress = car.driveUse = 0;
  car.wheelSlip = null;
  car.braking = false;
}

export function crashImpulse(car, hit, j) {
  if (!car.crash && Math.abs(j) < 15) return false;
  const { nx, ny } = hit;
  const arm = (hit.x - car.x) * ny - (hit.y - car.y) * nx;
  const side = Math.cos(car.angle) * ny - Math.sin(car.angle) * nx;
  if (!car.crash) beginSpin(car);
  const c = car.crash;
  // 接触点的旋转分量不能反复把质心推离墙面。保留沿墙速度，只消耗有限切向摩擦。
  const normal = c.vx * nx + c.vy * ny;
  const tangent = c.vy * nx - c.vx * ny;
  const wall = hit.material !== "car";
  const impulse = wall ? clamp(j, 0, Math.max(0, normal) * 1.12) : j;
  const friction = clamp(tangent * 0.18, -Math.abs(impulse) * 0.16, Math.abs(impulse) * 0.16);
  c.vx -= nx * impulse - ny * friction;
  c.vy -= ny * impulse + nx * friction;
  const severity = clamp((Math.abs(j) - 10) / 24, 0.18, 1);
  c.spin = clamp(c.spin - arm * j * severity / (4 + arm * arm), -7.5, 7.5);

  // 低矮方程式难以绊翻，高车身更容易。软墙吸收部分冲击，正撞不凭空造侧翻。
  const body = chassisFor(car);
  const trip = Math.abs(side * impulse) * (hit.material === "padding" ? 0.73 : 1);
  const excess = trip - (body === TRUCK ? 19 : body === FORMULA ? 31 : 26);
  if (excess > 0 && canRollOnWheels(car)) {
    c.omega = Math.sign(side * impulse) * Math.min(9, 2.4 + excess * 0.31);
    c.vh = Math.min(5.6, 1.7 + excess * 0.21);
    c.age = 0;
  }
  car.speed = Math.hypot(c.vx, c.vy);
  if (car.speed < 1e-6) car.speed = 0;
  if (!canRollOnWheels(car)) {
    car.prevWheels = car.wheelPos = car.wSkid = null;
    car.skidI = 0;
  }
  return true;
}

const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));

function stepRoll(car, c, dt) {
  const pivot = rollPivot(car);
  const body = chassisFor(car);
  const width = Math.max(body.frontZ + body.frontW / 2, body.rearZ + body.rearW / 2);
  c.vh -= 9.81 * dt;
  c.h += c.vh * dt;
  c.roll += c.omega * dt;
  const s = Math.sin(c.roll), co = Math.cos(c.roll);
  // 矩形横截面最低点的高度约束。支点相对中线的力臂为支撑高度对角度的导数。
  const floor = width * Math.abs(s) + pivot * Math.abs(co) - pivot;
  if (c.h > floor) return false;
  c.h = floor;
  const arm = width * co * Math.sign(s) - pivot * s * Math.sign(co);
  const inertia = (width * width + pivot * pivot) / 3;
  const closing = arm * c.omega - c.vh;
  if (closing > 0) {
    const j = closing * (closing > 1.5 ? 1.24 : 1) / (1 + arm * arm / inertia);
    c.vh += j;
    c.omega -= arm * j / inertia;
    car.shake = Math.max(car.shake || 0, Math.min(4, j * 0.65));
  }
  const angle = wrap(c.roll);
  if (Math.abs(angle) < 0.035 && Math.abs(c.omega) < 1.4 && Math.abs(c.vh) < 1.2) {
    c.roll = c.omega = c.h = c.vh = 0;
  } else if (c.age > 2.5 || (c.age > 1 && Math.abs(c.omega) + Math.abs(c.vh) < 0.4)) {
    // 侧卧或倒扣后就地扶正，避免玩家或 AI 永久卡住。
    c.righting = angle;
    c.elapsed = 0;
  }
  return true;
}

export function stepCrash(car, dt) {
  const c = car.crash;
  c.age += dt;
  car.shake *= Math.exp(-7 * dt);
  let ground = true;
  if (c.righting != null) {
    const t = Math.min(1, (c.elapsed += dt) / 0.78);
    c.roll = c.righting * (1 - t * t * (3 - 2 * t));
    c.h = 1.04 * Math.abs(Math.sin(c.roll)) + rollPivot(car) * (Math.abs(Math.cos(c.roll)) - 1);
    c.vh = c.omega = 0;
    if (t === 1) c.righting = null;
  } else if (!canRollOnWheels(car)) ground = stepRoll(car, c, dt);

  const wheels = canRollOnWheels(car);
  const drag = ground ? (car.surf === 2 ? 1.25 : 1.8) : 0.22;
  const decay = Math.exp(-drag * dt);
  car.angle += c.spin * (1 - decay) / drag;
  c.spin *= decay;
  const ca = Math.cos(car.angle), sa = Math.sin(car.angle);
  const along = ca * c.vx + sa * c.vy, side = ca * c.vy - sa * c.vx;
  const speed = Math.hypot(along, side);
  const grip = car.surf === 2 ? 4.3 : 11;
  const scrub = wheels ? clamp(side, -grip * dt, grip * dt) : 0;
  const rolling = 2.5 + (car.inBrake || along < -8 ? grip * 0.75 : 0);
  const loss = (ground ? (wheels ? rolling : 7) : 0) + 0.001 * speed * speed;
  const keep = Math.max(0, 1 - loss * dt / Math.max(0.01, speed));
  c.vx = (c.vx + sa * scrub) * keep;
  c.vy = (c.vy - ca * scrub) * keep;
  car.speed = Math.hypot(c.vx, c.vy);
  if (wheels && along >= -8 && Math.abs(c.spin) < 0.55 && (Math.abs(side) < 1.5 || car.speed < 1.5)) {
    car.slideV = (side - scrub) * keep;
    car.speed = along * keep;
    car.contactYaw = c.spin;
    car.crash = null;
  }
}
