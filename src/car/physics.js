// 赛车物理：加减速、转向（抓地极限模型）、路面判定、轮胎印与粒子
import { PHYS } from "../config.js";
import { WORLD, pts, N, nor, tan, hw, cumDist, LAP_LENGTH, isLinear, kerbFlag, roadAt, terrainAt } from "../track/geometry.js";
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
    yawRate: 0,         // 实际横摆角速度（rad/s，带转动惯量）
    slipAngle: 0,       // 车身侧偏角 β（rad，速度方向 = angle - slipAngle）
    brakePress: 0,      // 液压制动压力（0~1，渐进建压与释放）
    throttlePress: 0,   // 油门开度（0~1，平滑响应）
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
    slideV: 0           // 草坡侧滑速度（m/s，+ = 车身左侧；仅离路陡坡生效）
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

// 满油门加速度（m/s²，随速度查表衰减，路肩/草地按系数折减）
// highBoost：超过基准曲线末段（100 m/s）后的高速推力系数，
// 模拟大功率电车功率限制特性 a = P/(m·v)（普通 F1 取 1 保持原曲线）
function accelAt(v, surf, mult = 1.0, highBoost = 1.0) {
  const c = PHYS.accelCurve;
  let a = c[c.length - 1][1];
  for (let i = 1; i < c.length; i++) {
    if (v <= c[i][0]) {
      const v0 = c[i - 1][0], a0 = c[i - 1][1];
      a = a0 + (c[i][1] - a0) * (v - v0) / (c[i][0] - v0);
      break;
    }
  }
  if (v > c[c.length - 1][0]) a *= highBoost;
  if (surf === 1) a *= PHYS.accelKerbFactor;
  else if (surf === 2) a *= PHYS.accelGrassFactor;
  return a * mult;
}

// 纵向物理（油门/刹车/滑行），支持每辆赛车专属性能配置
// 电动车功率限制加速模型：a = min(起步抓地极限, P/(m·v) − 风阻)
// 风阻系数由标称极速反推（极速处 a = 0），功率差距在高速段自然指数级拉开（3000Ps vs 1500Ps）
function evAccelAt(perf, v, surf) {
  const P = perf.powerKW * 1000;
  const m = perf.massKg ?? 2200;
  // 风阻标定用自然极速（无电子限速时空气阻力与功率平衡的速度）；电子限速只作硬封顶
  const vmax = perf.naturalVmax ?? (perf.maxSpeed ? perf.maxSpeed[0] : PHYS.maxSpeed[0]);
  const k = P / (m * vmax * vmax * vmax);            // 风阻/质量系数（a=0 at 自然极速）
  let a = P / (m * Math.max(v, 2)) - k * v * v;      // v≥2 防低速发散（起步由抓地极限接管）
  a = Math.min(a, perf.launchAccel ?? 14.0);         // 四四驱弹射的起步抓地极限
  if (surf === 1) a *= PHYS.accelKerbFactor;
  else if (surf === 2) a *= PHYS.accelGrassFactor;
  return Math.max(a, 0);
}

// 直线赛理论最快用时（毫秒）：静止起步、全油门、无转向，按该车纵向物理积分。
// 各车型极速差距很大（F1 ≈360km/h，U9 ≈496km/h），固定时间阈值会把高极速
// 电车的合法成绩判成作弊；成绩校验以这里的物理下限为基准。
export function estimateStraightTimeMs(perf, distance) {
  perf = perf || {};
  const dt = 1 / 120;
  const maxSpeed = perf.maxSpeed ? perf.maxSpeed[0] : PHYS.maxSpeed[0];
  const accelMult = perf.accelMult ?? 1.0;
  const highBoost = perf.highSpeedAccel ?? 1.0;
  let v = 0, s = 0, t = 0;
  while (s < distance && t < 3600) {
    const a = perf.powerKW != null
      ? evAccelAt(perf, v, 0)
      : accelAt(v, 0, accelMult, highBoost);
    v += a * dt;
    if (v > maxSpeed) v = Math.max(maxSpeed, v - 120 * dt);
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
  if (car.trackS == null) { car.roadY = 0; car.roadPitch = 0; car.roadRoll = 0; return car; }
  const prof = roadAt(car.trackS);
  const i = prof.i;
  const dx = car.x - pts[i].x, dy = car.y - pts[i].y;
  const dLat = dx * nor[i].x + dy * nor[i].y;
  const edge = (hw[i] ?? 7) + 2;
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

export function stepLongitudinal(car, dt, input, surf) {
  const perf = car.perf || {};
  const maxSpeed = perf.maxSpeed ? perf.maxSpeed[surf] : PHYS.maxSpeed[surf];
  const accelMult = perf.accelMult ?? 1.0;
  const brakeMult = perf.brakeMult ?? 1.0;
  const up = input.up;
  const brake = input.brake;      // 0 无 / 1 轻刹 / 2 重刹（优先级高于油门）
  const isEV = perf.powerKW != null;

  // 渐进油门与液压制动建压：支持模拟量输入（手机线性踏板 0~1）与键盘 0/1 渐进平滑
  const hasBrakeAnalog = typeof input.brakeAnalog === "number" && input.brakeAnalog > 0;
  const targetBrake = hasBrakeAnalog
    ? clamp(input.brakeAnalog, 0, 1)
    : (brake === 2 ? 1.0 : (brake === 1 ? PHYS.lightBrakeFactor : 0));
  const bRate = targetBrake > (car.brakePress || 0) ? 20 : 28;
  car.brakePress = (car.brakePress || 0) + (targetBrake - (car.brakePress || 0)) * Math.min(1, dt * bRate);
  if (targetBrake === 0 && car.brakePress < 0.015) car.brakePress = 0;

  const hasThrottleAnalog = typeof input.throttle === "number";
  const targetThrottle = (brake === 0 && !hasBrakeAnalog && up)
    ? (hasThrottleAnalog ? clamp(input.throttle, 0, 1) : 1.0)
    : 0.0;
  const tRate = targetThrottle > (car.throttlePress || 0) ? (isEV ? 30 : 22) : 28;
  car.throttlePress = (car.throttlePress || 0) + (targetThrottle - (car.throttlePress || 0)) * Math.min(1, dt * tRate);
  if (targetThrottle === 0 && car.throttlePress < 0.015) car.throttlePress = 0;

  const prev = car.speed;
  car.braking = false;
  if (brake > 0 || hasBrakeAnalog || (car.brakePress > 0.04 && !up)) {
    const baseBrake = PHYS.brake * brakeMult;
    const minLight = (!hasBrakeAnalog && brake === 1) ? PHYS.lightBrakeFactor * 0.55 : 0;
    const strength = baseBrake * Math.max(car.brakePress, minLight);
    if (car.speed > 1) {
      car.speed -= strength * dt;
      car.braking = brake > 0 || hasBrakeAnalog || car.brakePress > 0.12;
    } else if (brake === 2) {
      // 重刹停稳后倒车；轻刹只保持停止
      car.speed -= PHYS.reverseAccel * dt;
      if (car.speed < -PHYS.maxReverse) car.speed = -PHYS.maxReverse;
    } else {
      car.speed = Math.max(0, car.speed - strength * dt);
    }
  } else if (up || car.throttlePress > 0.04) {
    // 电车（配置 powerKW）走功率限制模型；F1 走经验衰减曲线
    const a = isEV
      ? evAccelAt(perf, Math.max(0, car.speed), surf)
      : accelAt(Math.max(0, car.speed), surf, accelMult, perf.highSpeedAccel ?? 1.0);
    car.speed += a * car.throttlePress * dt;
    if (surf === 2) car.speed -= car.speed * PHYS.grassDrag * dt;
  } else {
    // 松油门滑行：引擎制动 + 速度阻尼（草地额外阻力）
    const dec = PHYS.coastDecel + Math.abs(car.speed) * PHYS.coastDrag
      + (surf === 2 ? PHYS.grassCoastExtra : 0);
    const dv = dec * dt;
    if (Math.abs(car.speed) <= dv) car.speed = 0;
    else car.speed -= Math.sign(car.speed) * dv;
  }

  // 极限侧滑诱导阻力（Tire Scrub Drag）：大侧偏角搓胎会损失部分前向动能，鼓励走顺滑赛车线
  const absSlip = Math.abs(car.slipAngle || 0);
  if (absSlip > 0.035 && Math.abs(car.speed) > 4) {
    const s = Math.sin(Math.min(0.40, absSlip));
    car.speed -= Math.sign(car.speed) * s * s * Math.abs(car.speed) * 0.72 * dt;
  }

  // 坡度重力（P2）：roadPitch = 沿车头方向的等效坡度（+ = 上坡），上坡减速/下坡加速。
  // 解析式赛道 ≤4% → ±0.4 m/s²；斯帕真实 DEM 最大 ~15% → ±1.5 m/s²，
  // 下坡制动距离明显变长（AI 的刹车规划已按 grade 同步修正）。
  car.speed -= 9.81 * (car.roadPitch || 0) * dt;

  if (car.speed > maxSpeed) car.speed = Math.max(maxSpeed, car.speed - 120 * dt);

  // 实际纵向加速度（m/s²，轮胎印判定用）
  car.accel = dt > 0 ? (car.speed - prev) / dt : 0;
}

// ================= 完赛巡航 =================
// 冲线后不再急刹停车：只松油门靠引擎制动平滑降速，落到随机巡航速度（60~100km/h）后匀速巡航。
// - AI 车：沿用 AI 的转向与弯前点刹（保证过弯不冲出赛道），仅把油门/目标速度压到巡航值
// - 玩家车：无 AI 输入时沿赛道中心线纯追踪自行巡航
export const FINISH_CRUISE_KMH_MIN = 60;
export const FINISH_CRUISE_KMH_MAX = 100;
const CRUISE_STEER_GAIN = 1.8;                     // 航向误差 → 方向盘 duty 增益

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
  const steer = clamp(hErr * CRUISE_STEER_GAIN, -1, 1);

  // 极高速时用轻刹（45% 制动力）先把尾速收下来，避免以 300km/h 滑行冲出弯道；
  // 接近巡航速度后改为纯滑行，平顺收油到巡航速度
  const brake = v > cruiseV * 1.8 ? 1 : 0;
  return { up: v < cruiseV && brake === 0, brake, steer };
}

export function stepCar(car, dt, input, fx) {
  // 记录本步原始控制量：对手算法可据此判断前车是否在刹车 / 给油（模拟真实赛道信息），
  // 渲染层也用它点亮刹车灯；在线对战由服务器快照中继。
  car.inUp = !!input.up;
  car.inBrake = input.brake | 0;
  car.inSteer = typeof input.steer === "number"
    ? clamp(input.steer, -1, 1)
    : (input.right ? 1 : 0) - (input.left ? 1 : 0);

  const near = nearestIndex(car.x, car.y, car.nearIdx);
  const d = near.d;
  const hwHere = hw[near.i];
  // 0 沥青 1 路肩 2 草地：判定与画面严格对应
  // · 白线以内：沥青
  // · 只有画了红白路缘石的路段（kerbFlag，直线冲刺赛道全程）才有路肩带，宽 1.5m
  // · 其余位置出白线 0.4m 容差后立刻是草地（不再有"说不出是什么"的过渡带）
  const kerbHere = isLinear || kerbFlag[near.i] === 1;
  let surf;
  if (d < hwHere) surf = 0;
  else if (kerbHere) surf = d < hwHere + 1.5 ? 1 : 2;
  else surf = d < hwHere + 0.4 ? 0 : 2;
  car.surf = surf;   // 供 HUD 判断是否冲出赛道

  stepLongitudinal(car, dt, input, surf);

  const perf = car.perf || {};
  const latGrip = perf.latGrip ?? PHYS.latGrip;
  const maxOmega = perf.maxOmega ?? PHYS.maxOmega;
  const steerRate = perf.steerRate ?? 11;
  const liv = car.livery || "";
  const isRoadEV = liv === "su7ultra" || liv === "yangwang";
  const isOffroad = liv === "offroad";

  const spd = Math.abs(car.speed);
  const isAnalogSteer = typeof input.steer === "number";
  const steerIn = isAnalogSteer
    ? clamp(input.steer, -1, 1)
    : (input.right ? 1 : 0) - (input.left ? 1 : 0);

  // 渐进物理转向执行器（Steering Actuator）：
  // · 键盘离散输入：低速敏捷打满、高速前段更细腻（小轻点不猛甩），反打救车 1.85× 加速，松手随车速自动回正
  // · 模拟量 / AI 连续输入：高带宽跟手，同时保留真实的转向机械平滑
  const speedFrac = clamp(spd / 95, 0, 1);
  const prevSteerCmd = car.steerCmd || 0;
  let steerActRate;
  if (isAnalogSteer) {
    steerActRate = Math.max(20, steerRate * 2.0);
  } else if (steerIn === 0) {
    // 随车速增强的主销后倾角自动回正（Caster Self-Centering）
    steerActRate = steerRate * (1.25 + 0.55 * speedFrac);
  } else {
    const isCounter = (prevSteerCmd !== 0 && Math.sign(steerIn) !== Math.sign(prevSteerCmd))
      || (Math.abs(car.slipAngle || 0) > 0.03 && Math.sign(steerIn) !== Math.sign(car.slipAngle));
    const baseRate = steerRate * (0.86 - 0.34 * speedFrac);
    steerActRate = isCounter ? baseRate * 1.85 : baseRate;
  }
  car.steerCmd = prevSteerCmd + (steerIn - prevSteerCmd) * Math.min(1, dt * steerActRate);
  if (steerIn === 0 && Math.abs(car.steerCmd) < 0.008) car.steerCmd = 0;

  // 键盘高速微调曲线：小舵量更精准，满舵依然 100% 释放极限抓地
  const effSteer = isAnalogSteer
    ? car.steerCmd
    : Math.sign(car.steerCmd) * Math.pow(Math.abs(car.steerCmd), 1 + 0.24 * speedFrac);

  // 摩擦圆（椭圆）+ 循迹刹车重心前移：
  // · 轻/中度带刹入弯（usedLong ∈ 0.15~0.55）重心前移压紧前胎，给前轴约 +4% 切弯咬地感
  // · 重刹满载（usedLong → 1）挤占前胎抓地圆，产生真实推头（需稍微松刹才能切进弯心）
  const longMax = PHYS.brake * (perf.brakeMult ?? 1);
  const usedLong = Math.min(1, Math.abs(car.accel) / Math.max(1, longMax));
  const trailBite = car.braking && usedLong < 0.62
    ? 1 + 0.04 * Math.sin(clamp((usedLong - 0.10) / 0.52, 0, 1) * Math.PI)
    : 1;
  const latFriction = latGrip * trailBite
    * Math.sqrt(Math.max(PHYS.frictionLatFloor, 1 - usedLong * usedLong));

  // 弯道横坡（banking）：路面沿车侧倾斜时，重力有一个沿路面向下的分量。
  const bankSlope = surf === 2 ? 0 : clamp(car.roadRoll || 0, -0.28, 0.28);
  const bankCos = 1 / Math.sqrt(1 + bankSlope * bankSlope);
  const steerSide = (effSteer >= 0 ? 1 : -1) * (car.speed < -1 ? -1 : 1);
  const latAvail = Math.max(
    latGrip * 0.5,
    latFriction * bankCos - steerSide * 9.81 * bankSlope
  );

  // 抓地极限转向 + 车身转动惯量（Yaw Inertia）：
  // F1 极轻高下压力响应锐利；2.3t 超跑电车与高底盘越野车带明显车体质量惯性
  const omega = Math.min(maxOmega, latAvail / Math.max(spd, 1))
    * Math.min(1, spd / 3)
    * (surf === 2 ? 0.74 : 1);
  const targetYaw = effSteer * omega * (car.speed < -1 ? -1 : 1);
  const yawStiff = isOffroad ? 16 : (isRoadEV ? 19 : 26);
  car.yawRate = (car.yawRate || 0) + (targetYaw - (car.yawRate || 0)) * Math.min(1, dt * yawStiff);
  car.angle += car.yawRate * dt;
  car.steer += (car.steerCmd * 0.55 - car.steer) * Math.min(1, dt * Math.max(14, steerRate * 1.3));

  // 物理车身侧偏角 β（Body Slip Angle）：
  // 真实轮胎峰值抓地侧偏角：F1 光头胎 ~3.5°、高性能街车/超跑电车 ~5.5°、越野胎 ~6.5°；
  // 逼近极限、重油出弯或踏上草地时车尾自然外摆，速度矢量方向 = angle - slipAngle
  const latDemand = clamp((spd * Math.abs(car.yawRate)) / Math.max(1, latAvail), 0, 1.2);
  let targetSlip = 0;
  if (car.speed > 4 && latDemand > 0.32) {
    const baseSlipMax = isOffroad ? 0.11 : (isRoadEV ? 0.095 : 0.062);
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
  const prevSlip = car.slipAngle || 0;
  const counterCatch = Math.sign(car.steerCmd) !== Math.sign(prevSlip) && Math.abs(car.steerCmd) > 0.15;
  const slipRate = Math.abs(targetSlip) > Math.abs(prevSlip)
    ? (isRoadEV || isOffroad ? 9.0 : 11.0)
    : (counterCatch ? 13.5 : 8.5);
  car.slipAngle = prevSlip + (targetSlip - prevSlip) * Math.min(1, dt * slipRate);
  if (spd < 2.5 || car.speed < 0) car.slipAngle *= Math.max(0, 1 - dt * 14);

  // 实时 G 值遥测计算 (1G = 9.81 m/s²)
  const curGLon = car.accel / 9.81;
  const curGLat = (spd * Math.abs(car.yawRate)) / 9.81;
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

  // 真实速度矢量沿 (angle - slipAngle) 积分（车头切向弯心，车尾自然外滑）
  const moveAngle = car.angle - (car.slipAngle || 0);
  car.x += Math.cos(moveAngle) * car.speed * dt - Math.sin(car.angle) * (car.slideV || 0) * dt;
  car.y += Math.sin(moveAngle) * car.speed * dt + Math.cos(car.angle) * (car.slideV || 0) * dt;
  car.x = clamp(car.x, 10, WORLD.w - 10);
  car.y = clamp(car.y, 10, WORLD.h - 10);

  // 严格更新赛道连续物理米数里程（米，彻底消除发车与弯道处离散索引跳变颠倒）
  const nearNow = nearestIndex(car.x, car.y, near.i);
  car.nearIdx = nearNow.i;
  car.trackS = nearNow.s;
  updateRoadProfile(car);   // roadY / roadPitch / roadRoll（下一帧坡度重力与本帧渲染用）

  if (isLinear) {
    // 线性赛道：里程就是沿直线的物理进度，无圈数/半程概念
    car.raceDist = Math.max(nearNow.s, car.raceDist || 0);
  } else {
    let effLap = car.lap || 1;
    let s = nearNow.s;
    const lapLen = LAP_LENGTH || 5000;
    if (effLap === 1 && !car.half && s > lapLen * 0.7) {
      s -= lapLen; // 发车格线后方阶段为负里程
    } else if (car.half && s < lapLen * 0.3) {
      // 已经物理越过起终点线，但 updateCarLap 尚未执行圈数跃迁
      effLap += 1;
    }
    car.raceDist = (effLap - 1) * lapLen + s;
  }

  /* 四轮独立精确几何位置（按车型轴距/轮距精准对齐 3D 车轮，结合真实侧偏角自然分轨） */
  const cosA = Math.cos(car.angle), sinA = Math.sin(car.angle);
  const pxPerp = -sinA, pyPerp = cosA;              // 车身法向（+ 侧）
  const HALF_BASE = isRoadEV ? 1.56 : (isOffroad ? 1.62 : 1.75);
  const TRACK_F   = isRoadEV ? 0.82 : (isOffroad ? 0.90 : 0.77);
  const TRACK_R   = isRoadEV ? 0.83 : (isOffroad ? 0.90 : 0.79);
  const TIRE_W_F  = isRoadEV ? 0.28 : (isOffroad ? 0.38 : 0.33);
  const TIRE_W_R  = isRoadEV ? 0.32 : (isOffroad ? 0.38 : 0.43);

  const yawRate = car.yawRate || 0;
  const turnSign = yawRate >= 0 ? 1 : -1;
  const kappa = spd > 3 ? Math.abs(yawRate) / spd : 0;
  // 真实车身已有侧偏角 slipAngle，仅叠加细微胎壁弹性形变偏移即可自然形成四条独立轮辙
  const radiusGap = clamp(0.35 * (2 * HALF_BASE) * (2 * HALF_BASE) * kappa, 0, 0.22);
  const outDir = -turnSign;
  const offF = outDir * clamp(radiusGap * 0.65, 0, 0.16);
  const offR = -outDir * clamp(radiusGap * 0.35, 0, 0.12);

  const fxBase = cosA * HALF_BASE, fyBase = sinA * HALF_BASE;
  const latFL = TRACK_F + offF, latFR = -TRACK_F + offF;
  const latRL = TRACK_R + offR, latRR = -TRACK_R + offR;
  const wY = (along, lat) => car.roadY + (car.roadPitch || 0) * along + (car.roadRoll || 0) * lat;
  const fl = { x: car.x + fxBase + pxPerp * latFL, y: car.y + fyBase + pyPerp * latFL, h: wY(HALF_BASE, latFL) };
  const fr = { x: car.x + fxBase + pxPerp * latFR, y: car.y + fyBase + pyPerp * latFR, h: wY(HALF_BASE, latFR) };
  const rl = { x: car.x - fxBase + pxPerp * latRL, y: car.y - fyBase + pyPerp * latRL, h: wY(-HALF_BASE, latRL) };
  const rr = { x: car.x - fxBase + pxPerp * latRR, y: car.y - fyBase + pyPerp * latRR, h: wY(-HALF_BASE, latRR) };

  /* 四轮独立物理滑移与热惯性留印系统（制动锁胎 / 极限侧滑搓胎 / 弹射烧胎 / 草地车辙）：
     1. 纵/横耦合摩擦圆（Trail Braking）：直道需重刹锁胎；弯中横向载荷已占用抓地时阈值自动降低，
        弯内侧前轮因重心前移+外倾卸载最先抱死留深印，重刹到底四轮全面抱死。
     2. 极限侧滑搓胎：高侧向载荷或大侧偏角滑移时，重载的弯外侧车轮留下加宽橡胶搓胎印。
     3. 起步/低速出弯烧胎：大马力满油弹射时后轮短暂滑转留下双道加速胶印。
     4. 草地/土路车辙（surf === 2）：冲出赛道在草坪滑移或制动时，压出深棕泥土车辙。 */
  const wTarget = { fl: 0, fr: 0, rl: 0, rr: 0 };
  let skidChatter = 0; // 0 = 连续锁死, 1 = ABS/胎壁颤振脉动
  let skidHeat = 0;    // 0 = 轻搓冷胶, 1 = 炽热融胶深印
  const absSlipNow = Math.abs(car.slipAngle || 0);

  if (car.prevWheels && spd > 2.2) {
    const brakeCap = PHYS.brake * (perf.brakeMult ?? 1);
    const latLimitG = Math.max(0.5, latGrip / 9.81);
    const latRatio = clamp((car.gLat || 0) / latLimitG, 0, 1.18);
    const steerMag = clamp(Math.abs(car.steer || 0) / 0.30, 0, 1);
    const flIsInside = turnSign >= 0;

    if (surf === 2) {
      // 草地泥土车辙：高速冲草、带刹或横向侧滑时四轮压出清晰深棕车辙
      const grassSlip = clamp(
        (car.braking ? 0.52 : 0) + absSlipNow * 3.2 + Math.abs(car.slideV || 0) * 0.14 + (spd > 12 ? 0.24 : 0),
        0, 0.88
      );
      if (grassSlip > 0.18) {
        const outW = grassSlip, inW = grassSlip * 0.72;
        wTarget.fl = flIsInside ? inW : outW;
        wTarget.fr = flIsInside ? outW : inW;
        wTarget.rl = flIsInside ? inW * 1.05 : outW * 1.05;
        wTarget.rr = flIsInside ? outW * 1.05 : inW * 1.05;
        skidChatter = 0.25;
        skidHeat = 0.2;
      }
    } else {
      // 1) 制动锁胎（直道重刹 & 弯中循迹刹车）
      if (car.braking && spd > 3.2) {
        const lockDecel = brakeCap * (0.46 - 0.20 * clamp(latRatio, 0, 1));
        if (car.accel < -lockDecel) {
          const over = clamp((-car.accel - lockDecel) / Math.max(1, brakeCap - lockDecel), 0, 1);
          const baseI = (0.28 + 0.72 * over) * (0.78 + 0.22 * Math.min(1, spd / 40));
          const inFront = baseI * (1.0 + 0.18 * steerMag);
          const outFront = baseI * clamp((over - 0.14 * steerMag) / Math.max(0.2, 1 - 0.14 * steerMag), 0, 1);
          const inRear = baseI * 0.85 * clamp((over - 0.08 * steerMag) / 0.92, 0, 1);
          const outRear = baseI * 0.78 * clamp((over - 0.18 * steerMag) / 0.82, 0, 1);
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
  const curWheels = { fl, fr, rl, rr };
  let maxWheelSkid = 0;

  // 轮胎印风格：0=F1光头胎 1=性能街车沟槽胎 2=越野块状胎 3=草地泥土车辙
  const skidStyle = surf === 2 ? 3 : (isOffroad ? 2 : (isRoadEV ? 1 : 0));
  // 侧滑时轮胎相对速度矢量有夹角，接地印迹在垂直运动方向上自然略微加宽
  const slipWidthBoost = 1 + 0.42 * Math.min(1, absSlipNow / 0.16);
  const skidMeta = { style: skidStyle, chatter: skidChatter, heat: skidHeat };

  for (const k of ["fl", "fr", "rl", "rr"]) {
    const rawT = wTarget[k];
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
    if ((nextI > 0 || prevI > 0) && car.prevWheels && spd > 1) {
      const baseW = (k === "fl" || k === "fr") ? TIRE_W_F : TIRE_W_R;
      const w = baseW * slipWidthBoost;
      const pw = car.prevWheels[k];
      const cw = curWheels[k];
      fx.addSkid(pw, cw, nextI, w, pw.h, cw.h, prevI, skidMeta);
    }
  }
  car.skidI = maxWheelSkid;
  car.lockShake = (car.braking && maxWheelSkid > 0.35)
    ? clamp((maxWheelSkid - 0.35) * 1.4, 0, 1)
    : (car.lockShake || 0) * Math.max(0, 1 - dt * 14);
  car.prevWheels = curWheels;
  car.wheelPos = curWheels;

  /* 草地尘土与抖动（横向侧滑时即使车速不高也会扬尘） */
  if (surf === 2 && (spd > 8 || Math.abs(car.slideV || 0) > 1.5)) {
    car.shake = Math.min(5, Math.max(spd * 0.06, Math.abs(car.slideV || 0) * 0.25));
    const a = Math.random() * Math.PI * 2, r = 0.8 + Math.random() * 1.4;
    fx.addDust(
      car.x - Math.cos(car.angle) * 2.2 + Math.cos(a) * r,
      car.y - Math.sin(car.angle) * 2.2 + Math.sin(a) * r,
      -Math.cos(car.angle) * 9 + Math.cos(a) * 7,
      -Math.sin(car.angle) * 9 + Math.sin(a) * 7,
      car.roadY || 0
    );
  } else {
    car.shake *= Math.pow(0.02, dt);
  }
}

// 赛车物理包围盒几何尺寸：长 5.6m、宽 2.0m（车头距中心 +2.8m，车尾 -2.8m）
export const CAR_LENGTH = 5.6;
export const CAR_WIDTH = 2.0;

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

/**
 * 多车物理碰撞分离处理：防止车头穿透前车车尾、防止侧面穿模重叠
 *
 * 公平性原则（服务端权威模拟与单机共用）：
 * 1. 分离方向取两车中心连线（几何对称），不沿任何一方的车头方向推——
 *    避免攻击者把前车"顶"向自己的行进方向
 * 2. 前后接触（追尾）：后车承担全部动量损失；被撞车速度严格不变——
 *    旧版给前车加速 +25% 速度差，弯中被顶会超过弯道抓地极限滑出赛道，
 *    形成"后车弯中快速撞前车 → 前车上草地减速 → 被超越"的恶意超车漏洞
 * 3. 侧面并排：双方对称轻微摩擦
 */
export function resolveCarCollisions(cars) {
  if (!cars || cars.length <= 1) return;
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      // 完赛车幽灵化：不参与碰撞，避免已冲线的车在赛道上堵住仍在跑的车
      if (a.finished || b.finished) continue;
      const geo = getCarDistance(a, b);

      // 只有在车长与车宽包围盒均重叠时发生接触
      if (geo.gapFrontRear >= 0 || geo.gapLateral >= 0) continue;

      // 分离方向：两车中心连线单位向量（对双方完全对称）
      const dx = b.x - a.x, dy = b.y - a.y;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = dx / dist, ny = dy / dist;

      // 分离量：沿中心连线的较小穿透分量，比例递减保证收敛；上限防止单帧过冲
      const pen = Math.min(-geo.gapFrontRear, -geo.gapLateral);
      const push = Math.min(0.6, Math.max(0.04, pen * 0.6)) * 0.5;
      b.x += nx * push;
      b.y += ny * push;
      a.x -= nx * push;
      a.y -= ny * push;

      if (Math.abs(geo.sLon) >= Math.abs(geo.dLat)) {
        // 前后接触（追尾/顶撞）：动量损失全部由更快的一方（后车）承担
        const rearIsA = geo.sLon >= 0;   // sLon>0: b 在 a 前方 → a 是后车
        const rear = rearIsA ? a : b;
        const front = rearIsA ? b : a;
        if (rear.speed > front.speed) {
          const diff = rear.speed - front.speed;
          rear.speed -= diff * 0.45;
          // front.speed 保持不变：被追尾不加速（弯中不会超极限滑出）、不减速
        }
      } else {
        // 侧面并排擦碰：双方对称轻微摩擦阻尼
        a.speed *= 0.995;
        b.speed *= 0.995;
      }
    }
  }
}
