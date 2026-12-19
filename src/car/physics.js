import { BANK_EXTENSION, RUNOFF, surfaceAt } from "../track/surface.js";
import { limitPitSpeed, resolvePitContact, updatePitProfile } from "./pitDriving.js";
import { carContact, applyCarContact, CAR_LENGTH, CAR_WIDTH } from "./contact.js";
import { resolveWallContact } from "./wallContact.js";
import { beginSpin, canRollOnWheels, planarVelocity, stepCrash } from "./crash.js";
import { brakeDecel, brakeLockTarget, longitudinalUse } from "./braking.js";
import { AXLE_MIN_SPEED, resetAxleGrip, stepAxleGrip } from "./axleGrip.js";
import { aeroDecel, coastDecel, driveAccel } from "./powertrain.js";
import { grassDrive } from "./grassTraction.js";
import { kartSkidMeta } from "./kartEffects.js";
// 赛车物理：加减速、转向（抓地极限模型）、路面判定、轮胎印与粒子
import { chassisFor, wheelContacts, ROAD_EV, SPORT_EV, TRUCK, steeringCommand, integrateSteering, yawLimit } from "./handling.js";
import { PHYS } from "../config.js";
import { WORLD, pts, N, nor, tan, hw, cumDist, LAP_LENGTH, isLinear, roadAt, terrainAt } from "../track/geometry.js";
import { clamp } from "../utils.js";

// 沿赛道中心线计算发车格精确坐标：
// 环形赛道：从起终点线向后方回退 distMeters；线性赛道：从起点向前推进（直线竞速并排同线发车）
function getGridSlotGeometry(distMeters, lateralOff, forward = false) {
  let accumulated = 0;
  let curr = 0; // 起终点线点 pts[0]
  const maxSteps = N;

  for (let step = 0; step < maxSteps; step++) {
    const next = forward
      ? Math.min(curr + 1, N - 1)
      : (curr - 1 + N) % N;
    const segLen = Math.hypot(pts[next].x - pts[curr].x, pts[next].y - pts[curr].y);
    if (accumulated + segLen >= distMeters) {
      const remain = distMeters - accumulated;
      const t = segLen > 1e-4 ? remain / segLen : 0;
      // 在 curr 和 next 之间平滑线性插值
      const cx = pts[curr].x + (pts[next].x - pts[curr].x) * t;
      const cy = pts[curr].y + (pts[next].y - pts[curr].y) * t;
      const tx = tan[curr].x * t + tan[next].x * (1 - t);
      const ty = tan[curr].y * t + tan[next].y * (1 - t);
      const tmag = Math.hypot(tx, ty) || 1;
      const nx = -ty / tmag;
      const ny = tx / tmag;

      return {
        x: cx + nx * lateralOff,
        y: cy + ny * lateralOff,
        angle: Math.atan2(ty, tx),
        idx: forward ? next : curr
      };
    }
    accumulated += segLen;
    curr = next;
    if (forward && curr >= N - 1) break;
  }

  // 兜底返回起终点线附近
  const fallbackIdx = forward ? Math.min(N - 2, 2) : (N - 2 + N) % N;
  return {
    x: pts[fallbackIdx].x + nor[fallbackIdx].x * lateralOff,
    y: pts[fallbackIdx].y + nor[fallbackIdx].y * lateralOff,
    angle: Math.atan2(tan[fallbackIdx].y, tan[fallbackIdx].x),
    idx: fallbackIdx
  };
}

export function createCar(gridPos = 0) {
  // 模拟真实 FIA F1 发车规格：
  // 杆位 (P1) 距离起跑线 12 米，后续每格前后交错距离为精确 8 米（真实 1x1 棋盘式格位，整套发车格纵向仅 24 米）
  // 左右横向错开 ±1.7 米，确保所有赛道（包括 7km 斯帕）发车时所有赛车在视野内紧凑同框呈现实况
  const POLE_OFFSET_M = 12.0;
  const GRID_INTERVAL_M = 8.0;
  const distBehindStart = POLE_OFFSET_M + gridPos * GRID_INTERVAL_M;

  let slot, raceDist0, trackS0;
  if (isLinear) {
    // 直线竞速：所有车同一基准线并排发车（公平冲刺），横向成对等距展开。
    // 车道间距 2.8m（车宽 2.0m + 0.8m 侧向间隙），并按当前沥青半宽收边，避免车辆摆出路面
    const laneGap = 2.8;
    const laneEdge = hw[0] - 1.6;
    const side = gridPos % 2 === 0 ? 1 : -1;
    const lateralOff = clamp(side * (laneGap * 0.5 + Math.floor(gridPos / 2) * laneGap),
      -laneEdge, laneEdge);
    slot = getGridSlotGeometry(POLE_OFFSET_M, lateralOff, true);
    raceDist0 = 0;
    trackS0 = POLE_OFFSET_M;
  } else {
    const lateralOff = (gridPos % 2 === 0 ? 1.7 : -1.7);
    slot = getGridSlotGeometry(distBehindStart, lateralOff);
    raceDist0 = -distBehindStart;
    trackS0 = (LAP_LENGTH - distBehindStart + LAP_LENGTH) % LAP_LENGTH;
  }

  const car = {
    x: slot.x,
    y: slot.y,
    angle: slot.angle,
    speed: 0, steer: 0,
    steerCmd: 0,        // 物理转向执行器（渐进打舵 / 速度灵敏度 / 自动回正）
    yawRate: 0, contactYaw: 0,  // 转向与碰撞分别产生的横摆角速度（rad/s）
    crash: null,
    slipAngle: 0,       // 车身侧偏角 β（rad，速度方向 = angle - slipAngle）
    axleSlipRef: null,  // 碰撞失稳期间的正常侧偏参考值。null 表示已恢复
    frontSlide: 0, rearSlide: 0, // 两轴超过抓地峰值后的滑动程度
    brakePress: 0,      // 液压制动压力（0~1，渐进建压与释放）
    brakeLock: 0,       // 方程式前轮抱死程度，影响制动效率与转向
    throttlePress: 0,   // 油门开度（0~1，平滑响应）
    driveUse: 0,        // 轮上驱动力请求占驱动轮抓地的比例，不含风阻
    wheelSlip: null,    // 草地上各驱动轮超出滚动的胎面线速度（m/s）
    slipstream: 0,      // 当前尾流减阻比例，由全场车辆积分前的相对位置决定
    lockShake: 0,       // 锁胎/搓胎高频微震反馈
    idx: slot.idx, nearIdx: slot.idx,
    prevSpeed: 0, accel: 0,
    braking: false, shake: 0,
    // 上一步的原始控制量（供对手算法 / 刹车灯 / 遥测读取）
    inUp: false, inBrake: 0, inSteer: 0,
    gLon: 0, gLat: 0, gTotal: 0,
    gridPos,
    raceDist: raceDist0,
    trackS: trackS0,
    skidI: 0,           // 轮胎印强度状态（起印/收印渐变，0 = 无）
    prevWheels: null,
    wheelPos: null,     // 当前帧四轮世界坐标（供 3D 精准单轮锁胎冒烟）
    slideV: 0           // 草坡和撞击带来的额外侧向速度（m/s）
  };
  // 停车状态也要有路面高度/坡度：roadY 平时由 stepCar 每帧刷新，
  // 但发车倒计时期间物理不推进，缺了它车体在 3D 里会停在 y=0，
  // 被有海拔的赛道（上海起跑区 +2.3m、斯帕更高）整台埋进沥青路面里。
  updateRoadProfile(car);
  return car;
}

function distToSegmentSquared(px, py, ax, ay, bx, by) {
  const abx = bx - ax, aby = by - ay;
  const apx = px - ax, apy = py - ay;
  const len2 = abx * abx + aby * aby;
  if (len2 < 1e-6) return apx * apx + apy * apy;
  let t = (apx * abx + apy * aby) / len2;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const qx = ax + t * abx - px;
  const qy = ay + t * aby - py;
  return qx * qx + qy * qy;
}

export function nearestIndex(x, y, hintIdx = -1) {
  const idxAt = (i) => isLinear
    ? Math.min(Math.max(i, 0), N - 1)
    : ((i % N) + N) % N;

  let bi = hintIdx;
  if (hintIdx >= 0 && hintIdx < N) {
    const WIN = 20;
    let best = Infinity;
    for (let offset = -WIN; offset <= WIN; offset++) {
      const i = idxAt(hintIdx + offset);
      const dx = pts[i].x - x, dy = pts[i].y - y;
      const d = dx * dx + dy * dy;
      if (d < best) { best = d; bi = i; }
    }
    if (best >= 3600) bi = -1;
  }

  if (bi < 0 || bi >= N) {
    let best = Infinity, found = 0;
    for (let i = 0; i < N; i++) {
      const dx = pts[i].x - x, dy = pts[i].y - y;
      const d = dx * dx + dy * dy;
      if (d < best) { best = d; found = i; }
    }
    bi = found;
  }

  // 严格线段正交几何投影：求解到赛道中心线的最短垂直距离与精确沿赛道物理米数 s
  const prevI = idxAt(bi - 1);
  const nextI = idxAt(bi + 1);
  const dPrev = distToSegmentSquared(x, y, pts[prevI].x, pts[prevI].y, pts[bi].x, pts[bi].y);
  const dNext = distToSegmentSquared(x, y, pts[bi].x, pts[bi].y, pts[nextI].x, pts[nextI].y);
  const dExact = Math.sqrt(Math.min(dPrev, dNext));

  let segIdx = bi, segT = 0;
  if (dPrev < dNext) {
    segIdx = prevI;
    const abx = pts[bi].x - pts[prevI].x, aby = pts[bi].y - pts[prevI].y;
    const apx = x - pts[prevI].x, apy = y - pts[prevI].y;
    const len2 = abx * abx + aby * aby;
    segT = len2 > 1e-4 ? clamp((apx * abx + apy * aby) / len2, 0, 1) : 0;
  } else {
    segIdx = bi;
    const abx = pts[nextI].x - pts[bi].x, aby = pts[nextI].y - pts[bi].y;
    const apx = x - pts[bi].x, apy = y - pts[bi].y;
    const len2 = abx * abx + aby * aby;
    segT = len2 > 1e-4 ? clamp((apx * abx + apy * aby) / len2, 0, 1) : 0;
  }

  let s = 0;
  if (cumDist && cumDist.length > segIdx + 1) {
    const segDist = (cumDist[segIdx + 1] - cumDist[segIdx]) * segT;
    s = isLinear
      ? cumDist[segIdx] + segDist
      : (cumDist[segIdx] + segDist) % (LAP_LENGTH || 5000);
  }

  return { i: bi, d: dExact, s };
}

// 方程式主路靠动力与阻力自然平衡，只有电子限速和其他路面需要额外降速。
function limitSpeed(speed, perf, surf, dt) {
  if (surf === 2) return speed;
  if (surf === 0 && perf.powerKW == null) return speed;
  const limit = (perf.maxSpeed ?? PHYS.maxSpeed)[surf === RUNOFF ? 0 : surf];
  return speed > limit ? Math.max(limit, speed - 120 * dt) : speed;
}

// 直线赛基准用时（毫秒）：静止起步、全油门、无尾流，按该车纵向物理积分。
// 各车型极速差距很大（F1 ≈360km/h，U9 ≈496km/h），固定时间阈值会把高极速
// 电车的合法成绩判成作弊；成绩校验以这里的物理下限为基准。
export function estimateStraightTimeMs(perf, distance) {
  perf = perf || {};
  const dt = 1 / 120;
  let v = 0, s = 0, t = 0;
  while (s < distance && t < 3600) {
    v = limitSpeed(v + driveAccel(perf, v) * dt, perf, 0, dt);
    s += v * dt;
    t += dt;
  }
  return t * 1000;
}

/* ============ 赛道纵向剖面（P1 起伏 / banking） ============
   由 trackS 弧长采样中心线高度/坡度/横坡，叠加横向偏移的 banking 分量。
   写入 car.roadY（渲染高度）、car.roadPitch（沿车头等效坡度，+ = 上坡）、
   car.roadRoll（等效横坡，+ = 车身 +nor 侧更高）。
   出界后与地面采样器同口径：草肩 (hw+7) 内保持路面高度，40m 内落到
   真实 DEM 地形；无地形数据的赛道落到 0。 */
export function updateRoadProfile(car) {
  if (updatePitProfile(car)) return car;
  if (car.trackS == null) { car.roadY = 0; car.roadPitch = 0; car.roadRoll = 0; return car; }
  const prof = roadAt(car.trackS);
  const i = prof.i;
  const dx = car.x - pts[i].x, dy = car.y - pts[i].y;
  const dLat = dx * nor[i].x + dy * nor[i].y;
  const edge = (hw[i] ?? 7) + BANK_EXTENSION;
  const aLat = Math.abs(dLat);
  const roadY = prof.y + prof.bank * Math.max(-edge, Math.min(edge, dLat));
  const dth = Math.cos(car.angle - Math.atan2(tan[i].y, tan[i].x));
  // 出界后与 3D 地面采样器 (makeGroundSampler) 完全同口径：
  // 草肩 (hw+7) 内保持路面高度，再经 40m smoothstep 平滑过渡到真实 DEM 地形（无 DEM 赛道落到 0）
  const shoulder = (hw[i] ?? 7) + 7;
  let t = (aLat - shoulder) / 40;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const fall = t * t * (3 - 2 * t);
  if (!terrainAt) {
    car.roadY = roadY * (1 - fall);
    car.roadPitch = prof.grade * dth * (1 - fall);
    car.roadRoll = prof.bank * dth * (1 - fall);
    return car;
  }
  const tY = terrainAt(car.x, car.y);
  car.roadY = roadY * (1 - fall) + tY * fall;
  // 离路后附加地形坡度（视觉俯仰/侧倾）；在路面上完全跳过地形采样
  let gF = 0, gL = 0;
  if (fall > 0) {
    const ca = Math.cos(car.angle), sa = Math.sin(car.angle);
    gF = (terrainAt(car.x + ca * 5, car.y + sa * 5) - terrainAt(car.x - ca * 5, car.y - sa * 5)) / 10;
    gL = (terrainAt(car.x - sa * 3, car.y + ca * 3) - terrainAt(car.x + sa * 3, car.y - ca * 3)) / 6;
  }
  car.roadPitch = prof.grade * dth * (1 - fall) + gF * fall;
  car.roadRoll = prof.bank * dth * (1 - fall) + gL * fall;
  return car;
}

function grassGrip(car) {
  return chassisFor(car) === TRUCK ? 6.2 : PHYS.grassGrip;
}

// 只在路边额外投影四轮。轮心归属也决定泥沟和飞溅的起点。
export function grassContacts(car, wheels, near) {
  if (near.d < hw[near.i] - 3) return 0;
  let count = 0;
  for (const p of Object.values(wheels)) {
    p.grass = surfaceAt(nearestIndex(p.x, p.y, near.i), p.x, p.y) === 2;
    if (p.grass) count++;
  }
  return count / 4;
}

export function stepLongitudinal(car, dt, input, surf, grass = surf === 2 ? 1 : 0, wheels = null) {
  // 直线测试台和单独的纵向积分没有本步的转向请求。
  const prev = car.speed;
  stepPowertrain(car, dt, input, surf, grass, wheels);
  finishLongitudinal(car, dt, prev, surf, grass, 0, 0);
}

function stepPowertrain(car, dt, input, surf, grass, wheels) {
  const perf = car.perf || {};
  const up = input.up;
  const brake = input.brake;      // 0 无 / 1 轻刹 / 2 重刹（优先级高于油门）
  const isEV = perf.powerKW != null;
  // 手动驾驶的子步也可能驶出主路或进入维修区。
  if (surf !== 0 || car.pit || car.finished || car.speed <= 0) car.slipstream = 0;
  const dragReduction = car.slipstream || 0;

  // 渐进油门与液压制动建压：支持模拟量输入（手机线性踏板 0~1）与键盘 0/1 渐进平滑
  const hasBrakeAnalog = typeof input.brakeAnalog === "number" && input.brakeAnalog > 0;
  const targetBrake = hasBrakeAnalog
    ? clamp(input.brakeAnalog, 0, 1)
    : (brake === 2 ? 1.0 : (brake === 1 ? PHYS.lightBrakeFactor : 0));
  const bRate = targetBrake > (car.brakePress || 0) ? 20 : 28;
  car.brakePress = (car.brakePress || 0) + (targetBrake - (car.brakePress || 0)) * -Math.expm1(-dt * bRate * 1.2);
  if (targetBrake === 0 && car.brakePress < 0.015) car.brakePress = 0;

  const hasThrottleAnalog = typeof input.throttle === "number";
  const targetThrottle = (brake === 0 && !hasBrakeAnalog && up)
    ? (hasThrottleAnalog ? clamp(input.throttle, 0, 1) : 1.0)
    : 0.0;
  const tRate = targetThrottle > (car.throttlePress || 0) ? (isEV ? 30 : 22) : 28;
  car.throttlePress = (car.throttlePress || 0) + (targetThrottle - (car.throttlePress || 0)) * -Math.expm1(-dt * tRate * 1.2);
  if (targetThrottle === 0 && car.throttlePress < 0.015) car.throttlePress = 0;

  const prev = car.speed;
  let drive = 0;
  car.driveUse = 0;
  const grip = grassGrip(car);
  const deformation = PHYS.grassRolling * (0.5 + 0.5 * Math.min(1, Math.abs(prev) / 12));
  const rolling = grass * (deformation + Math.abs(prev) * 0.034);
  const aero = grass ? aeroDecel(perf, prev) : 0;
  car.grassUse = 0;
  car.grassYaw = 0;
  car.braking = false;
  const lock = car.brakeLock || 0;
  const targetLock = !perf.chassis && prev > 0 ? brakeLockTarget(prev, car.brakePress) : 0;
  car.brakeLock = lock + (targetLock - lock) * -Math.expm1(-dt * (targetLock > lock ? 10 : 30));
  if (car.brakeLock < 0.001 && !targetLock) car.brakeLock = 0;
  const allowReverse = input.allowReverse !== false;
  if (!grass) car.wheelSlip = null;
  if (brake !== 2 || prev > 0 || !allowReverse) car.reverseHold = 0;
  if (brake > 0 || hasBrakeAnalog || (car.brakePress > 0.04 && !up)) {
    car.wheelSlip = null;
    const baseBrake = brakeDecel(perf, prev, dragReduction);
    const minLight = (!hasBrakeAnalog && brake === 1) ? PHYS.lightBrakeFactor * 0.55 : 0;
    const effort = Math.max(car.brakePress, minLight) * (1 - 0.09 * car.brakeLock);
    const strength = baseBrake * effort * (1 - grass) + (aero + grip * effort) * grass;
    car.grassUse = effort;
    if (car.speed > 0) {
      car.speed = Math.max(0, car.speed - strength * dt);
      car.braking = brake > 0 || hasBrakeAnalog || car.brakePress > 0.12;
    } else if (brake === 2 && allowReverse) {
      // 重刹停稳后短暂停留，避免压线刹停时误倒车。
      car.reverseHold = (car.reverseHold || 0) + dt;
      if ((!input.manual && typeof input.steer === "number") || prev < 0 || car.reverseHold >= 0.32) {
        car.speed = Math.max(-PHYS.maxReverse, car.speed - (PHYS.reverseAccel * (1 - grass) + grip * grass) * dt);
      }
    } else {
      // 轻刹，或重刹+轻刹同时按下：速度归零后保持静止（倒车中也会被刹停）
      car.speed = Math.min(0, car.speed + strength * dt);
      if (car.speed === 0) car.braking = car.braking || brake > 0;
    }
  } else if (up || car.throttlePress > 0.04) {
    const v = Math.max(0, car.speed);
    let a = driveAccel(perf, v, dragReduction, car.throttlePress);
    if (surf === 1) a *= PHYS.accelKerbFactor;
    if (grass) {
      const demand = Math.max(0, a + aero);
      const delivered = grassDrive(car, wheels, dt, demand, grip);
      // 仅纵向测试可只传覆盖率。有轮位时已按各驱动轮分配过扭矩。
      a += (delivered - demand) * (wheels ? 1 : grass);
    } else if (v > 0) {
      // 匀速时发动机仍在克服风阻。先还原轮上请求，方程式后驱，其余底盘沿用四驱分配。
      drive = Math.max(0, a + aeroDecel(perf, v, dragReduction));
      const driveGrip = (perf.latGrip ?? PHYS.latGrip) * (perf.chassis ? 1 : 0.62);
      car.driveUse = drive / Math.max(driveGrip, perf.launchAccel ?? 0, drive, 1);
    }
    car.speed += a * dt;
  } else {
    // 松油门滑行：引擎制动 + 速度阻尼（草地额外阻力）
    const residual = car.wheelSlip ? grassDrive(car, wheels, dt, 0, grip) : 0;
    const dec = Math.max(aero * grass, coastDecel(perf, Math.abs(car.speed), dragReduction));
    const dv = Math.max(0, dec - Math.sign(car.speed) * residual) * dt;
    if (Math.abs(car.speed) <= dv) car.speed = 0;
    else car.speed -= Math.sign(car.speed) * dv;
  }

  if (grass) car.speed -= Math.sign(car.speed) * Math.min(Math.abs(car.speed), rolling * dt);
  if (car.speed <= 0) car.brakeLock = 0;

  // 坡度重力（P2）：roadPitch = 沿车头方向的等效坡度（+ = 上坡），上坡减速/下坡加速。
  // 解析式赛道 ≤4% → ±0.4 m/s²；斯帕真实 DEM 最大 ~15% → ±1.5 m/s²，
  // 下坡制动距离明显变长（AI 的刹车规划已按 grade 同步修正）。
  if (!(brake && car.speed === 0)) car.speed -= 9.81 * (car.roadPitch || 0) * dt;

  if (surf === RUNOFF) car.speed *= Math.exp(-0.055 * dt);
  // 供本步的制动摩擦圆计算使用，结算横向负荷后再更新遥测。
  car.accel = dt > 0 ? (car.speed - prev) / dt : 0;
  return drive;
}

function finishLongitudinal(car, dt, prev, surf, grass, lateral, peakSlip) {
  const speed = Math.abs(car.speed);
  const slip = Math.min(0.40, Math.abs(car.slipAngle || 0));
  if (speed > 4 && slip > 0) {
    // 车身侧偏包含正常转弯姿态，接近轮胎侧偏峰值时才完整计入 |Fy| sin(|β|) 的搓胎阻力。
    const s = Math.sin(slip);
    const scrub = peakSlip > 0 ? Math.abs(lateral) * s * Math.min(1, slip / peakSlip) : 0;
    // 失稳滑行时原有的耗能仍有效，二者取大值，避免给同一次滑移重复扣速。
    const slide = s * s * speed * 0.72;
    const loss = Math.max(slide, scrub) * (1 - grass) + Math.min(slide, grassGrip(car) * s) * grass;
    car.speed -= Math.sign(car.speed) * Math.min(speed, loss * dt);
  }
  // 先结算轮胎力，再应用电子限速和维修区限速，避免同一份多余动力被扣两次。
  car.speed = limitSpeed(car.speed, car.perf || {}, surf, dt);
  if (car.pit) limitPitSpeed(car, dt, prev);
  car.accel = dt > 0 ? (car.speed - prev) / dt : 0;
}

// ================= 完赛巡航 =================
// 冲线后不再急刹停车：只松油门靠引擎制动平滑降速，落到随机巡航速度（60~100km/h）后匀速巡航。
// - AI 车：沿用 AI 的转向与弯前点刹（保证过弯不冲出赛道），仅把油门/目标速度压到巡航值
// - 玩家车：无 AI 输入时沿赛道中心线纯追踪自行巡航
export const FINISH_CRUISE_KMH_MIN = 60;
export const FINISH_CRUISE_KMH_MAX = 100;

// 每辆车在本场比赛中抽取一次巡航速度（60~100km/h 随机），完赛期间保持不变
function getCruiseSpeed(car) {
  if (car._cruiseV == null) {
    const kmh = FINISH_CRUISE_KMH_MIN
      + Math.random() * (FINISH_CRUISE_KMH_MAX - FINISH_CRUISE_KMH_MIN);
    car._cruiseV = kmh / 3.6;
  }
  return car._cruiseV;
}

export function finishedCarInput(car, aiCtrl) {
  const i = car.nearIdx ?? 0;
  const v = Math.abs(car.speed);
  const cruiseV = getCruiseSpeed(car);

  if (aiCtrl && typeof aiCtrl.steer === "number") {
    // ---- AI 车：转向与弯道刹车交给 AI，纵向只做"慢慢降到巡航速度"的收敛 ----
    const brake = aiCtrl.brake || 0;
    const up = brake === 0 && v < cruiseV;   // 高于巡航速度只滑行，靠引擎制动降速
    return { up, brake, steer: aiCtrl.steer };
  }

  // ---- 玩家车：沿中心线纯追踪（前瞻随车速加长，弯道自动提前切向） ----
  const ds = isLinear
    ? cumDist[N - 1] / Math.max(1, N - 1)
    : LAP_LENGTH / Math.max(1, N);
  const look = Math.max(8, v * 0.85);
  const step = Math.max(1, Math.round(look / Math.max(0.1, ds)));
  const j = isLinear ? Math.min(i + step, N - 1) : (i + step) % N;
  let hErr = Math.atan2(pts[j].y - car.y, pts[j].x - car.x) - car.angle;
  while (hErr > Math.PI) hErr -= Math.PI * 2;
  while (hErr < -Math.PI) hErr += Math.PI * 2;
  const omega = yawLimit(car, v, car.perf?.latGrip ?? PHYS.latGrip, car.perf?.maxOmega ?? PHYS.maxOmega);
  const distance = Math.max(1, Math.hypot(pts[j].y - car.y, pts[j].x - car.x));
  const steer = clamp(2 * v * Math.sin(hErr) / (distance * Math.max(0.01, omega)), -1, 1);

  // 慢速巡航也要按本车的弯道限速提前收油。
  const cap = isLinear ? Infinity : (car.vTarget?.[i] ?? Infinity);
  const target = Math.min(cruiseV, cap);
  const brake = v > cap + 0.8 ? 2 : v > target + 2 ? 1 : 0;
  return { up: v < target && brake === 0, brake, steer };
}

export function stepCar(car, dt, input, fx) {
  // 手动驾驶和碰撞失稳最多每 1/120 秒积分一次，AI 的控制周期保持不变。
  const manual = input.manual || typeof input.steer !== "number";
  const steps = manual || car.crash || car.axleSlipRef != null ? Math.min(12, Math.max(1, Math.ceil(dt * 120 - 1e-7))) : 1;
  for (let n = 0; n < steps; n++) stepVehicle(car, dt / steps, input, fx);
}

function stepVehicle(car, dt, input, fx) {
  // 记录本步原始控制量：对手算法可据此判断前车是否在刹车 / 给油（模拟真实赛道信息），
  // 渲染层也用它点亮刹车灯；在线对战由服务器快照中继。
  car.inUp = !!input.up;
  car.inBrake = input.brake | 0;
  car.inSteer = typeof input.steer === "number"
    ? clamp(input.steer, -1, 1)
    : (input.right ? 1 : 0) - (input.left ? 1 : 0);

  const near = nearestIndex(car.x, car.y, car.nearIdx);
  car.surf = surfaceAt(near, car.x, car.y);
  if (car.crash) stepCrash(car, dt);
  else stepDriving(car, dt, input, near);

  const { vx, vy } = planarVelocity(car);
  const oldX = car.x, oldY = car.y;
  car.x = clamp(car.x + vx * dt, 10, WORLD.w - 10);
  car.y = clamp(car.y + vy * dt, 10, WORLD.h - 10);
  resolveWallContact(car, oldX, oldY, near, fx);
  resolvePitContact(car, oldX, oldY, fx);
  const nearNow = updateProgress(car, near);
  if (canRollOnWheels(car)) updateTyreEffects(car, dt, fx, nearNow);
}

function stepDriving(car, dt, input, near) {
  const surf = car.surf;
  const wheels = car.prevWheels ?? wheelContacts(car);
  const grass = car.prevWheels && car.grassFraction != null ? car.grassFraction : grassContacts(car, wheels, near);
  const prevSpeed = car.speed;
  const drive = stepPowertrain(car, dt, input, surf, grass, wheels);
  const oldAngle = car.angle;
  const oldYaw = car.yawRate;

  const perf = car.perf || {};
  const latGrip = perf.latGrip ?? PHYS.latGrip;
  const maxOmega = perf.maxOmega ?? PHYS.maxOmega;
  const chassis = chassisFor(car);
  const isRoadEV = chassis === ROAD_EV || chassis === SPORT_EV;
  const isOffroad = chassis === TRUCK;
  const spd = Math.abs(car.speed);
  const effSteer = steeringCommand(car, dt, typeof input.steer === "number");

  // 摩擦圆（椭圆）+ 循迹刹车重心前移：
  // · 轻/中度带刹入弯（usedLong ∈ 0.15~0.55）重心前移压紧前胎，给前轴约 +4% 切弯咬地感
  // · 重刹满载（usedLong → 1）挤占前胎抓地圆，产生真实推头（需稍微松刹才能切进弯心）
  const usedLong = longitudinalUse(car);
  const trailBite = car.braking && usedLong < 0.62
    ? 1 + 0.04 * Math.sin(clamp((usedLong - 0.10) / 0.52, 0, 1) * Math.PI)
    : 1;
  const latFriction = latGrip * trailBite
    * Math.sqrt(Math.max(PHYS.frictionLatFloor, 1 - usedLong * usedLong));

  // 弯道横坡（banking）：路面沿车侧倾斜时，重力有一个沿路面向下的分量。
  const bankSlope = surf === 2 ? 0 : clamp(car.roadRoll || 0, -0.28, 0.28);
  const bankCos = 1 / Math.sqrt(1 + bankSlope * bankSlope);
  const steerSide = (effSteer >= 0 ? 1 : -1) * (car.speed < 0 ? -1 : 1);
  const latAvail = Math.max(
    latGrip * 0.5,
    latFriction * bankCos - steerSide * 9.81 * bankSlope
  );

  const traction = surf === RUNOFF ? 0.88 : surf === 1 ? 0.96 : 1;
  // 草地上车头仍能偏转，但速度方向受剩余附着力约束。两侧地面不同会产生制动跑偏。
  const looseGrip = grassGrip(car) * Math.sqrt(Math.max(0.09, 1 - car.grassUse ** 2));
  const turnGrip = latAvail * (1 - grass) + Math.min(latAvail, looseGrip + 0.125 * spd) * grass;
  integrateSteering(car, dt, effSteer, turnGrip, maxOmega, traction * (1 - 0.4 * car.brakeLock));
  if (grass > 0 && grass < 1) {
    const split = (Number(wheels.fl.grass) + Number(wheels.rl.grass)
      - Number(wheels.fr.grass) - Number(wheels.rr.grass)) / 2;
    car.contactYaw += car.grassYaw * dt + split * (0.58 - 3.8 * car.brakePress)
      * clamp(car.speed / 12, -1, 1) * dt;
  }
  if (car.axleSlipRef != null && car.speed <= AXLE_MIN_SPEED) {
    resetAxleGrip(car);
    car.recoveringGrip = true;
  }
  if (car.contactYaw && car.axleSlipRef == null) {
    const drag = surf === 2 ? 4.5 : 7;
    const decay = Math.exp(-dt * drag);
    car.angle += car.contactYaw * (1 - decay) / drag;
    car.contactYaw = Math.abs(car.contactYaw) < 0.001 ? 0 : car.contactYaw * decay;
  }

  // 物理车身侧偏角 β（Body Slip Angle）：
  // 真实轮胎峰值抓地侧偏角：F1 光头胎 ~3.5°、高性能街车/超跑电车 ~5.5°、越野胎 ~6.5°；
  // 逼近极限、重油出弯或踏上草地时车尾自然外摆，速度矢量方向 = angle - slipAngle
  const latDemand = clamp((spd * Math.abs(car.yawRate)) / Math.max(1, latAvail), 0, 1.2);
  const baseSlipMax = isOffroad ? 0.11 : (isRoadEV ? 0.095 : 0.062);
  let targetSlip = 0;
  if (car.speed > 4 && latDemand > 0.32) {
    const overLim = clamp((latDemand - 0.32) / 0.68, 0, 1.15);
    const powerOversteer = (car.throttlePress > 0.65 && latDemand > 0.60)
      ? 1 + (isOffroad ? 0.28 : (isRoadEV ? 0.24 : 0.12)) * (car.throttlePress - 0.65)
      : 1;
    const surfSlipMult = surf === 2 ? 1.55 : (surf === 1 ? 1.10 : 1.0);
    // 轮胎侧偏角在接近极限时呈非线性增长（模拟魔术公式胎壁变形）
    targetSlip = Math.sign(car.yawRate) * Math.min(
      baseSlipMax * (surf === 2 ? 1.40 : 1.0),
      baseSlipMax * Math.pow(overLim, 1.65) * powerOversteer * surfSlipMult
    );
  }
  const prevSlip = car.axleSlipRef ?? car.slipAngle ?? 0;
  // 后轮空转时前轮仍能带动车头转向，车尾会向弯外滑。直行或静止时不人为加横摆。
  const rearSpin = car.wheelSlip ? (car.wheelSlip.rl + car.wheelSlip.rr) / 2 : 0;
  if (rearSpin && car.speed > 0) {
    const oversteer = isOffroad || isRoadEV ? 0.05 : 0.21;
    targetSlip += effSteer * oversteer * rearSpin / (rearSpin + Math.max(2, spd)) * Math.min(1, spd / 3);
  }
  const counterCatch = Math.sign(car.steerCmd) !== Math.sign(prevSlip) && Math.abs(car.steerCmd) > 0.15;
  const slipRate = Math.abs(targetSlip) > Math.abs(prevSlip)
    ? (isRoadEV || isOffroad ? 9.0 : 11.0)
    : (counterCatch ? 13.5 : 8.5);
  const desired = prevSlip + (targetSlip - prevSlip) * Math.min(1, dt * slipRate);
  let lateral;
  if (car.axleSlipRef != null) {
    lateral = stepAxleGrip(car, dt, {
      chassis, wheels, oldYaw, desired, peak: baseSlipMax, latAvail, usedLong, traction, looseGrip,
    });
  } else {
    const freeSlip = prevSlip + car.angle - oldAngle;
    const catchRate = (looseGrip * grass + latAvail * (1 - grass)) / Math.max(1, spd);
    // 回到铺装路面也要逐步抓回，不能在白线处瞬间改变运动方向。
    car.slipAngle = grass || car.recoveringGrip
      ? freeSlip + clamp(desired - freeSlip, -catchRate * dt, catchRate * dt)
      : desired;
    car.recoveringGrip = Math.abs(car.slipAngle - desired) > 1e-5;
    if ((spd < 2.5 && !rearSpin) || car.speed < 0) car.slipAngle *= Math.max(0, 1 - dt * 14);
    lateral = spd * (grass && dt > 0 ? (freeSlip - car.slipAngle) / dt : car.yawRate);
  }

  // 同一摩擦椭圆的另一方向。latAvail 已含纵向预留，先换回纯横向抓地的占用比例。
  // 只扣传不到地面的驱动力，风阻、坡度和尾流已在纵向积分中计算过。
  if (drive > 0) {
    const turn = clamp(Math.abs(lateral) / (latAvail * traction), 0, 1);
    const remaining = Math.sqrt(1 - turn * turn * (1 - usedLong * usedLong));
    if (remaining < car.driveUse) car.speed -= drive * (1 - remaining / car.driveUse) * dt;
  }
  finishLongitudinal(car, dt, prevSpeed, surf, grass, lateral, baseSlipMax);
  // 侧偏超过约 32° 时小角度轮胎模型不再适用，改由世界坐标下的惯性滑行接管。
  if (car.axleSlipRef != null && Math.abs(car.slipAngle) > 0.55) {
    beginSpin(car);
    return;
  }

  // 实时 G 值遥测计算 (1G = 9.81 m/s²)
  const curGLon = car.accel / 9.81;
  const curGLat = Math.abs(lateral) / 9.81;
  const curGTotal = Math.hypot(curGLon, curGLat);
  car.gLon = (car.gLon || 0) + (curGLon - (car.gLon || 0)) * Math.min(1, dt * 16);
  car.gLat = (car.gLat || 0) + (curGLat - (car.gLat || 0)) * Math.min(1, dt * 16);
  car.gTotal = (car.gTotal || 0) + (curGTotal - (car.gTotal || 0)) * Math.min(1, dt * 16);

  // 草坡侧滑：横向坡度（roadRoll）超过草地静摩擦时，车辆沿下坡方向滑移；
  // 沥青/路肩抓地远大于坡度分量，不做侧滑。滑移只是位置偏移，不改变车头朝向。
  if (surf === 2) {
    const slope = car.roadRoll || 0;
    const drive = -9.81 * slope;                        // 沿车身左侧的重力分量
    const hold = PHYS.grassSideFriction * 9.81;         // 草地静摩擦能顶住的最大坡度分量
    if (Math.abs(drive) > hold) {
      car.slideV = (car.slideV || 0) + (drive - Math.sign(drive) * hold) * dt;
    } else {
      car.slideV = (car.slideV || 0) * Math.max(0, 1 - dt * 8);
    }
    car.slideV = clamp(car.slideV, -6, 6);
  } else {
    car.slideV = (car.slideV || 0) * Math.max(0, 1 - dt * 8);
  }
}

function updateProgress(car, near) {
  // 严格更新赛道连续物理米数里程（米，彻底消除发车与弯道处离散索引跳变颠倒）
  const nearNow = nearestIndex(car.x, car.y, near.i);
  car.nearIdx = nearNow.i;
  car.trackS = nearNow.s;
  updateRoadProfile(car);   // roadY / roadPitch / roadRoll（下一帧坡度重力与本帧渲染用）
  if (car.pit) car.surf = 0;

  if (isLinear) {
    // 线性赛道：里程就是沿直线的物理进度，无圈数/半程概念
    car.raceDist = Math.max(nearNow.s, car.raceDist || 0);
  } else {
    let effLap = car.lap || 1;
    let s = nearNow.s;
    const lapLen = LAP_LENGTH || 5000;
    if (!car.half && s > lapLen * 0.7) {
      // 发车格或刚过线又倒回线前的车库，均归于上一次过线之前的里程。
      s -= lapLen;
    } else if (car.half && s < lapLen * 0.3) {
      // 已经物理越过起终点线，但 updateCarLap 尚未执行圈数跃迁
      effLap += 1;
    }
    car.raceDist = (effLap - 1) * lapLen + s;
  }

  return nearNow;
}

// 低速时按行程续接泥沟，避免空转一秒就在原地叠上几百个面片。
function addGrassRut(fx, prev, wheel, angle, spin, intensity, width, heat) {
  const anchor = prev._rutStart || prev;
  if (Math.hypot(wheel.x - anchor.x, wheel.y - anchor.y) < 0.12) {
    if (spin > 2 && anchor._style !== 3) {
      const start = { x: wheel.x - Math.cos(angle) * 0.3, y: wheel.y - Math.sin(angle) * 0.3 };
      fx.addSkid(start, wheel, heat, width, wheel.h, wheel.h, 0.3, { style: 3, heat });
    } else {
      wheel._rutStart = anchor;
    }
    return;
  }
  fx.addSkid(anchor, wheel, intensity, width, anchor.h, wheel.h, anchor._i, { style: 3, heat });
}

function updateTyreEffects(car, dt, fx, near) {
  const surf = car.surf, spd = Math.abs(car.speed);
  const perf = car.perf || {}, latGrip = perf.latGrip ?? PHYS.latGrip;
  const chassis = chassisFor(car), isOffroad = chassis === TRUCK;
  const isRoadEV = chassis === ROAD_EV || chassis === SPORT_EV;
  const turnSign = car.yawRate + car.contactYaw >= 0 ? 1 : -1;
  /* 四轮独立物理滑移与热惯性留印系统（制动锁胎 / 极限侧滑搓胎 / 弹射烧胎 / 草地车辙）：
     1. 弯中横向载荷越高，制动留印阈值越低。方程式前轮锁胎时加深前胎的印迹。
     2. 极限侧滑搓胎：高侧向载荷或大侧偏角滑移时，重载的弯外侧车轮留下加宽橡胶搓胎印。
     3. 起步/低速出弯烧胎：大马力满油弹射时后轮短暂滑转留下双道加速胶印。
     4. 草地/土路车辙（surf === 2）：冲出赛道在草坪滑移或制动时，压出深棕泥土车辙。 */
  const wTarget = { fl: 0, fr: 0, rl: 0, rr: 0 };
  let skidChatter = 0; // 0 = 连续锁死, 1 = ABS/胎壁颤振脉动
  let skidHeat = 0;    // 0 = 轻搓冷胶, 1 = 炽热融胶深印
  const absSlipNow = Math.abs(car.slipAngle || 0);

  if (car.prevWheels && spd > 2.2) {
    const latLimitG = Math.max(0.5, latGrip / 9.81);
    const latRatio = clamp((car.gLat || 0) / latLimitG, 0, 1.18);
    const steerMag = clamp(Math.abs(car.steer || 0) / 0.30, 0, 1);
    const flIsInside = turnSign >= 0;

    if (car.crash) {
      const { vx, vy, spin } = car.crash;
      const slide = Math.abs(vy * Math.cos(car.angle) - vx * Math.sin(car.angle));
      wTarget.fl = wTarget.fr = wTarget.rl = wTarget.rr = clamp(slide / 12 + Math.abs(spin) / 7, 0, 1);
    } else if (surf !== 2) {
      // 1) 制动锁胎（直道重刹 & 弯中循迹刹车）
      if (car.braking && spd > 3.2) {
        const brakeCap = brakeDecel(perf, spd, car.slipstream);
        const lockDecel = brakeCap * (0.46 - 0.20 * clamp(latRatio, 0, 1));
        if (car.accel < -lockDecel) {
          const over = clamp((-car.accel - lockDecel) / Math.max(1, brakeCap - lockDecel), 0, 1);
          const baseI = (0.28 + 0.72 * over) * (0.78 + 0.22 * Math.min(1, spd / 40));
          const frontI = baseI * (perf.chassis ? 1 : 0.3 + 0.7 * car.brakeLock);
          const rearI = baseI * (perf.chassis ? 1 : 0.3);
          const inFront = frontI * (1.0 + 0.18 * steerMag);
          const outFront = frontI * clamp((over - 0.14 * steerMag) / Math.max(0.2, 1 - 0.14 * steerMag), 0, 1);
          const inRear = rearI * 0.85 * clamp((over - 0.08 * steerMag) / 0.92, 0, 1);
          const outRear = rearI * 0.78 * clamp((over - 0.18 * steerMag) / 0.82, 0, 1);
          wTarget.fl = clamp(flIsInside ? inFront : outFront, 0, 1);
          wTarget.fr = clamp(flIsInside ? outFront : inFront, 0, 1);
          wTarget.rl = clamp(flIsInside ? inRear : outRear, 0, 1);
          wTarget.rr = clamp(flIsInside ? outRear : inRear, 0, 1);
          // 街车/电车/越野带 ABS 点刹脉动质感；F1 无 ABS，重刹到底为炽热实心融胶
          skidChatter = (isRoadEV || isOffroad) ? (0.45 + 0.45 * (1 - over * 0.4)) : (0.18 + 0.25 * (1 - over));
          skidHeat = clamp(0.35 + 0.65 * over, 0, 1);
        }
      }

      // 2) 弯道极限侧滑搓胎（高侧向 G 或明显侧偏角时，重载的弯外侧车轮留下搓胎胶痕）
      if (spd > 8 && (latRatio > 0.84 || absSlipNow > 0.048)) {
        const slipFactor = clamp((absSlipNow - 0.042) / 0.11, 0, 1);
        const latFactor = clamp((latRatio - 0.84) / 0.22, 0, 1);
        const scrubI = clamp(Math.max(slipFactor * 0.58, latFactor * 0.48) * (surf === 1 ? 1.15 : 1), 0, 0.66);
        if (scrubI > 0.08) {
          const outF = scrubI * 0.86, inF = scrubI * 0.34;
          const outR = scrubI * 1.00, inR = scrubI * 0.42;
          wTarget.fl = Math.max(wTarget.fl, flIsInside ? inF : outF);
          wTarget.fr = Math.max(wTarget.fr, flIsInside ? outF : inF);
          wTarget.rl = Math.max(wTarget.rl, flIsInside ? inR : outR);
          wTarget.rr = Math.max(wTarget.rr, flIsInside ? outR : inR);
          skidChatter = Math.max(skidChatter, 0.35);
          skidHeat = Math.max(skidHeat, scrubI * 0.75);
        }
      }

      // 失稳时独立加深突破抓地极限的那一轴的印迹。
      if (car.frontSlide || car.rearSlide) {
        wTarget.fl = Math.max(wTarget.fl, car.frontSlide);
        wTarget.fr = Math.max(wTarget.fr, car.frontSlide);
        wTarget.rl = Math.max(wTarget.rl, car.rearSlide);
        wTarget.rr = Math.max(wTarget.rr, car.rearSlide);
        skidHeat = Math.max(skidHeat, car.frontSlide, car.rearSlide);
      }

      // 3) 弹射起步 / 弯心大油门后轮烧胎（仅低中速大加速度触发，留双道柔和加速胶印）
      if (!car.braking && car.throttlePress > 0.82 && car.accel > 8.2 && spd > 1.2 && spd < 22) {
        const launchOver = clamp((car.accel - 8.2) / 6.5, 0, 1) * (1 - spd / 24);
        const spinI = clamp(launchOver * (isRoadEV ? 0.58 : 0.46), 0, 0.58);
        if (spinI > 0.09) {
          const outBias = 1 + 0.15 * steerMag;
          const inBias = 1 - 0.12 * steerMag;
          wTarget.rl = Math.max(wTarget.rl, spinI * (flIsInside ? inBias : outBias));
          wTarget.rr = Math.max(wTarget.rr, spinI * (flIsInside ? outBias : inBias));
          skidHeat = Math.max(skidHeat, 0.45);
        }
      }
    }
  }

  if (!car.wSkid) {
    car.wSkid = { fl: 0, fr: 0, rl: 0, rr: 0 };
    car.wHold = { fl: 0, fr: 0, rl: 0, rr: 0 };
    car.wPeak = { fl: 0, fr: 0, rl: 0, rr: 0 };
  }
  const wSkid = car.wSkid, wHold = car.wHold, wPeak = car.wPeak;
  const curWheels = wheelContacts(car, chassis);
  const grass = car.grassFraction = grassContacts(car, curWheels, near);
  const slip = Math.abs(Math.sin(absSlipNow) * spd) + Math.abs(car.slideV || 0);
  let maxWheelSkid = 0;

  // 轮胎印风格：0=F1光头胎 1=性能街车沟槽胎 2=越野块状胎 3=草地泥土车辙
  const skidStyle = isOffroad ? 2 : (isRoadEV ? 1 : 0);
  // 侧滑时轮胎相对速度矢量有夹角，接地印迹在垂直运动方向上自然略微加宽
  const slipWidthBoost = 1 + 0.42 * Math.min(1, absSlipNow / 0.16);
  const skidMeta = { style: skidStyle, chatter: skidChatter, heat: skidHeat };

  for (const k of ["fl", "fr", "rl", "rr"]) {
    const dirt = curWheels[k].grass;
    if (!!car.prevWheels?.[k].grass !== !!dirt) wHold[k] = wSkid[k] = wPeak[k] = 0;
    const spin = dirt ? car.wheelSlip?.[k] || 0 : 0;
    const tear = clamp(0.22 + spd / 210 + slip / 15 + car.brakePress * 0.44 + spin / 20, 0, 1);
    const rawT = dirt && (spd > 0.3 || spin > 1) ? Math.max(tear, wTarget[k]) : wTarget[k];
    if (rawT > 0) {
      wHold[k] = 0.085; // 85ms 热迟滞窗口：桥接 1~4 帧的阈值微抖，防止印迹碎裂成麻点
      wPeak[k] = rawT;
    } else if (wHold[k] > 0) {
      wHold[k] = Math.max(0, wHold[k] - dt);
    }
    const effTarget = rawT > 0
      ? rawT
      : (wHold[k] > 0 ? wPeak[k] * (wHold[k] / 0.085) * 0.72 : 0);

    const prevI = wSkid[k] || 0;
    // 起印升温快（~42ms），松刹回滚平滑（~95ms），天然形成两端尖、中间深的梭形点刹印
    let nextI = effTarget > prevI
      ? prevI + (effTarget - prevI) * Math.min(1, dt / 0.042)
      : prevI + (effTarget - prevI) * Math.min(1, dt / 0.095);
    if (nextI < 0.025 && effTarget === 0) nextI = 0;
    wSkid[k] = nextI;
    if (nextI > maxWheelSkid) maxWheelSkid = nextI;

    // 只要上一帧或本帧有滑移（prevI > 0 或 nextI > 0），就补全过渡段（确保收印末端平滑归零）
    if ((nextI > 0 || prevI > 0) && car.prevWheels && (dirt || spd > 1)) {
      const baseW = (k === "fl" || k === "fr") ? chassis.frontW : chassis.rearW;
      const w = baseW * (dirt ? 1 + 0.72 * rawT : slipWidthBoost);
      const pw = car.prevWheels[k];
      const cw = curWheels[k];
      if (pw.grass && dirt) addGrassRut(fx, pw, cw, car.angle, spin, nextI, w, rawT);
      else if (!pw.grass && !dirt) fx.addSkid(pw, cw, nextI, w, pw.h, cw.h, prevI,
        kartSkidMeta(chassis, k, skidMeta));
    }
    if (spin > 2 && spd < 8 && Math.random() < dt * Math.min(8, spin * 0.4)) {
      const p = curWheels[k], a = car.angle + (Math.random() - 0.5) * 0.75;
      const kick = Math.min(9, spin * 0.35);
      fx.addDust(p.x, p.y, -Math.cos(a) * kick, -Math.sin(a) * kick, p.h);
    }
  }
  car.skidI = maxWheelSkid;
  car.lockShake = (car.braking && maxWheelSkid > 0.35)
    ? clamp((maxWheelSkid - 0.35) * 1.4, 0, 1)
    : (car.lockShake || 0) * Math.max(0, 1 - dt * 14);
  car.prevWheels = curWheels;
  car.wheelPos = curWheels;

  /* 草地尘土与抖动（横向侧滑时即使车速不高也会扬尘） */
  if (grass && (spd > 8 || Math.abs(car.slideV || 0) > 1.5)) {
    car.shake = grass * Math.min(4, spd * 0.045);
    if (Math.random() >= dt * 52 * grass) return;
    const contacts = Object.values(curWheels).filter(p => p.grass);
    const p = contacts[Math.floor(Math.random() * contacts.length)];
    const a = Math.random() * Math.PI * 2;
    fx.addDust(
      p.x, p.y,
      -Math.cos(car.angle) * 9 + Math.cos(a) * 7,
      -Math.sin(car.angle) * 9 + Math.sin(a) * 7,
      car.roadY || 0
    );
  } else {
    car.shake *= Math.pow(0.02, dt);
  }
}

// 赛车物理包围盒几何尺寸：长 5.6m、宽 2.0m（车头距中心 +2.8m，车尾 -2.8m）
export { CAR_LENGTH, CAR_WIDTH };

/**
 * 计算两车之间的真实间距与车头车尾净空隙
 * @param {object} carA 观察车（后车视角）
 * @param {object} carB 目标车（前车视角）
 */
export function getCarDistance(carA, carB) {
  const dx = carB.x - carA.x;
  const dy = carB.y - carA.y;

  // 统一到"两车平均航向"坐标系：交换 A/B 时 sLon / dLat 严格取反，
  // 追尾 / 侧碰的判定不再取决于数组顺序。
  // （旧版把两车都投影到 carA 的航向，斜向接触时可能把后车判成前车，
  //   导致被追尾的一方反而承担 45% 的动量损失）
  let fx = Math.cos(carA.angle) + Math.cos(carB.angle);
  let fy = Math.sin(carA.angle) + Math.sin(carB.angle);
  const fl = Math.hypot(fx, fy);
  if (fl < 0.35) {
    // 近乎对头 / 对尾泊车：平均航向退化，退回 carA 航向（此时前后关系本就模糊）
    fx = Math.cos(carA.angle);
    fy = Math.sin(carA.angle);
  } else {
    fx /= fl;
    fy /= fl;
  }

  const sLon = dx * fx + dy * fy;   // 纵向距离：>0 表示 carB 在 carA 前方
  const dLat = -dx * fy + dy * fx;  // 侧向距离：垂直偏移

  // 车头到车尾真实净空隙（扣除各自 2.8m 车身半长，共 5.6m）
  const gapFrontRear = Math.abs(sLon) - CAR_LENGTH;
  // 车侧真实净侧隙（扣除各自 1.0m 车身半宽，共 2.0m）
  const gapLateral = Math.abs(dLat) - CAR_WIDTH;

  return { sLon, dLat, gapFrontRear, gapLateral, distCenter: Math.hypot(dx, dy) };
}

// 服务端和单机共用。可选的效果接收器只在有画面的客户端传入。
export function resolveCarCollisions(cars, fx) {
  if (!cars || cars.length <= 1) return;
  for (let i = 0; i < cars.length; i++) {
    const a = cars[i];
    if (a.finished || a.retired || a.ghostHidden) continue;
    for (let j = i + 1; j < cars.length; j++) {
      const b = cars[j];
      if (b.finished || b.retired || b.ghostHidden) continue;
      const hit = carContact(a, b);
      if (!hit) continue;
      fx?.addContact?.(a, b, hit);
      applyCarContact(a, b, hit);
      const push = Math.min(0.55, hit.depth * 0.5 + 0.001);
      separateCar(a, -hit.nx * push, -hit.ny * push, fx);
      separateCar(b, hit.nx * push, hit.ny * push, fx);
    }
  }
}

// 位置修正也要受墙约束，特别是两车并排挤到赛道边时。
export function separateCar(car, dx, dy, fx) {
  const x = car.x, y = car.y;
  car.x += dx;
  car.y += dy;
  resolveWallContact(car, x, y, nearestIndex(x, y, car.nearIdx), fx);
  resolvePitContact(car, x, y, fx);
}
