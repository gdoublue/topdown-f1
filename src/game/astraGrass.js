import { PHYS } from "../config.js";
import { clamp } from "../utils.js";
import { wheelContacts, yawLimit } from "../car/handling.js";
import { grassContacts, nearestIndex } from "../car/physics.js";
import { aeroDecel, driveAccel } from "../car/powertrain.js";
import { maxWheelSlip } from "../car/grassTraction.js";
import { pitLane } from "../track/geometry.js";
import { pitDistance, pitLocal, pitWorld } from "../track/pitLane.js";
import { astraPlan, sample } from "./astraLine.js";
import { pursuitK } from "./astraTraffic.js";

// 与 grassDrive 的方程式后轴峰值一致。以轮上驱动力反算油门，风阻不占轮胎预算。
function tractionLimit(car, v) {
  const perf = car.perf || {};
  const aero = aeroDecel(perf, v);
  const drive = driveAccel(perf, v) + aero;
  return PHYS.grassGrip * 0.62 / Math.max(1, drive);
}

// 高速碰撞可能将车甩到维修楼背后。先沿楼背驶向较近的一端，越过隔离墙再回场。
function aroundPits(car, state, aim) {
  const pit = pitLane;
  if (!pit || Math.abs(pitDistance(pit, car.trackS)) > pit.divider + 45) return false;
  const { u, v } = pitLocal(pit, car.x, car.y);
  if (!state.detour && Math.abs(u) < pit.divider && v > pit.front + 14.4) {
    state.detour = u < 0 ? -1 : 1;
  }
  if (!state.detour) return false;
  const along = state.detour * u;
  const clear = along > pit.divider + 5;
  const target = pitWorld(pit, state.detour * Math.min(along + 10, pit.divider + 16),
    clear ? pit.wall - 3 : pit.front + 24);
  aim.x = target.x;
  aim.y = target.y;
  return true;
}

export function recoverGrass(car, out, dt, state) {
  // 四轮位置比车心地表提前反映单侧压草。首次接管时可能还没积分过。
  const grass = car.grassFraction ?? grassContacts(car, wheelContacts(car),
    nearestIndex(car.x, car.y, car.nearIdx));
  if (!grass && !(state.backing && car.speed < -0.1)) {
    state.backing = false;
    state.detour = 0;
    return false;
  }
  const plan = astraPlan(car, true);
  const ref = sample(plan, car.trackS, state.grassRef ??= {});
  const offset = ref.lat + (car.x - ref.x) * ref.nx + (car.y - ref.y) * ref.ny;
  const side = Math.sign(offset);
  const v = Math.max(0, car.speed);
  const slip = car.slipAngle || 0;
  const heading = car.angle - slip;
  const along = Math.cos(heading) * ref.ny - Math.sin(heading) * ref.nx;
  const outward = side * (Math.cos(heading) * ref.nx + Math.sin(heading) * ref.ny);

  // 斜向回到同侧车道，交还给混战规划器后再并回赛车线。
  const look = 7 + 0.49 * v;
  const aim = sample(plan, car.trackS + look, state.grassAim ??= {});
  const shift = side * (aim.width - 3.5) - aim.lat;
  aim.x += shift * aim.nx;
  aim.y += shift * aim.ny;
  const detour = aroundPits(car, state, aim);
  // 低速车头顶墙时，先倒出转弯空间。楼后障碍位于赛道一侧，方向与外墙相反。
  const towardWall = detour ? -outward : outward;
  if (v < 1 && towardWall > 0.65 && Math.abs(offset) > ref.width) state.backing = true;
  // 前轮刚离开草地时继续倒车，避免在草地和铺装缓冲区的交界处反复换挡。
  const reverse = state.backing && towardWall >= 0.35 && Math.abs(offset) > ref.width - 1;
  if (!reverse && car.speed >= -0.1) state.backing = false;
  const k = pursuitK(car.x, car.y, heading, aim);
  const target = Math.min(aim.limit, detour || along < 0.55 ? 6 : 18 + 40 * (1 - grass));
  const corner = clamp(v * v * Math.abs(k) / PHYS.grassGrip, 0, 1);
  const use = clamp(0.95 - 0.42 * corner + 3 * (car.roadPitch || 0), 0.35, 0.97);
  const peak = tractionLimit(car, v);
  const spinning = maxWheelSlip(car) > 0.1 || car.throttlePress > peak;
  const braking = v > target + 1 || Math.abs(slip) > 0.16;
  const brake = reverse ? (car.speed < -4 ? 0 : 1) : car.speed < -0.1 ? 0.5
    : braking ? (along < 0.55 ? 0.66 : 0.24) : spinning ? 0.08 : 0;
  const throttle = brake || reverse ? 0 : Math.min(1, peak * use, Math.max(0, target - v));

  // 草地上车头转得比速度方向快。限制期望横摆，并对侧偏和碰撞残余横摆反打。
  const loose = PHYS.grassGrip * Math.sqrt(Math.max(0.09, 1 - (brake || throttle / peak) ** 2));
  const grip = plan.grip * (1 - grass) + loose * grass;
  const omega = yawLimit(car, v, grip + 0.125 * v * grass, plan.omega);
  const maxYaw = 0.97 * grip / Math.max(1, v);
  const desired = clamp(v * k, -maxYaw, maxYaw);
  const yaw = desired - slip / Math.max(0.18, dt) - (car.contactYaw || 0);
  const steer = state.backing || car.speed < -0.1 ? (detour ? -state.detour * side : side)
    : along < 0 && !detour ? (outward > 0.2 ? -side : side)
    : clamp(yaw / Math.max(0.01, omega), -1, 1);
  out.steer = steer;
  out.left = steer < -0.05;
  out.right = steer > 0.05;
  out.brakeAnalog = brake;
  out.brake = reverse && brake ? 2 : brake ? 1 : 0;
  out.throttle = throttle;
  out.up = throttle > 0;
  out.targetSpeed = target;
  out.targetX = aim.x;
  out.targetY = aim.y;
  return true;
}
