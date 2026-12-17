import { PHYS } from "../config.js";
import { meanBrakeDecel, plannedDecel } from "../car/braking.js";
import { N, cumDist, grade, isLinear, LAP_LENGTH } from "../track/geometry.js";

// 分档驾驶算法共享的制动前瞻。逐点计算正常入弯和紧急制动两条速度上限。
// 车速用 m/s，距离用米，坡度为 dh/ds。每帧重算，抽头后立即恢复干净气流的刹车点。
export class BrakePlan {
  constructor(perf, speed, slipstream, limit, slope = 0) {
    this.perf = perf;
    this.speed = speed;
    this.slipstream = slipstream;
    this.grade = slope;
    this.current = plannedDecel(perf, speed, slipstream);
    this.normal = this.emergency = limit;
    this.demand = 0;
    // 方程式留余量给建压、转向和纠偏，重车沿用轻刹包络。
    this.formula = !perf.chassis;
    this.use = this.formula ? 0.8 : PHYS.lightBrakeFactor;
    this.stopDistance = speed * speed / (2 * this.decelTo(0));
  }

  decelTo(target, grade = this.grade) {
    const a = this.formula && target < this.speed
      ? meanBrakeDecel(this.perf, this.speed, target, this.slipstream)
      : this.current;
    return Math.max(a * 0.45, a + 9.81 * grade);
  }

  // 弯道采样通常比直道密，必须使用实际里程，不能用点数乘全圈平均间距。
  scan(car, capAt, range = Math.min(this.stopDistance / this.use + 80, Math.max(320, this.stopDistance + 80))) {
    const i = car.nearIdx;
    const start = car.trackS ?? cumDist[i];
    for (let step = 1; step < N; step++) {
      if (isLinear && i + step >= N) break;
      const j = (i + step) % N;
      let d = cumDist[j] - start;
      if (!isLinear && d < 0) d += LAP_LENGTH;
      if (d > range) break;
      if (d > 0) this.consider(capAt(j, d), d, (this.grade + (grade[j] || 0)) * 0.5);
    }
  }

  consider(cap, distance, grade = this.grade) {
    if (cap >= this.speed && cap >= this.emergency && cap >= this.normal) return;
    const dv2 = 2 * distance * this.decelTo(cap, grade);
    const cap2 = cap * cap;
    this.demand = Math.max(this.demand, (this.speed * this.speed - cap2) / (dv2 * this.use));
    this.normal = Math.min(this.normal, Math.sqrt(cap2 + dv2 * this.use));
    this.emergency = Math.min(this.emergency, Math.sqrt(cap2 + dv2 * 0.98));
  }
}
