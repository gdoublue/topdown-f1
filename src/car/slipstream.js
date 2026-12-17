import { CAR_LENGTH, CAR_WIDTH } from "./contact.js";
import { PHYS } from "../config.js";
import { isLinear, LAP_LENGTH } from "../track/geometry.js";
import { clamp } from "../utils.js";

// 玩法标定。距离按车头到前车车尾的净空计，减阻比例直接供纵向物理和仪表使用。
const RANGE = 70;
const MIN_SPEED = 25;  // 90 km/h
const MIN_ALIGNMENT = Math.cos(15 * Math.PI / 180);

function smooth(t) {
  t = clamp(t, 0, 1);
  return t * t * (3 - 2 * t);
}

function eligible(car) {
  return car.speed > MIN_SPEED && !car.finished && !car.retired && !car.ghostHidden
    && (car.netAge ?? 0) <= 120 && !car.pit && (car.surf ?? 0) === 0;
}

function reductionBehind(car, lead) {
  const dx = lead.x - car.x, dy = lead.y - car.y;
  if (dx * dx + dy * dy > (RANGE + CAR_LENGTH + 1) ** 2) return 0;
  // 按前车行进方向投影，换线时车尾形成的窄带会随之转动。
  const heading = lead.angle - (lead.slipAngle || 0);
  const alignment = Math.cos(car.angle - (car.slipAngle || 0) - heading);
  if (alignment <= MIN_ALIGNMENT) return 0;
  const fx = Math.cos(heading), fy = Math.sin(heading);
  const forward = dx * fx + dy * fy;
  const gap = forward - CAR_LENGTH;
  if (gap <= 0 || gap >= RANGE) return 0;
  const offset = Math.abs(dx * fy - dy * fx);
  const width = CAR_WIDTH + gap * 0.01;
  if (offset >= width) return 0;

  // 排除立交、发夹弯相邻路段及逆行。跨起终点线仍可跟车，容纳联机插值的里程差。
  if (car.trackS != null && lead.trackS != null) {
    let ds = lead.trackS - car.trackS;
    if (!isLinear && ds < -LAP_LENGTH / 2) ds += LAP_LENGTH;
    if (ds <= 0 || Math.abs(ds - forward) > 18) return 0;
  }

  const speed = smooth((Math.min(car.speed, lead.speed) - MIN_SPEED) / 30);
  // 最后两米收掉收益，避免贴着保险杠持续顶推。
  return PHYS.maxSlipstream * speed * smooth(gap / 2) * smooth(1 - gap / RANGE)
    * smooth(1 - offset / width) * smooth((alignment - MIN_ALIGNMENT) / (1 - MIN_ALIGNMENT));
}

// 整场先取同一时刻的车位再逐车积分。多股尾流只取最强一股，驶出后不保留额外推力。
export function updateSlipstreams(cars, dt) {
  const rise = -Math.expm1(-dt / 0.22);
  for (const car of cars) {
    let target = 0;
    if (eligible(car)) {
      for (const lead of cars) {
        if (lead === car || !eligible(lead)) continue;
        const reduction = reductionBehind(car, lead);
        if (reduction > target) target = reduction;
      }
    }
    const prev = car.slipstream || 0;
    car.slipstream = target > prev ? prev + (target - prev) * rise : target;
  }
}
