import { astraPlan, sample } from "./astraLine.js";

const ref = {};

// 同一份限速供仪表和近处箭头使用。只读取 Astra 规划，不调用自动驾驶控制器。
export function trainingCue(car) {
  const plan = astraPlan(car);
  const speed = Math.max(0, car.speed);
  const { limit } = sample(plan, car.trackS, ref);
  // 提前约 0.65 秒提示收油，取区间最低值以免越过短弯的弯心。
  let ahead = limit;
  for (let d = 3; d <= speed * 0.65; d += 3) {
    ahead = Math.min(ahead, sample(plan, car.trackS + d, ref).limit);
  }
  const state = speed > limit ? "brake" : speed > ahead ? "lift" : "follow";
  return { plan, speed, limit, ahead, state };
}
