import { PHYS } from "../config.js";

// 单位质量的等效阻力，单位 m/s²。只有气动部分能从尾流获益。
function resistance(v, slipstream) {
  return PHYS.formulaDrag * v * v * (1 / PHYS.formulaAeroShare - slipstream);
}

// 草地只限制轮胎能传给地面的力，气动阻力不受轮胎附着系数影响。
export function aeroDecel(perf, v, slipstream = 0) {
  if (perf.powerKW == null) return resistance(v, slipstream);
  const top = perf.naturalVmax ?? perf.maxSpeed?.[0] ?? PHYS.maxSpeed[0];
  const k = perf.powerKW * 1000 / (perf.massKg ?? 2200) / top ** 3;
  return k * v * v * (1 - slipstream);
}

// 速度表按最强尾流预留直道余量，仍由弯道抓地和刹车距离约束。
// 平衡点满足 P/m = v · 阻力。实际速度由逐步积分决定，抽头时无需改写速度。
export function planningTopSpeed(perf) {
  const top = (perf.maxSpeed ?? PHYS.maxSpeed)[0];
  if (perf.powerKW != null) return top;
  return top / Math.cbrt(1 - PHYS.formulaAeroShare * PHYS.maxSlipstream);
}

function curveAccel(perf, v) {
  const curve = PHYS.accelCurve;
  const mult = perf.accelMult ?? 1;
  for (let i = 1; i < curve.length; i++) {
    const [v1, a1] = curve[i];
    if (v <= v1) {
      const [v0, a0] = curve[i - 1];
      return mult * (a0 + (a1 - a0) * (v - v0) / (v1 - v0));
    }
  }
  return mult * curve[curve.length - 1][1] * (perf.highSpeedAccel ?? 1);
}

// 平路驱动加速度。调校的极速决定单位质量轮上功率，油门只作用于驱动力。
export function driveAccel(perf = {}, v = 0, slipstream = 0, throttle = 1) {
  const top = (perf.maxSpeed ?? PHYS.maxSpeed)[0];
  if (perf.powerKW != null) {
    // 电车和越野车沿用功率、起步抓地和独立的电子限速。
    const power = perf.powerKW * 1000 / (perf.massKg ?? 2200);
    const a = power / Math.max(v, 2) - aeroDecel(perf, v, slipstream);
    return Math.max(0, Math.min(a, perf.launchAccel ?? 14)) * throttle;
  }
  // 原曲线已含风阻，先还原轮上驱动力，再取功率上限，避免重复扣风阻。
  const power = resistance(top, 0) * top;
  const drive = Math.min(curveAccel(perf, v) + resistance(v, 0), power / Math.max(v, 1));
  return drive * throttle - resistance(v, slipstream);
}

export function coastDecel(perf, v, slipstream = 0) {
  const coast = PHYS.coastDecel + v * PHYS.coastDrag * (1 - slipstream);
  // 高速松油仍承受风阻，低速沿用引擎制动。
  return perf.powerKW == null ? Math.max(coast, resistance(v, slipstream)) : coast;
}
