// 混战短时域规划。预测邻车一次，所有候选走线与同一组预测比较。
import { LAP_LENGTH, isLinear } from "../track/geometry.js";
import { CAR_LENGTH, CAR_WIDTH, getCarDistance } from "../car/physics.js";
import { brakeDecel, meanBrakeDecel, plannedDecel } from "../car/braking.js";
import { driveAccel } from "../car/powertrain.js";
import { PHYS } from "../config.js";
import { clamp } from "../utils.js";
import { sample } from "./astraLine.js";

// 14 次积分覆盖 1.26 秒。偏移量相对赛车线，以米为单位，逐点按可用路宽限幅。
const H = 0.09, STEPS = 14;
const OFFSETS = [0, -1.5, 1.5, -3, 3, -4.5, 4.5, -6, 6, -8, 8, -11, 11];
const BRAKES = [0, 0.45, 1];

export function aimPoint(plan, s, v, k, bias, aim) {
  const tight = clamp((Math.abs(k) - 0.008) / 0.027, 0, 1);
  const look = (6 + v * 0.39) * (1 - 0.35 * tight);
  sample(plan, s + look, aim);
  const bound = aim.width - 1.25;
  const shift = clamp(aim.lat + bias, -bound, bound) - aim.lat;
  aim.x += aim.nx * shift;
  aim.y += aim.ny * shift;
}

export function pursuitK(x, y, angle, aim) {
  const dx = aim.x - x, dy = aim.y - y;
  return 2 * (dy * Math.cos(angle) - dx * Math.sin(angle)) / Math.max(1, dx * dx + dy * dy);
}

function lateral(x, y, ref) {
  return ref.lat + (x - ref.x) * ref.nx + (y - ref.y) * ref.ny;
}

function forecast(plan, car, otherCars, dt) {
  const traffic = [];
  const ref = {};
  for (const o of otherCars || []) {
    if (o === car || o.finished || !Number.isFinite(o.trackS)) continue;
    let d = o.trackS - car.trackS;
    if (!isLinear) {
      if (d > LAP_LENGTH / 2) d -= LAP_LENGTH;
      if (d < -LAP_LENGTH / 2) d += LAP_LENGTH;
    }
    const relative = car.speed - o.speed;
    if (d > 42 + Math.max(0, relative) * 1.35 || d < -14 + Math.min(0, relative)) continue;
    sample(plan, o.trackS, ref);
    const { x, y, speed } = o;
    const slip = o.slipAngle || 0;
    const lat = lateral(x, y, ref);
    const heading = o.angle - slip;
    const drift = speed * (Math.cos(heading) * ref.nx + Math.sin(heading) * ref.ny);
    const startLat = ref.lat;
    const braking = o.braking || o.inBrake > 0;
    const accel = braking ? Math.min(o.accel || -30, -12) : clamp(o.accel || 0, -6, 12);
    let v = speed, predictedLat = lat;
    // 物理步内逐车更新，近距离留出半步的位置误差。
    const delay = dt * 0.5;
    d -= clamp(speed * delay, 0, 1.3);
    let prevX = x, prevY = y;
    const yaw = o.yawRate || 0;
    const path = [];
    for (let j = 1; j <= STEPS; j++) {
      const t = j * H - delay;
      const a = Math.max(-brakeDecel(o.perf, v, o.slipstream), j <= 3 ? accel : Math.min((ref.limit - v) * 5, 4));
      const next = Math.max(0, v + a * H);
      d += 0.5 * (v + next) * H / clamp(1 - ref.bend * predictedLat, 0.64, 1.45);
      v = next;
      sample(plan, car.trackS + d, ref);
      // 近处以实际侧向速度外推，远处逐渐跟随弯道，避免在发夹弯沿切线飞出。
      const follow = clamp(t / 0.8, 0, 1);
      predictedLat = lat + drift * t / (1 + 2.8 * t) + (ref.lat - startLat) * follow * 0.65;
      predictedLat = clamp(predictedLat, 0.9 - ref.width, ref.width - 0.9);
      const blend = clamp((t - 0.15) / 0.5, 0, 1);
      const distance = (speed + (v - speed) * 0.5) * t;
      const arc = heading + yaw * t * 0.5;
      const px = (x + distance * Math.cos(arc)) * (1 - blend) + (ref.x + ref.nx * (predictedLat - ref.lat)) * blend;
      const py = (y + distance * Math.sin(arc)) * (1 - blend) + (ref.y + ref.ny * (predictedLat - ref.lat)) * blend;
      const angle = Math.atan2(py - prevY, px - prevX) + slip;
      path.push({ x: px, y: py, cos: Math.cos(angle), sin: Math.sin(angle), v });
      prevX = px;
      prevY = py;
    }
    traffic.push(path);
  }
  return traffic;
}

// 以简化单轨模型向前积分。保留转向滞后、侧偏、制动占用抓地和弯道内外线的里程差。
function evaluate(plan, ego, traffic, bias, slow, previous) {
  let { s, x, y, v, angle, slip, yaw } = ego;
  const ref = {}, aim = {};
  sample(plan, s, ref);
  // 高速段重新加速耗时更长，只有明显的接触风险才值得牺牲尾速。
  let cost = 0.035 * bias * bias + 0.18 * Math.abs(bias - previous)
    + slow * (12 + 45 * (v / plan.top) ** 4);
  let clearance = Infinity;
  for (let j = 0; j < STEPS; j++) {
    aimPoint(plan, s, v, ref.k, bias, aim);
    const k = pursuitK(x, y, angle - slip, aim);
    const brake = plannedDecel(ego.perf, v, ego.slipstream);
    const accel = clamp(ref.accel + 10 * (ref.limit - v), -brake, driveAccel(ego.perf, v, ego.slipstream));
    const a = j < 2 && slow ? Math.min(accel, -brake * slow) : accel;
    const next = clamp(v + a * H, 0, plan.top);
    const speed = 0.5 * (next + v);
    const longMax = a < 0 ? brake : PHYS.brake * (plan.brakeMult ?? 1);
    const latMax = plan.grip * Math.sqrt(Math.max(PHYS.frictionLatFloor, 1 - (a / longMax) ** 2));
    const omega = Math.min(0.14 * speed, plan.omega, latMax / Math.max(1, speed));
    const turn = clamp(k * speed, -omega, omega);
    const demand = clamp((Math.abs(turn) * speed / latMax - 0.32) / 0.68, 0, 1);
    const nextSlip = slip + (0.062 * Math.sign(turn) * demand ** 1.65 - slip) * 0.65;
    const rotation = H * (yaw * 0.46 + turn * 0.54);
    const travel = angle + 0.5 * (rotation - slip - nextSlip);
    x += speed * H * Math.cos(travel);
    y += speed * H * Math.sin(travel);
    angle += rotation;
    yaw = turn;
    slip = nextSlip;
    v = next;
    // 沿切线修正弧长，弯内侧同样的行驶距离会推进更多中心线里程。
    s += speed * H;
    sample(plan, s, ref);
    const lat = lateral(x, y, ref);
    const scale = clamp(1 - ref.bend * lat, 0.6, 1.5);
    s += ((x - ref.x) * ref.ny - (y - ref.y) * ref.nx) / scale;
    const w = 1 - 0.8 * j / STEPS;
    clearance = Math.min(clearance, ref.width - Math.abs(lat));
    const edge = Math.max(0, Math.abs(lat) - ref.width + 1.15);
    cost += w * (edge * edge * 22 + 0.009 * (lat - ref.lat) ** 2);
    const cos = Math.cos(angle), sin = Math.sin(angle);
    for (const path of traffic) {
      const other = path[j];
      const dx = other.x - x, dy = other.y - y;
      if (dx * dx + dy * dy > 100) continue;
      const fx = cos + other.cos, fy = sin + other.sin;
      const norm = 1 / Math.max(0.35, Math.sqrt(fx * fx + fy * fy));
      const gap = (dx * fx + dy * fy) * norm;
      if (Math.abs(gap) > CAR_LENGTH + 3) continue;
      const side = Math.abs(dx * fy - dy * fx) * norm;
      // 大速度差下车头即使已越过前车尾部，侧向交叠仍会导致严重掉速。
      const closing = clamp((v - other.v - 3) / 18, 0, 1) * w * w;
      const overlap = Math.max(0, CAR_WIDTH + 0.8 + 0.6 * closing - side);
      const near = clamp((CAR_LENGTH + 3 - Math.abs(gap)) / 3, 0, 1);
      const risk = gap < -2 ? 0.15 : 1 + 1.5 * closing;
      cost += w ** 3 * risk * near * (overlap * 8 + overlap * overlap * 9);
    }
  }
  return { cost: cost - 0.55 * (s - ego.s) - 0.45 * v, clearance };
}

export function planTraffic(plan, car, otherCars, dt, state) {
  const traffic = forecast(plan, car, otherCars, dt);
  const ego = {
    s: car.trackS, x: car.x, y: car.y, v: Math.max(0, car.speed),
    perf: car.perf, slipstream: car.slipstream,
    angle: car.angle, slip: car.slipAngle || 0, yaw: car.yawRate || 0,
  };
  // 出弯时车群可能已经落后，仍需确认当前速度和侧偏足以留在赛道内。
  if (!traffic.length && !state.bias) {
    state.slow = 0;
    if (Math.abs(car.steerCmd) > 0.8) {
      const free = evaluate(plan, ego, traffic, 0, 0, 0);
      if (free.clearance < 0.4) {
        const lift = evaluate(plan, ego, traffic, 0, 0.25, 0);
        if (lift.clearance > free.clearance + 0.1) state.slow = 0.25;
      }
    }
    return;
  }
  let best = Infinity, chosenBias = 0, chosenSlow = 0;
  for (const bias of OFFSETS) {
    for (const slow of BRAKES) {
      const { cost } = evaluate(plan, ego, traffic, bias, slow, state.bias);
      if (cost < best) {
        best = cost;
        chosenBias = bias;
        chosenSlow = slow;
      }
    }
  }
  state.bias = chosenBias;
  state.slow = chosenSlow;
}

// 每个物理步检查相对制动距离，覆盖两次规划之间的急刹或切入。
export function safetyBrake(car, otherCars, dt) {
  let brake = 0;
  for (const o of otherCars || []) {
    if (o === car || o.finished) continue;
    const closing = car.speed - o.speed;
    if (closing < 0.8) continue;
    const g = getCarDistance(car, o);
    const gap = g.sLon - CAR_LENGTH;
    const brakeCap = meanBrakeDecel(car.perf, car.speed, Math.max(0, o.speed), car.slipstream);
    if (gap < -0.65 || gap > 1.8 + closing * (0.12 + closing / brakeCap)) continue;
    const time = clamp(gap / closing, 0, 0.32);
    const sideSpeed = Math.sin(o.angle - car.angle) * (o.speed + car.speed) * 0.5
      - g.sLon * ((o.yawRate || 0) + (car.yawRate || 0)) * 0.5;
    const atEntry = g.dLat + sideSpeed * time;
    const atSide = atEntry + sideSpeed * Math.min(0.10, 3.5 / closing);
    if (atEntry * atSide > 0 && Math.min(Math.abs(atEntry), Math.abs(atSide)) > CAR_WIDTH + 0.45) continue;
    const free = gap - 0.4 - o.speed * dt * 0.5 - closing * 0.10;
    const need = closing * closing / (2 * Math.max(0.1, free) * brakeCap) + (o.braking ? 0.18 : 0);
    if (need > 0.45 || free < 0) brake = Math.max(brake, clamp(need + 0.25, 0, 1));
  }
  return brake;
}
