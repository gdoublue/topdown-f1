// 玩家自动驾驶。预计算整圈走线和速度上限，混战时滚动选择转向目标与制动力。
import { PHYS } from "../config.js";
import { clamp } from "../utils.js";
import { FORMULA, chassisFor, yawLimit } from "../car/handling.js";
import { brakeDecel, extraBrakeDistance, longitudinalUse, safeBrakePressure } from "../car/braking.js";
import { superDriver } from "./ai.js";
import { astraPlan, sample } from "./astraLine.js";
import { aimPoint, pursuitK, planTraffic, safetyBrake } from "./astraTraffic.js";

const classic = { states: new WeakMap(), pedals, draft: false };

export function controls(out, steer, throttle, brake) {
  out.steer = clamp(steer, -1, 1);
  out.left = out.steer < -0.05;
  out.right = out.steer > 0.05;
  out.brakeAnalog = brake;
  out.brake = brake > 0.6 ? 2 : brake > 0.1 ? 1 : 0;
  out.throttle = throttle;
  out.up = throttle > 0;
}

// 用赛车线上的速度平方差作前馈，反馈补偿液压建压延迟。
function pedals(car, out, plan, ref, slow, steer, state) {
  const v = car.speed;
  const extra = extraBrakeDistance(car.perf, Math.max(0, v), car.slipstream);
  if (extra > 0) {
    const ahead = sample(plan, car.trackS + extra, state.ahead);
    if (ahead.limit < ref.limit) ref = ahead;
  }
  const brake = brakeDecel(car.perf, v, car.slipstream);
  const a = clamp(ref.accel, -brake, 12) + 12 * (ref.limit - v);
  const demand = Math.max(slow, -a / brake);
  const pressure = demand > 0 && v > 1
    ? clamp(demand + 1.3 * (demand - (car.brakePress || 0)), 0, safeBrakePressure(car.perf, v)) : 0;
  const throttle = ref.limit >= plan.top - 0.01 ? 1 : clamp(a / Math.max(1, 14 - 0.1 * v), 0, 1);
  controls(out, steer, pressure > 0 ? 0 : throttle, pressure);
  out.targetSpeed = ref.limit;
}

function pursuit(car, plan, aim, dt) {
  const k = pursuitK(car.x, car.y, car.angle - (car.slipAngle || 0), aim);
  const v = Math.max(2, car.speed);
  const used = longitudinalUse(car);
  const bank = car.roadRoll || 0;
  const grip = plan.grip * Math.sqrt(Math.max(PHYS.frictionLatFloor, 1 - used * used) / (1 + bank * bank))
    - Math.sign(k) * 9.81 * bank;
  const omega = yawLimit(car, v, grip, plan.omega);
  const cmd = clamp(v * k / omega, -1, 1);
  const rate = Math.max(20, (car.perf?.steerRate ?? 11) * 2.45);
  const lag = 0.55 / Math.expm1(rate * Math.max(0.008, dt));
  return cmd + lag * (cmd - (car.steerCmd || 0));
}

export function astraDriver(car, out, dt, otherCars) {
  return driveAstra(car, out, dt, otherCars, classic);
}

// 两版共用转向、逆向接管和避碰。策略分别持有每辆车的状态，切换时互不继承。
export function driveAstra(car, out, dt, otherCars, strategy) {
  if (chassisFor(car) !== FORMULA) {
    out.throttle = undefined;
    out.brakeAnalog = 0;
    return superDriver(car, out, dt, otherCars);
  }
  const traffic = car.finished ? null : otherCars;
  const plan = astraPlan(car, strategy.draft);
  const s = car.trackS, v = Math.max(0, car.speed);
  let state = strategy.states.get(car);
  if (state?.plan !== plan) {
    state = { plan, bias: 0, slow: 0, timer: 0, ref: {}, aim: {}, ahead: {}, grass: {} };
    strategy.states.set(car, state);
  }
  if (strategy.recover?.(car, out, dt, state.grass)) {
    state.timer = state.turn = state.bias = state.slow = 0;
    const slow = v > 1 ? safetyBrake(car, traffic, dt, strategy.draft) : 0;
    if (slow > out.brakeAnalog) controls(out, out.steer, 0, slow);
    return;
  }
  const ref = sample(plan, s, state.ref, strategy.draft ? car.slipstream : 0, state.clear);
  // 中途接管逆向车辆时，目标在车尾正后方，纯追踪可能给出接近零的转向。
  // 按赛道中心选择空间宽的一侧。压草后以小油门转到朝向场内，避免全油门推向护栏。
  const heading = Math.cos(car.angle) * ref.nx + Math.sin(car.angle) * ref.ny;
  const forward = Math.cos(car.angle) * ref.ny - Math.sin(car.angle) * ref.nx;
  if (forward < 0 || (state.turn && state.turn * heading < 0.3)) {
    const side = ref.lat + (car.x - ref.x) * ref.nx + (car.y - ref.y) * ref.ny;
    state.turn ||= Math.abs(heading) > 0.15 ? -Math.sign(heading) : (side >= 0 ? 1 : -1);
    controls(out, state.turn, clamp((6 - v) * 0.6, 0, 1), v > 7 ? 1 : 0);
    state.timer = state.bias = state.slow = 0;
    out.targetX = ref.x;
    out.targetY = ref.y;
    out.targetSpeed = 6;
    return;
  }
  state.turn = 0;
  state.timer -= dt;
  if (state.timer <= 1e-6) {
    planTraffic(plan, car, traffic, dt, state);
    state.timer += 0.05;
  }
  aimPoint(plan, s, v, ref.k, state.bias, state.aim);
  out.targetX = state.aim.x;
  out.targetY = state.aim.y;
  const steer = pursuit(car, plan, state.aim, dt);
  const slow = Math.max(state.slow, safetyBrake(car, traffic, dt, strategy.draft));
  strategy.pedals(car, out, plan, ref, slow, steer, state);
}
