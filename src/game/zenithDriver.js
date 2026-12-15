// Zenith Driver：新一代玩家默认自动驾驶算法
//
// 设计目标（相对 superDriver 的改进点）：
//   1. 全赛道统一到严格等弧长网格（默认 3.5m），彻底消除非均匀采样带来的曲率误差；
//   2. 解析弯速表 + 真实弧长反向刹车传播，弯速表与实时扫描共用同一份弧长坐标；
//   3. 连续模拟量刹车 / 油门（out.brakeAnalog / out.throttle）+ 液压建压前馈补偿，
//      消除 superDriver 的分档 bang-bang 脉冲与动力中断；
//   4. 摩擦圆感知的循迹刹车：转弯越深越限制纵向制动力，保住横向抓地；
//   5. 路径曲率前馈 + 横向/航向误差反馈转向，并补偿转向执行器与横摆响应滞后。
//
// 仅依赖赛道几何 / 物理常量，不读写引擎内部状态（只写 out 与 car._zen* 状态）。
import {
  N, pts, nor, hw, tan, bank, grade, cumDist, LAP_LENGTH, isLinear, currentTrackId,
} from "../track/geometry.js";
import { PHYS } from "../config.js";
import { clamp } from "../utils.js";
import { yawLimit, chassisFor } from "../car/handling.js";
import { CAR_LENGTH, CAR_WIDTH, getCarDistance } from "../car/physics.js";
import { superDriver } from "./ai.js";

/* ============================== 可调参数 ============================== */
export const TUNE = {
  step: 3.5,          // 等弧长网格间距（米）
  corridorOut: 2.20,  // 外侧沥青安全余量（米）
  corridorIn: 2.40,   // 内侧/通用安全余量（米）
  insideFactor: 0.60, // 发夹弯内侧最大偏移 / 最小半径
  relaxIters: 900,    // 赛车线松弛迭代次数
  extraSmooth: 14,    // 松开相位门限后的物理走廊平滑（消除折角）

  gripFactor: 1.08,   // 弯中横向抓地利用率（含平滑曲率峰值的补偿）
  decelFactor: 1.00,  // 反向刹车传播可用减速度比例
  brakeLead: 1.2,     // 液压建压提前量（0 = 不补偿）
  throttleLead: 0.8,  // 油门响应提前量
  kpSpeed: 12.0,      // 速度误差反馈 (1/s)

  steerMode: 1,       // 0 = 曲率前馈+误差反馈；1 = 纯追踪(可混入曲率前馈)
  ppFF: 0.0,          // 纯追踪中曲率前馈占比
  steerLook: 0.55,    // 速度前瞻系数
  steerMinL: 9,
  steerMaxL: 75,
  tightK0: 0.010,     // 急弯前瞻收缩起点曲率
  tightK1: 0.040,     // 急弯前瞻收缩满强度曲率
  tightCut: 0.50,     // 急弯最大前瞻收缩比例（0~0.8）
  kHeading: 1.0,      // 航向误差项系数（乘 2/L）
  kLateral: 1.0,      // 横向误差项系数（乘 2/L²）
  yawLead: 0.70,      // 横摆响应滞后补偿比例（0~1）
  steerLead: 0.50,    // 转向执行器滞后补偿比例（0~1）
  kappaAhead: 0.0,    // 曲率前馈提前距离（米）

  edgeTrigger: 1.50,  // 距沥青边缘多少米内启动防出界护栏
  edgeBand: 1.00,     // 护栏满强度带宽
  edgePull: 0.0,      // 护栏转向修正量（默认关闭，仅靠收油减速）
  edgeSlow: 0.0,      // 护栏收油减速比例

  trafficMargin: 2.05, // 超车走廊距沥青边缘余量（米）
  trafficRate: 6.5,    // 横向避让平滑速率 (1/s)
  trafficRateFast: 10, // 紧急避让/并排时横向速率
  trafficLatSpeed: 3.8, // 目标横向偏移最大变化速度（米/秒）
};

/* ============================== 工具 ============================== */
function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function accelCurveAt(v, surf) {
  const c = PHYS.accelCurve;
  let a = c[c.length - 1][1];
  for (let i = 1; i < c.length; i++) {
    if (v <= c[i][0]) {
      const v0 = c[i - 1][0], a0 = c[i - 1][1];
      a = a0 + (c[i][1] - a0) * (v - v0) / (c[i][0] - v0);
      break;
    }
  }
  if (surf === 1) a *= PHYS.accelKerbFactor;
  else if (surf === 2) a *= PHYS.accelGrassFactor;
  return a;
}

// 满油门加速度（与 physics.js 的 accelAt / evAccelAt 同口径）
function maxAccelAt(perf, v) {
  if (perf.powerKW != null) {
    const P = perf.powerKW * 1000;
    const m = perf.massKg ?? 2200;
    const vmax = perf.naturalVmax ?? (perf.maxSpeed ? perf.maxSpeed[0] : PHYS.maxSpeed[0]);
    const k = P / (m * vmax * vmax * vmax);
    let a = P / (m * Math.max(v, 2)) - k * v * v;
    a = Math.min(a, perf.launchAccel ?? 14.0);
    return Math.max(a, 0);
  }
  return accelCurveAt(v, 0) * (perf.accelMult ?? 1.0);
}

// 摩擦圆：给定横向需求 aLat，返回允许的最大纵向制动比例 u∈[0,1]（与 physics.js 同口径）
function brakeUMax(aLat, latGrip) {
  const q = Math.abs(aLat) / Math.max(1e-3, latGrip);
  const floorQ = Math.sqrt(PHYS.frictionLatFloor);
  if (q <= floorQ) return 1;
  if (q >= 0.999) return 1;   // 已超出横向极限：全力制动减速才是最优解
  return Math.sqrt(Math.max(0, 1 - q * q));
}

/* ============================== 赛道数据包 ============================== */
const trackCache = new Map();

function buildTrack() {
  const cN = N, cPts = pts, cNor = nor, cHw = hw, cCum = cumDist, cLin = isLinear;
  const totalLen = cLin ? cCum[cN - 1] : (cCum[cN] || LAP_LENGTH);
  const uDS = cLin
    ? Math.max(0.5, totalLen / Math.max(1, cN - 1))
    : TUNE.step;
  const M = cLin ? cN : Math.max(64, Math.round(totalLen / uDS));
  const stepLen = totalLen / M;

  const uPtsX = new Float32Array(M);
  const uPtsY = new Float32Array(M);
  const uNorX = new Float32Array(M);
  const uNorY = new Float32Array(M);
  const uHw = new Float32Array(M);
  const uBank = new Float32Array(M);
  const uGrade = new Float32Array(M);

  // 1. 重采样到严格等弧长网格，并插值横坡/纵坡
  let seg = 0;
  for (let m = 0; m < M; m++) {
    const s = m * stepLen;
    while (seg < cN - 1 && cCum[seg + 1] < s) seg++;
    const s0 = cCum[seg], s1 = cCum[seg + 1];
    const t = s1 > s0 ? clamp((s - s0) / (s1 - s0), 0, 1) : 0;
    const next = cLin ? Math.min(seg + 1, cN - 1) : (seg + 1) % cN;
    uPtsX[m] = cPts[seg].x + (cPts[next].x - cPts[seg].x) * t;
    uPtsY[m] = cPts[seg].y + (cPts[next].y - cPts[seg].y) * t;
    let nx = cNor[seg].x + (cNor[next].x - cNor[seg].x) * t;
    let ny = cNor[seg].y + (cNor[next].y - cNor[seg].y) * t;
    const nl = Math.hypot(nx, ny) || 1;
    uNorX[m] = nx / nl;
    uNorY[m] = ny / nl;
    uHw[m] = cHw[seg] + (cHw[next] - cHw[seg]) * t;
    uBank[m] = (bank[seg] || 0) + ((bank[next] || 0) - (bank[seg] || 0)) * t;
    uGrade[m] = (grade[seg] || 0) + ((grade[next] || 0) - (grade[seg] || 0)) * t;
  }

  // 2. 中心线曲率与平滑曲率
  const uK = new Float32Array(M);
  for (let m = 0; m < M; m++) {
    const a = cLin ? Math.max(0, m - 1) : (m - 1 + M) % M;
    const b = cLin ? Math.min(M - 1, m + 1) : (m + 1) % M;
    const v1x = uPtsX[m] - uPtsX[a], v1y = uPtsY[m] - uPtsY[a];
    const v2x = uPtsX[b] - uPtsX[m], v2y = uPtsY[b] - uPtsY[m];
    const l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
    uK[m] = Math.atan2(v1x * v2y - v1y * v2x, v1x * v2x + v1y * v2y) / ((l1 + l2) * 0.5 || 1);
  }
  const uKS = new Float32Array(M);
  for (let m = 0; m < M; m++) {
    let sum = 0;
    for (let k = -3; k <= 3; k++) {
      const j = cLin ? clamp(m + k, 0, M - 1) : (m + k + M) % M;
      sum += uK[j];
    }
    uKS[m] = sum / 7;
  }

  // 3. 赛车线走廊与出/入弯相位门限
  const uLo = new Float32Array(M);
  const uHi = new Float32Array(M);
  const corrOut = new Float32Array(M);
  const corrIn = new Float32Array(M);
  for (let m = 0; m < M; m++) {
    corrOut[m] = Math.max(0, uHw[m] - TUNE.corridorOut);
    let minR = Infinity;
    for (let k = -5; k <= 5; k++) {
      const j = cLin ? clamp(m + k, 0, M - 1) : (m + k + M) % M;
      const c = Math.max(Math.abs(uK[j]), Math.abs(uKS[j]));
      const r = c > 1e-5 ? 1 / c : 1e6;
      if (r < minR) minR = r;
    }
    corrIn[m] = Math.max(0, Math.min(uHw[m] - TUNE.corridorIn, minR * TUNE.insideFactor));
    const k = uKS[m];
    if (k > 0.002) { uLo[m] = -corrOut[m]; uHi[m] = corrIn[m]; }
    else if (k < -0.002) { uLo[m] = -corrIn[m]; uHi[m] = corrOut[m]; }
    else { uLo[m] = -corrOut[m]; uHi[m] = corrOut[m]; }
  }

  const K_CORNER = 0.0055;
  const gateTarget = new Float32Array(M);
  const gateWeight = new Float32Array(M);
  const entryOutsideSign = new Int8Array(M);
  for (let m = 0; m < M; m++) {
    if (Math.abs(uKS[m]) > K_CORNER) continue;
    let stepsAhead = Infinity, signAhead = 0, peakAhead = 0;
    for (let s = 1; s <= 34; s++) {
      const j = cLin ? Math.min(M - 1, m + s) : (m + s) % M;
      const kj = uKS[j];
      if (Math.abs(kj) > K_CORNER) {
        if (stepsAhead === Infinity) { stepsAhead = s; signAhead = Math.sign(kj); }
        if (Math.sign(kj) === signAhead) { if (Math.abs(kj) > peakAhead) peakAhead = Math.abs(kj); }
        else break;
      } else if (stepsAhead !== Infinity && s > stepsAhead + 3) break;
    }
    let stepsBehind = Infinity, signBehind = 0, peakBehind = 0;
    for (let s = 1; s <= 24; s++) {
      const j = cLin ? Math.max(0, m - s) : (m - s + M) % M;
      const kj = uKS[j];
      if (Math.abs(kj) > K_CORNER) {
        if (stepsBehind === Infinity) { stepsBehind = s; signBehind = Math.sign(kj); }
        if (Math.sign(kj) === signBehind) { if (Math.abs(kj) > peakBehind) peakBehind = Math.abs(kj); }
        else break;
      } else if (stepsBehind !== Infinity && s > stepsBehind + 3) break;
    }
    const dAhead = stepsAhead * stepLen;
    const dBehind = stepsBehind * stepLen;
    let gSign = 0, gStr = 0;
    if (dAhead >= 16 && dAhead <= 98 && signAhead !== 0 && peakAhead > 0.0070) {
      const cScale = clamp((peakAhead - 0.0055) / 0.015, 0.40, 1.0);
      let env = 1.0;
      if (dAhead < 28) env = (dAhead - 14) / 14;
      else if (dAhead > 65) env = 1.0 - (dAhead - 65) / 35;
      gSign = -signAhead;
      gStr = clamp(env * cScale * 0.86, 0, 0.86);
      if (dAhead >= 16 && dAhead <= 85) entryOutsideSign[m] = -signAhead;
    }
    if (dBehind >= 16 && dBehind <= 68 && signBehind !== 0 && peakBehind > 0.0070 && (dAhead > 65 || signAhead === signBehind)) {
      const cScale = clamp((peakBehind - 0.0055) / 0.015, 0.40, 1.0);
      let env = 1.0;
      if (dBehind < 26) env = (dBehind - 14) / 12;
      else if (dBehind > 44) env = 1.0 - (dBehind - 44) / 26;
      const str = clamp(env * cScale * 0.80, 0, 0.80);
      if (str > gStr) { gSign = -signBehind; gStr = str; }
    }
    if (gSign !== 0 && gStr > 0.05) {
      gateTarget[m] = gSign * corrOut[m] * gStr;
      gateWeight[m] = gStr;
    }
  }
  for (let m = 0; m < M; m++) {
    let wSum = 0, tSum = 0;
    for (let k = -2; k <= 2; k++) {
      const j = cLin ? clamp(m + k, 0, M - 1) : (m + k + M) % M;
      wSum += gateWeight[j];
      tSum += gateTarget[j];
    }
    const wAvg = wSum / 5, tAvg = tSum / 5;
    if (wAvg > 0.10 && Math.abs(uKS[m]) <= K_CORNER) {
      if (tAvg > 0) uLo[m] = Math.max(uLo[m], Math.min(uHi[m] - 0.4, tAvg));
      else if (tAvg < 0) uHi[m] = Math.min(uHi[m], Math.max(uLo[m] + 0.4, tAvg));
    }
  }

  // 4. 约束 Laplacian 松弛：外-内-外大半径走线
  const uLat = new Float32Array(M);
  const uX = new Float32Array(M);
  const uY = new Float32Array(M);
  for (let m = 0; m < M; m++) {
    uLat[m] = 0.5 * (uLo[m] + uHi[m]);
    uX[m] = uPtsX[m] + uNorX[m] * uLat[m];
    uY[m] = uPtsY[m] + uNorY[m] * uLat[m];
  }
  for (let it = 0; it < TUNE.relaxIters; it++) {
    for (let m = 0; m < M; m++) {
      const a = cLin ? Math.max(0, m - 1) : (m - 1 + M) % M;
      const b = cLin ? Math.min(M - 1, m + 1) : (m + 1) % M;
      const mx = 0.5 * (uX[a] + uX[b]);
      const my = 0.5 * (uY[a] + uY[b]);
      let off = (mx - uPtsX[m]) * uNorX[m] + (my - uPtsY[m]) * uNorY[m];
      off = clamp(off, uLo[m], uHi[m]);
      uLat[m] = off;
      uX[m] = uPtsX[m] + uNorX[m] * off;
      uY[m] = uPtsY[m] + uNorY[m] * off;
    }
  }

  // 4.5 物理走廊内再平滑：消除相位门限硬约束留下的折角
  for (let it = 0; it < TUNE.extraSmooth; it++) {
    for (let m = 0; m < M; m++) {
      const a = cLin ? Math.max(0, m - 1) : (m - 1 + M) % M;
      const b = cLin ? Math.min(M - 1, m + 1) : (m + 1) % M;
      const mx = 0.5 * (uX[a] + uX[b]);
      const my = 0.5 * (uY[a] + uY[b]);
      let off = (mx - uPtsX[m]) * uNorX[m] + (my - uPtsY[m]) * uNorY[m];
      off = clamp(off, -corrOut[m], corrOut[m]);
      uLat[m] = off;
      uX[m] = uPtsX[m] + uNorX[m] * off;
      uY[m] = uPtsY[m] + uNorY[m] * off;
    }
  }

  // 5. 走线曲率（平滑 + 紧凑 S 弯曲率桥接）
  const uLineK = new Float32Array(M);
  for (let m = 0; m < M; m++) {
    const a = cLin ? Math.max(0, m - 1) : (m - 1 + M) % M;
    const b = cLin ? Math.min(M - 1, m + 1) : (m + 1) % M;
    const v1x = uX[m] - uX[a], v1y = uY[m] - uY[a];
    const v2x = uX[b] - uX[m], v2y = uY[b] - uY[m];
    const l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
    uLineK[m] = Math.atan2(v1x * v2y - v1y * v2x, v1x * v2x + v1y * v2y) / ((l1 + l2) * 0.5 || 1);
  }
  const uLineKS = new Float32Array(M);
  for (let m = 0; m < M; m++) {
    let sum = 0;
    for (let k = -4; k <= 4; k++) {
      const j = cLin ? clamp(m + k, 0, M - 1) : (m + k + M) % M;
      sum += uLineK[j];
    }
    uLineKS[m] = sum / 9;
  }
  const uLineKBridge = new Float32Array(uLineKS);
  for (let m = 0; m < M; m++) {
    let maxPosB = 0, maxNegB = 0, maxPosA = 0, maxNegA = 0;
    for (let s = 1; s <= 8; s++) {
      const jb = cLin ? clamp(m - s, 0, M - 1) : (m - s + M) % M;
      const ja = cLin ? clamp(m + s, 0, M - 1) : (m + s) % M;
      const kb = uLineKS[jb], ka = uLineKS[ja];
      if (kb > maxPosB) maxPosB = kb;
      if (-kb > maxNegB) maxNegB = -kb;
      if (ka > maxPosA) maxPosA = ka;
      if (-ka > maxNegA) maxNegA = -ka;
    }
    const chicane1 = (maxPosB > 0.014 && maxNegA > 0.014) ? Math.min(maxPosB, maxNegA) : 0;
    const chicane2 = (maxNegB > 0.014 && maxPosA > 0.014) ? Math.min(maxNegB, maxPosA) : 0;
    const bridgeMag = Math.max(chicane1, chicane2) * 0.85;
    if (bridgeMag > Math.abs(uLineKBridge[m])) {
      uLineKBridge[m] = (Math.sign(uLineKS[m]) || 1) * bridgeMag;
    }
  }

  // 6. 走线切线（线航向）
  const uYaw = new Float32Array(M);
  for (let m = 0; m < M; m++) {
    const b = cLin ? Math.min(m + 1, M - 1) : (m + 1) % M;
    const a = cLin ? Math.max(m - 1, 0) : (m - 1 + M) % M;
    uYaw[m] = Math.atan2(uY[b] - uY[a], uX[b] - uX[a]);
  }

  return {
    id: currentTrackId,
    N: M, M, uDS: stepLen, totalLen, isLinear: cLin,
    uPtsX, uPtsY, uNorX, uNorY, uHw, uBank, uGrade,
    uK, uKS, uLo, uHi, gateTarget, gateWeight, uLat, uX, uY, uYaw, uLineK, uLineKS, uLineKBridge, entryOutsideSign,
    ptsRef: pts,
  };
}

function getTrackBundle() {
  const key = `${currentTrackId}:${N}:${LAP_LENGTH}:${isLinear ? "L" : "C"}`;
  const hit = trackCache.get(key);
  if (hit && hit.ptsRef === pts) return hit;
  const b = buildTrack();
  b.key = key;
  trackCache.set(key, b);
  return b;
}

/* ============================== 弯速表 ============================== */
const speedCache = new Map();

function perfKey(perf, b) {
  return [
    b.key,
    perf.maxSpeed ? perf.maxSpeed[0] : "",
    perf.latGrip ?? "", perf.maxOmega ?? "",
    perf.brakeMult ?? "", perf.accelMult ?? "",
    perf.powerKW ?? "", perf.massKg ?? "", perf.naturalVmax ?? "", perf.launchAccel ?? "",
    perf.highSpeedAccel ?? "",
    TUNE.gripFactor, TUNE.decelFactor,
  ].join("|");
}

function buildSpeedProfile(b, perf) {
  const M = b.M, ds = b.uDS;
  const latGrip = perf.latGrip ?? PHYS.latGrip;
  const maxOmega = perf.maxOmega ?? PHYS.maxOmega;
  const topSpeed = perf.maxSpeed ? perf.maxSpeed[0] : PHYS.maxSpeed[0];
  const brakeCap = PHYS.brake * (perf.brakeMult ?? 1);
  const A_LAT = latGrip * TUNE.gripFactor;
  const vCap = new Float32Array(M);

  for (let m = 0; m < M; m++) {
    const k = b.uLineKBridge[m];
    const ac = Math.abs(k);
    const bk = b.uBank[m] || 0;
    const cosPhi = 1 / Math.sqrt(1 + bk * bk);
    const cSign = Math.sign(k);
    const bankGrip = cSign !== 0 ? (-cSign * bk * 9.81 * cosPhi) : 0;
    let latEff = Math.max(A_LAT * 0.5, A_LAT * cosPhi + bankGrip);
    // 坡顶失重
    const gNow = b.uGrade[m] || 0;
    const gNext = b.uGrade[(m + 1) % M] || 0;
    const dGrade = (gNext - gNow) / Math.max(0.5, ds);
    if (dGrade < -0.0008) latEff *= clamp(1 + dGrade * 50, 0.75, 1.0);
    const vGrip = ac > 1e-6 ? Math.sqrt(latEff / ac) : Infinity;
    const vOmega = ac > 1e-6 ? maxOmega / ac : Infinity;
    vCap[m] = Math.min(topSpeed, vGrip, vOmega);
  }

  // 反向刹车传播（真实等弧长 + 摩擦圆：弯中横向抓地占用越多，可用纵向制动力越小）
  if (b.isLinear) {
    for (let m = M - 2; m >= 0; m--) {
      const j = m + 1;
      const kSeg = Math.max(Math.abs(b.uLineKBridge[m]), Math.abs(b.uLineKBridge[j]));
      const aLat = vCap[j] * vCap[j] * kSeg;
      const uMax = brakeUMax(aLat, latGrip);
      const g = 0.5 * ((b.uGrade[m] || 0) + (b.uGrade[j] || 0));
      const aLong = Math.max(brakeCap * 0.25, brakeCap * TUNE.decelFactor * uMax + 9.81 * g);
      const v = Math.sqrt(vCap[j] * vCap[j] + 2 * aLong * ds);
      if (v < vCap[m]) vCap[m] = v;
    }
  } else {
    for (let pass = 0; pass < 2; pass++) {
      for (let m = M - 1; m >= 0; m--) {
        const j = (m + 1) % M;
        const kSeg = Math.max(Math.abs(b.uLineKBridge[m]), Math.abs(b.uLineKBridge[j]));
        const aLat = vCap[j] * vCap[j] * kSeg;
        const uMax = brakeUMax(aLat, latGrip);
        const g = 0.5 * ((b.uGrade[m] || 0) + (b.uGrade[j] || 0));
        const aLong = Math.max(brakeCap * 0.25, brakeCap * TUNE.decelFactor * uMax + 9.81 * g);
        const v = Math.sqrt(vCap[j] * vCap[j] + 2 * aLong * ds);
        if (v < vCap[m]) vCap[m] = v;
      }
    }
  }
  return { vCap, brakeCap, latGrip, maxOmega, topSpeed };
}

function getSpeedProfile(b, perf) {
  const key = perfKey(perf, b);
  const hit = speedCache.get(key);
  if (hit) return hit;
  const p = buildSpeedProfile(b, perf);
  if (speedCache.size > 64) speedCache.clear();
  speedCache.set(key, p);
  return p;
}

/* ============================== 采样工具 ============================== */
function wrapIdx(b, m) {
  return b.isLinear ? clamp(m, 0, b.M - 1) : ((m % b.M) + b.M) % b.M;
}

function advanceS(b, s, dist) {
  let ns = s + dist;
  if (b.isLinear) return clamp(ns, 0, b.totalLen);
  ns %= b.totalLen;
  if (ns < 0) ns += b.totalLen;
  return ns;
}

function sampleLine(b, s) {
  let sm = b.isLinear ? clamp(s, 0, b.totalLen) : ((s % b.totalLen) + b.totalLen) % b.totalLen;
  const raw = sm / b.uDS;
  const m0 = b.isLinear ? clamp(Math.floor(raw), 0, b.M - 1) : ((Math.floor(raw) % b.M) + b.M) % b.M;
  const m1 = b.isLinear ? Math.min(m0 + 1, b.M - 1) : (m0 + 1) % b.M;
  const f = b.isLinear ? clamp(raw - Math.floor(raw), 0, 1) : raw - Math.floor(raw);
  return {
    m0, m1, f,
    x: b.uX[m0] + (b.uX[m1] - b.uX[m0]) * f,
    y: b.uY[m0] + (b.uY[m1] - b.uY[m0]) * f,
    nx: b.uNorX[m0] + (b.uNorX[m1] - b.uNorX[m0]) * f,
    ny: b.uNorY[m0] + (b.uNorY[m1] - b.uNorY[m0]) * f,
    k: b.uLineKBridge[m0] + (b.uLineKBridge[m1] - b.uLineKBridge[m0]) * f,
    lat: b.uLat[m0] + (b.uLat[m1] - b.uLat[m0]) * f,
    hw: b.uHw[m0] + (b.uHw[m1] - b.uHw[m0]) * f,
    bank: b.uBank[m0] + (b.uBank[m1] - b.uBank[m0]) * f,
    yaw: b.uYaw[m0] + wrapAngle(b.uYaw[m1] - b.uYaw[m0]) * f,
  };
}

function sampleCenter(b, s) {
  const sm = b.isLinear ? clamp(s, 0, b.totalLen) : ((s % b.totalLen) + b.totalLen) % b.totalLen;
  const raw = sm / b.uDS;
  const m0 = b.isLinear ? clamp(Math.floor(raw), 0, b.M - 1) : ((Math.floor(raw) % b.M) + b.M) % b.M;
  const m1 = b.isLinear ? Math.min(m0 + 1, b.M - 1) : (m0 + 1) % b.M;
  const f = b.isLinear ? clamp(raw - Math.floor(raw), 0, 1) : raw - Math.floor(raw);
  return {
    m0, m1, f,
    x: b.uPtsX[m0] + (b.uPtsX[m1] - b.uPtsX[m0]) * f,
    y: b.uPtsY[m0] + (b.uPtsY[m1] - b.uPtsY[m0]) * f,
    nx: b.uNorX[m0] + (b.uNorX[m1] - b.uNorX[m0]) * f,
    ny: b.uNorY[m0] + (b.uNorY[m1] - b.uNorY[m0]) * f,
    hw: b.uHw[m0] + (b.uHw[m1] - b.uHw[m0]) * f,
  };
}

// 沿赛道弧长的带符号距离（线性赛道不回绕）
function trackDelta(b, fromS, toS) {
  let d = toS - fromS;
  if (!b.isLinear) {
    if (d > b.totalLen * 0.5) d -= b.totalLen;
    else if (d < -b.totalLen * 0.5) d += b.totalLen;
  }
  return d;
}

/* ============================== 漂移/脱困状态 ============================== */
function initState(car, b) {
  // 直线冲刺赛道没有固定赛车线：保持发车时的横向车道（后续靠交通避让变道）
  let lat0 = 0;
  if (b.isLinear) {
    const c = sampleCenter(b, car.trackS ?? 0);
    lat0 = (car.x - c.x) * c.nx + (car.y - c.y) * c.ny;
  }
  car._zen = {
    key: b.key,
    stuck: 0,
    rev: 0,
    moved: false,
    latOffset: lat0,
    lockLat: null,
    lockT: 0,
    blockT: 0,
    prevSteerCmd: 0,
    frame: 0,
  };
}

/* ============================== 主入口 ============================== */
export function zenithDriver(car, out, dt, otherCars) {
  const perf = car.perf || {};
  // 纯电车型（低抓地/低制动倍率，转向与摩擦圆模型不同）暂沿用经过验证的 superDriver
  if (perf.chassis === "roadEV" || perf.chassis === "sportEV") {
    superDriver(car, out, dt, otherCars);
    out.brakeAnalog = 0;
    out.throttle = out.up ? 1 : 0;
    return;
  }
  const b = getTrackBundle();
  const v = Math.abs(car.speed);
  const speed = getSpeedProfile(b, perf);
  const { vCap, brakeCap, latGrip, maxOmega } = speed;
  const st = (car._zen && car._zen.key === b.key) ? car._zen : (initState(car, b), car._zen);
  const brakeMult = perf.brakeMult ?? 1.0;

  // 0. 受困自动倒车脱困
  if (st.rev > 0) {
    st.rev -= dt;
    out.up = false; out.brake = 2; out.brakeAnalog = 0; out.throttle = 0;
    out.steer = 0; out.left = false; out.right = false;
    if (st.rev <= 0) st.stuck = 0;
    return;
  }
  if (v > 3) st.moved = true;
  if (st.moved) {
    if (v < 1.5) st.stuck += dt;
    else st.stuck = Math.max(0, st.stuck - dt * 2);
    if (st.stuck > 2.2) {
      st.rev = 0.85;
      out.up = false; out.brake = 2; out.brakeAnalog = 0; out.throttle = 0;
      out.steer = 0; out.left = false; out.right = false;
      return;
    }
  }

  const s = car.trackS;
  const ref = sampleLine(b, s);
  const mHere = ref.m0;

  // 1. 转向：路径曲率前馈 + 横向/航向误差反馈 + 滞后补偿
  const carLat = (car.x - (b.uPtsX[mHere] + (b.uPtsX[ref.m1] - b.uPtsX[mHere]) * ref.f)) * ref.nx
    + (car.y - (b.uPtsY[mHere] + (b.uPtsY[ref.m1] - b.uPtsY[mHere]) * ref.f)) * ref.ny;
  const eLat = carLat - ref.lat;             // 相对赛车线的横向误差（+nor 侧为正）
  const he = wrapAngle(car.angle - ref.yaw);
  const slip = car.slipAngle || 0;
  const vhe = wrapAngle(car.angle - slip - ref.yaw);

  let look = clamp(TUNE.steerMinL + v * TUNE.steerLook, TUNE.steerMinL, TUNE.steerMaxL);
  if (TUNE.tightCut > 0) {
    const kLook = Math.max(Math.abs(ref.k), Math.abs(sampleLine(b, advanceS(b, s, Math.min(24, look * 0.5))).k));
    const tight = clamp((kLook - TUNE.tightK0) / Math.max(1e-4, TUNE.tightK1 - TUNE.tightK0), 0, 1);
    look *= 1 - TUNE.tightCut * tight;
  }
  const kFF = ref.k;
  const tgt = sampleLine(b, advanceS(b, s, look));
  const cenNow = sampleCenter(b, s);
  const carLatCenter = (car.x - cenNow.x) * cenNow.nx + (car.y - cenNow.y) * cenNow.ny;

  /* ---- 1.5 混战：360° 邻车感知 + 走廊横向选线 + 跟车限速 ---- */
  let trafficSpeedCap = Infinity;
  let trafficEmergency = false;
  let activeTraffic = false;
  let sideGuard = 0;
  let sideReqPos = 0, sideReqNeg = 0;
  if (otherCars && otherCars.length > 1) {
    const SAFE_LAT_SEP = CAR_WIDTH + 0.70;
    const HARD_LAT_SEP = CAR_WIDTH + 0.42;
    const maxLatF = Math.max(0.5, tgt.hw - TUNE.trafficMargin);
    const prefLat = clamp(tgt.lat, -maxLatF, maxLatF);
    const neighbors = [];

    for (let i = 0; i < otherCars.length; i++) {
      const o = otherCars[i];
      if (o === car || o.finished) continue;
      const oS = o.trackS;
      if (typeof oS !== "number") continue;
      const sLon = trackDelta(b, s, oS);
      if (sLon > 85 || sLon < -60) continue;
      const oCen = sampleCenter(b, oS);
      const oLat = (o.x - oCen.x) * oCen.nx + (o.y - oCen.y) * oCen.ny;
      const oSpeed = Math.abs(o.speed || 0);
      const gapCenter = Math.hypot(o.x - car.x, o.y - car.y);
      // 仅保留真正可能发生交互的邻车
      const closing = Math.max(0, v - oSpeed) + (o.braking && !car.braking ? 1.8 : 0);
      const aheadHorizon = clamp(24 + v * 0.42 + closing * 1.2, 28, 85);
      const relevantAhead = sLon >= -CAR_LENGTH * 0.6 && sLon < aheadHorizon && gapCenter < aheadHorizon + 12;
      const relevantBehind = sLon < -CAR_LENGTH * 0.6 && sLon > -55 && gapCenter < 55;
      const alongside = Math.abs(sLon) < CAR_LENGTH + 2.0 && gapCenter < 16;
      if (!relevantAhead && !relevantBehind && !alongside) continue;

      // 前车/后车横向漂移预测，增大安全占有区间
      const oCenAhead = sampleCenter(b, advanceS(b, oS, 6));
      const tanYaw = Math.atan2(oCenAhead.y - oCen.y, oCenAhead.x - oCen.x);
      const oHeadErr = wrapAngle((o.angle || 0) - tanYaw);
      const oLatVel = (o.speed || 0) * Math.sin(oHeadErr);
      const tReach = sLon > CAR_LENGTH
        ? clamp(sLon / Math.max(closing, 7), 0, 1.1)
        : (alongside ? 0.35 : 0);
      const predLat = clamp(oLat + oLatVel * tReach * 0.55, -(oCen.hw - 1.4), oCen.hw - 1.4);
      const minOcc = Math.min(oLat, predLat);
      const maxOcc = Math.max(oLat, predLat);
      neighbors.push({
        o, sLon, oLat, predLat, minOcc, maxOcc, oSpeed, closing, aheadHorizon,
        ahead: relevantAhead, behind: relevantBehind, alongside,
      });
    }

    if (neighbors.length > 0) {
      const latOffMax = Math.max(0.5, tgt.hw - TUNE.trafficMargin);
      const prefLatClamped = clamp(tgt.lat, -latOffMax, latOffMax);

      // 并排邻车检测：只要纵向重叠区（含前后缓冲区）有车贴身，就优先守住当前车道
      let hasSideBySide = false;
      const sideBySide = [];
      for (let k = 0; k < neighbors.length; k++) {
        const nb = neighbors[k];
        if (Math.abs(nb.sLon) < CAR_LENGTH + 3.0 && Math.abs(nb.oLat - carLatCenter) < CAR_WIDTH + 1.8) {
          hasSideBySide = true;
          sideBySide.push(nb);
        }
      }

      if (hasSideBySide) {
        activeTraffic = true;
        st.lockLat = null;
        st.lockT = 0;
        // 并排贴身时的直接防擦碰转向（纯追踪横向响应较慢，用短前瞻修正补足）
        let sideGuardLeft = 0, sideGuardRight = 0;
        for (let k = 0; k < sideBySide.length; k++) {
          const nb = sideBySide[k];
          if (Math.abs(nb.sLon) > CAR_LENGTH + 2.4) continue;
          const sepSigned = carLatCenter - nb.oLat;
          const sep = Math.abs(sepSigned);
          const guardBand = CAR_WIDTH + 1.15;
          if (sep < guardBand) {
            const away = sepSigned >= 0 ? 1 : -1;      // 远离邻车的转向方向
            sideGuard += away * (1 - sep / guardBand) * 0.85;
            const hardBand = CAR_WIDTH + 0.50;
            if (sep < hardBand) {
              const need = clamp((hardBand - sep) / 0.50, 0, 1) * 0.62;
              if (away > 0) {
                if (need > sideGuardLeft) sideGuardLeft = need;
              } else if (need > sideGuardRight) sideGuardRight = need;
            }
          }
        }
        // 单侧邻车：强制转向不得少于远离需求；两侧夹击时保持居中
        if (sideGuardLeft > 0 && sideGuardRight === 0) sideReqPos = sideGuardLeft;
        else if (sideGuardRight > 0 && sideGuardLeft === 0) sideReqNeg = sideGuardRight;
        else if (sideGuardLeft > 0 && sideGuardRight > 0) {
          sideReqPos = Math.min(sideGuardLeft, sideGuardRight);
          sideReqNeg = sideReqPos;
        }
        // 沿当前车道（相对赛车线保持现有横向偏移）行驶，必要时只做远离邻车的微调，禁止横穿邻车
        let holdOffset = carLatCenter - ref.lat;
        for (let k = 0; k < sideBySide.length; k++) {
          const nb = sideBySide[k];
          const sepSigned = carLatCenter - nb.oLat;
          const sep = Math.abs(sepSigned);
          const want = CAR_WIDTH + 0.95;
          if (sep < want) {
            const dir = sepSigned >= 0 ? 1 : -1;
            holdOffset += dir * (want - sep) * 0.85;
          }
        }
        holdOffset = clamp(holdOffset, -latOffMax - prefLatClamped, latOffMax - prefLatClamped);
        const holdStep = clamp(holdOffset - st.latOffset, -TUNE.trafficLatSpeed * dt, TUNE.trafficLatSpeed * dt);
        st.latOffset += holdStep * Math.min(1, dt * TUNE.trafficRateFast * 1.6);
        st.latOffset = clamp(st.latOffset, -latOffMax - prefLatClamped, latOffMax - prefLatClamped);
      } else {
        // 是否需要主动避让/超车：前车阻挡或后车快速逼近
        let needAvoid = false;
        for (let k = 0; k < neighbors.length; k++) {
          const nb = neighbors[k];
          if (nb.ahead) {
            const latToPath = Math.min(Math.abs(nb.oLat - carLatCenter), Math.abs(nb.oLat - prefLatClamped));
            const gap = nb.sLon - CAR_LENGTH;
            if (latToPath < SAFE_LAT_SEP + 0.3 && (nb.closing > 0.7 || gap < 10)) { needAvoid = true; break; }
          }
          if (nb.behind) {
            const latSep = Math.abs(nb.oLat - carLatCenter);
            const rearGap = Math.max(0.2, -nb.sLon - CAR_LENGTH);
            const rearClosing = Math.max(0, nb.oSpeed - v) + 4.0;
            if (latSep < SAFE_LAT_SEP && rearClosing > 1.2 && rearGap / rearClosing < 1.8) { needAvoid = true; break; }
          }
        }

        if (needAvoid) {
          activeTraffic = true;
          if (st.lockT > 0) { st.lockT -= dt; if (st.lockT <= 0) st.lockLat = null; }
          let bestScore = -1e9;
          let bestLat = prefLatClamped;
          const stepCand = 0.45;
          for (let cand = -latOffMax; cand <= latOffMax + 0.01; cand += stepCand) {
            const cLat = clamp(cand, -latOffMax, latOffMax);
            let score = 0;
            score -= Math.abs(cLat - prefLatClamped) * 0.95;      // 尽量贴近赛车线
            score -= Math.abs(cLat - carLatCenter) * 0.38;       // 变道平滑
            if (st.lockLat !== null && Math.abs(cLat - st.lockLat) < 0.9) score += 2.4;

            for (let k = 0; k < neighbors.length; k++) {
              const nb = neighbors[k];
              const latDist = Math.abs(cLat - nb.oLat);
              const swept = cLat < nb.minOcc ? (nb.minOcc - cLat) : (cLat > nb.maxOcc ? (cLat - nb.maxOcc) : 0);

              if (nb.sLon > -CAR_LENGTH - 1.2 && nb.sLon < CAR_LENGTH + 3.0) {
                // 纵向重叠区：刚体禁区 + 禁止横跨邻车换边
                if (latDist < HARD_LAT_SEP) score -= 12000 + (HARD_LAT_SEP - latDist) * 2500;
                else if (latDist < SAFE_LAT_SEP + 0.45) score -= (SAFE_LAT_SEP + 0.45 - latDist) * 28;
                if ((nb.oLat - carLatCenter) * (cLat - nb.oLat) < 0) score -= 12000;
              } else if (nb.sLon >= CAR_LENGTH + 3.0 && nb.sLon < nb.aheadHorizon) {
                const gap = nb.sLon - CAR_LENGTH;
                const closing = nb.closing;
                if (latDist < SAFE_LAT_SEP + 0.55 && (closing > 0.5 || gap < 9)) {
                  const prox = clamp((nb.aheadHorizon - nb.sLon) / Math.max(12, nb.aheadHorizon - CAR_LENGTH), 0.15, 1.6);
                  const overlap = clamp((SAFE_LAT_SEP + 0.55 - latDist) / (SAFE_LAT_SEP + 0.55), 0, 1);
                  score -= (26 + 130 * overlap) * prox * clamp(0.45 + closing * 0.22, 0.45, 2.6);
                  if (gap < 14 && closing > 0.8) score -= 55 * overlap;
                }
                // 死胡同检查：超车侧剩余空间不足一车
                if (cLat > nb.oLat && (latOffMax - nb.maxOcc) < CAR_WIDTH + 0.72) score -= 520;
                else if (cLat < nb.oLat && (nb.minOcc + latOffMax) < CAR_WIDTH + 0.72) score -= 520;
              } else if (nb.sLon <= -CAR_LENGTH - 1.2 && nb.sLon > -55) {
                const rearGap = Math.max(0.2, -nb.sLon - CAR_LENGTH);
                const rearClosing = Math.max(0, nb.oSpeed - v) + 4.0;
                if (rearClosing > 1.2) {
                  const ttc = rearGap / rearClosing;
                  if (ttc < 2.2 && swept < SAFE_LAT_SEP) {
                    const urgency = clamp((2.2 - ttc) / 1.6, 0.2, 2.2);
                    const overlap = (SAFE_LAT_SEP - swept) / SAFE_LAT_SEP;
                    score -= 46 * urgency * overlap;
                  }
                }
              }
            }
            if (score > bestScore) { bestScore = score; bestLat = cLat; }
          }

          const targetOffset = bestLat - prefLatClamped;
          if (Math.abs(bestLat - prefLatClamped) > 0.7) {
            if (st.lockLat === null || Math.abs(bestLat - st.lockLat) > 0.8) {
              st.lockLat = bestLat;
              st.lockT = 1.3;
            }
          } else {
            st.lockLat = null;
          }
          const scanStep = clamp(targetOffset - st.latOffset, -TUNE.trafficLatSpeed * dt, TUNE.trafficLatSpeed * dt);
          st.latOffset += scanStep;
          st.latOffset = clamp(st.latOffset, -latOffMax - prefLatClamped, latOffMax - prefLatClamped);
        }
      }

      // 跟车限速 / 紧急制动：对前方纵向可能重叠的车辆保持安全跟车速度
      const pathLat = clamp(prefLatClamped + st.latOffset, -latOffMax, latOffMax);
      for (let k = 0; k < neighbors.length; k++) {
        const nb = neighbors[k];
        if (nb.sLon <= 0 || nb.sLon > 62) continue;
        const distToOcc = (lat) => lat < nb.minOcc ? (nb.minOcc - lat) : (lat > nb.maxOcc ? (lat - nb.maxOcc) : 0);
        const latOverlapNow = distToOcc(carLatCenter) < CAR_WIDTH + 0.75;
        const latOverlapPath = distToOcc(pathLat) < CAR_WIDTH + 0.95;
        if (!latOverlapNow && !latOverlapPath) continue;
        const gap = nb.sLon - CAR_LENGTH;
        const closing = v - nb.oSpeed;
        if (gap < 1.3 && closing > 0.4 && latOverlapNow) {
          trafficEmergency = true;
        }
        if (gap < 50) {
          const safeGap = Math.max(gap - 2.0, 0.2);
          const leadSpeed = Math.max(0, nb.oSpeed - (nb.o.braking ? 1.5 : 0));
          const capFollow = Math.sqrt(leadSpeed * leadSpeed + 2 * brakeCap * 0.72 * safeGap);
          if (capFollow < trafficSpeedCap) trafficSpeedCap = capFollow;
        }
      }
    }
  }
  if (!activeTraffic) {
    // 无交通交互：弯道赛道平滑回到纯净赛车线；直线赛道保持当前车道直行
    if (!b.isLinear) st.latOffset *= Math.max(0, 1 - dt * 4.5);
    st.lockLat = null;
    st.lockT = 0;
  }
  // 将横向避让偏移叠加到纯追踪目标点（并夹在沥青走廊内）
  let tgtX = tgt.x, tgtY = tgt.y;
  if (st.latOffset !== 0) {
    const latOffMax = Math.max(0.5, tgt.hw - TUNE.trafficMargin);
    const totalLat = clamp(tgt.lat + st.latOffset, -latOffMax, latOffMax);
    const shift = totalLat - tgt.lat;
    tgtX += tgt.nx * shift;
    tgtY += tgt.ny * shift;
  }

  let kCmd;
  if (TUNE.steerMode === 1) {
    // 纯追踪：瞄准赛车线上前方 look 米处的目标点
    const dxT = tgtX - car.x, dyT = tgtY - car.y;
    const distT = Math.max(1, Math.hypot(dxT, dyT));
    const alphaT = wrapAngle(Math.atan2(dyT, dxT) - car.angle + slip);
    const kPP = 2 * Math.sin(alphaT) / distT;
    kCmd = (1 - TUNE.ppFF) * kPP + TUNE.ppFF * kFF;
    if (TUNE.kappaAhead > 0) kCmd += sampleLine(b, advanceS(b, s, TUNE.kappaAhead)).k - kFF;
  } else {
    const kLead = TUNE.kappaAhead > 0 ? sampleLine(b, advanceS(b, s, TUNE.kappaAhead)).k : ref.k;
    const KH = TUNE.kHeading * 2 / look;
    const KE = TUNE.kLateral * 2 / (look * look);
    kCmd = kFF - KH * vhe - KE * eLat;
    if (kLead !== kFF) kCmd += (kLead - kFF);
  }
  kCmd = clamp(kCmd, -0.5, 0.5);

  // 横向可用抓地与横摆上限（跟 physics.js 摩擦圆/横坡同口径）
  const usedLong = clamp(Math.abs(car.accel || 0) / Math.max(1, brakeCap), 0, 1);
  const trailBite = car.braking && usedLong < 0.62
    ? 1 + 0.04 * Math.sin(clamp((usedLong - 0.10) / 0.52, 0, 1) * Math.PI)
    : 1;
  const bankCos = 1 / Math.sqrt(1 + ref.bank * ref.bank);
  const steerSign = kCmd >= 0 ? 1 : -1;
  const latMax0 = Math.max(latGrip * 0.5,
    latGrip * trailBite * Math.sqrt(Math.max(PHYS.frictionLatFloor, 1 - usedLong * usedLong)) * bankCos
      - steerSign * 9.81 * clamp(ref.bank, -0.28, 0.28));
  const omegaMax = yawLimit(car, v, latMax0, maxOmega);
  const omegaDes = clamp(v * kCmd, -omegaMax, omegaMax);

  // 横摆响应滞后补偿
  const yawResp = chassisFor(car).yawResponse || 30;
  const br = 1 - Math.exp(-dt * yawResp);
  const omegaTarget = clamp(omegaDes + TUNE.yawLead * ((1 - br) / Math.max(0.05, br)) * (omegaDes - (car.yawRate || 0)), -omegaMax, omegaMax);
  let steerCmdTarget = omegaMax > 1e-4 ? omegaTarget / omegaMax : 0;

  // 赛道边缘防出界护栏：靠近草地时向赛道内侧修正转向
  let duty = clamp(steerCmdTarget + clamp(sideGuard, -0.75, 0.75), -1, 1);
  if (sideReqNeg > 0) duty = Math.min(duty, -sideReqNeg);
  if (sideReqPos > 0) duty = Math.max(duty, sideReqPos);
  duty = clamp(duty, -1, 1);
  const latCenter = carLatCenter;
  const edgeExcess = Math.abs(latCenter) - (cenNow.hw - TUNE.edgeTrigger);
  if (edgeExcess > 0) {
    const pull = clamp(edgeExcess / TUNE.edgeBand, 0, 1) * TUNE.edgePull;
    duty = clamp(duty + (latCenter > 0 ? -pull : pull), -1, 1);
  }
  steerCmdTarget = duty;

  // 转向执行器滞后补偿
  const respRate = Math.max(20, (perf.steerRate ?? 11) * 2.45);
  const as = 1 - Math.exp(-dt * respRate);
  const steerInput = steerCmdTarget + TUNE.steerLead * ((1 - as) / Math.max(0.05, as)) * (steerCmdTarget - (car.steerCmd || 0));
  const steerOut = clamp(steerInput, -1, 1);
  out.steer = steerOut;
  out.left = steerOut < -0.05;
  out.right = steerOut > 0.05;

  // 2. 纵向：连续模拟量油门/刹车
  let vAllow = vCap[mHere] + (vCap[ref.m1] - vCap[mHere]) * ref.f;
  if (TUNE.edgeSlow > 0) {
    const ex = Math.abs(latCenter) - (cenNow.hw - TUNE.edgeTrigger);
    if (ex > 0) vAllow *= 1 - clamp(ex / TUNE.edgeBand, 0, 1) * TUNE.edgeSlow;
  }
  if (trafficEmergency) vAllow = 0;
  else if (trafficSpeedCap < vAllow) vAllow = trafficSpeedCap;
  const mNext = wrapIdx(b, mHere + 1);
  const mPrev = wrapIdx(b, mHere - 1);
  const slope = (vCap[mNext] - vCap[mPrev]) / (2 * b.uDS);
  let aFF = slope * v;
  aFF = clamp(aFF, -brakeCap, maxAccelAt(perf, v) + 3);
  const aDes = aFF + TUNE.kpSpeed * (vAllow - v);

  const aMax = Math.max(0.1, maxAccelAt(perf, v));
  let throttle = 0, brakeAnalog = 0;
  if (aDes > 0.04) {
    // 直道极速段直接全油门，避免模拟量油门在极速附近产生稳态误差
    throttle = vAllow >= speed.topSpeed - 0.05 ? 1 : clamp(aDes / aMax, 0.02, 1);
  } else if (aDes < -0.04) {
    let bWant = clamp(-aDes / brakeCap, 0, 1);
    // 摩擦圆：按实际横向需求（含转向修正）限制纵向制动力，保住横向抓地
    const aLatReq = v * v * Math.abs(kFF);
    const uMax = trafficEmergency ? 1 : brakeUMax(aLatReq, latGrip);
    brakeAnalog = Math.min(bWant, uMax);
  }

  // 液压建压 / 油门响应提前量
  if (brakeAnalog > 0) {
    const bp = car.brakePress || 0;
    const lead = brakeAnalog + TUNE.brakeLead * (brakeAnalog - bp);
    brakeAnalog = clamp(lead, 0, 1);
    if (brakeAnalog < 0.004) brakeAnalog = 0;
  }
  if (throttle > 0) {
    const tp = car.throttlePress || 0;
    throttle = clamp(throttle + TUNE.throttleLead * (throttle - tp), 0.01, 1);
  }

  out.brakeAnalog = brakeAnalog;
  out.throttle = throttle;
  // 同时给出离散刹车档位：完赛巡航（finishedCarInput）只认 out.brake
  out.brake = brakeAnalog > 0.6 ? 2 : (brakeAnalog > 0.12 ? 1 : 0);
  out.up = brakeAnalog <= 0 && throttle > 0.01;

  out.targetX = ref.x;
  out.targetY = ref.y;
  out.targetSpeed = vAllow;
  st.frame++;
}
