import { brakeDecel, safeBrakePressure } from "../car/braking.js";
import { aeroDecel, driveAccel } from "../car/powertrain.js";
import { clamp } from "../utils.js";
import { controls, driveAstra } from "./astraDriver.js";
import { recoverGrass } from "./astraGrass.js";

// 由当前风阻、坡度和速度表反解轮上驱动力。抽头后自然减速，保留尾流带来的速度差。
function pedals(car, out, plan, ref, slow, steer) {
  const v = Math.max(0, car.speed);
  const perf = car.perf || {};
  const tow = car.slipstream || 0;
  const maxBrake = brakeDecel(perf, v, tow);
  const drag = aeroDecel(perf, v, tow);
  const drive = driveAccel(perf, v, tow) + drag;
  const a = ref.limit >= plan.top - 0.01 ? drive
    : clamp(ref.accel, -maxBrake, 12) + 12 * (ref.limit - v) + 9.81 * (car.roadPitch || 0);
  const demand = Math.max(slow, a < -drag ? -a / maxBrake : 0);
  const pressure = v > 1 && demand > 0
    ? clamp(demand + 1.3 * (demand - (car.brakePress || 0)), 0, safeBrakePressure(perf, v)) : 0;
  const throttle = pressure > 0 ? 0 : clamp((a + drag) / Math.max(1, drive), 0, 1);
  controls(out, steer, throttle, pressure);
  out.targetSpeed = ref.limit;
}

const strategy = { states: new WeakMap(), draft: true, recover: recoverGrass, pedals };

export function astraDriverV2(car, out, dt, otherCars) {
  return driveAstra(car, out, dt, otherCars, strategy);
}
