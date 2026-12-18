import { clamp } from "../utils.js";
import { chassisFor, FORMULA } from "./handling.js";
import { crashImpulse, planarVelocity } from "./crash.js";

export const CAR_LENGTH = 5.6;
export const CAR_WIDTH = 2;

export function footprint(car) {
  const body = chassisFor(car);
  return {
    fx: Math.cos(car.angle), fy: Math.sin(car.angle),
    length: body === FORMULA ? CAR_LENGTH / 2 : body.wheelbase / 2 + 0.97,
    width: Math.max(body.frontZ + body.frontW / 2, body.rearZ + body.rearW / 2),
  };
}

export function radius(box, nx, ny) {
  return Math.abs(box.fx * nx + box.fy * ny) * box.length +
    Math.abs(box.fx * ny - box.fy * nx) * box.width;
}

// 接触点的瞬时速度。跟车的绝对车速很高时，轻轻碰一下仍然只应有轻响。
function velocity(car, x, y) {
  const { vx, vy } = planarVelocity(car);
  const yaw = car.crash?.spin ?? ((car.yawRate || 0) + (car.contactYaw || 0));
  return {
    x: vx - yaw * (y - car.y),
    y: vy + yaw * (x - car.x),
  };
}

// 法线从 A 指向 B 或墙面。碰前记录法向闭合与切向滑动，供冲量、声音、粒子复用。
export function contactAt(a, b, x, y, nx, ny, material) {
  const va = velocity(a, x, y), vb = b ? velocity(b, x, y) : { x: 0, y: 0 };
  const dx = va.x - vb.x, dy = va.y - vb.y;
  const closing = Math.max(0, dx * nx + dy * ny);
  const slip = Math.abs(dy * nx - dx * ny);
  // 墙面吸收法向动量，碎屑只能沿墙飞出或弹回场内。
  const absorbed = b ? 0 : closing;
  return { x, y, nx, ny, closing, slip, material,
    vx: (va.x + vb.x - absorbed * nx) / 2, vy: (va.y + vb.y - absorbed * ny) / 2 };
}

// 两个有朝向的车身用四个分离轴检测。相交时沿最浅的轴推出，斜擦不会纵向拖车。
export function carContact(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (dx * dx + dy * dy > 40) return null;
  const A = footprint(a), B = footprint(b);
  let depth = Infinity, nx, ny, longitudinal;
  for (const box of [A, B]) {
    for (const forward of [true, false]) {
      const u = forward ? box.fx : -box.fy, v = forward ? box.fy : box.fx;
      const distance = dx * u + dy * v;
      const penetration = radius(A, u, v) + radius(B, u, v) - Math.abs(distance);
      if (penetration <= 0) return null;
      if (penetration >= depth) continue;
      depth = penetration;
      const sign = distance < 0 ? -1 : 1;
      nx = sign * u;
      ny = sign * v;
      longitudinal = forward;
    }
  }
  // 切向取两投影重合部分的中点，偏置追尾时接触点会随重合位置移动。
  const ta = radius(A, -ny, nx), tb = radius(B, -ny, nx);
  const d = dy * nx - dx * ny;
  const t = (Math.max(-ta, d - tb) + Math.min(ta, d + tb)) / 2;
  const n = radius(A, nx, ny) - depth / 2;
  const hit = contactAt(a, b, a.x + nx * n - ny * t, a.y + ny * n + nx * t, nx, ny, "car");
  hit.depth = depth;
  // 同向追尾保留防顶推规则。迎面和交叉碰撞按各自向接触面驶入的速度处理。
  hit.rear = !a.crash && !b.crash && longitudinal && A.fx * B.fx + A.fy * B.fy > 0.75
    ? (A.fx * nx + A.fy * ny > 0 ? 1 : -1) : 0;
  return hit;
}

// 冲量投影到车身纵横轴，偏心撞击产生短暂横摆。保留车轮抓地和转向系统的恢复力。
function impulse(car, hit, magnitude) {
  if (crashImpulse(car, hit, magnitude)) return;
  const ca = Math.cos(car.angle), sa = Math.sin(car.angle);
  const along = magnitude * (ca * hit.nx + sa * hit.ny);
  const side = magnitude * (ca * hit.ny - sa * hit.nx);
  const speed = car.speed;
  // 碰撞不能给车沿行驶方向加速，也不把静止车弹入倒挡。
  const loss = Math.max(0, Math.sign(speed) * along);
  const friction = Math.min(hit.slip * 0.10, Math.abs(magnitude) * 0.12);
  car.speed = Math.sign(speed) * Math.max(0, Math.abs(speed) - loss - friction);
  car.slideV = clamp((car.slideV || 0) - side, -5, 5);
  const arm = (hit.x - car.x) * hit.ny - (hit.y - car.y) * hit.nx;
  // I/m 约为 3 m²。碰撞引起的横摆独立于方向盘限幅，随后由轮胎抓地衰减。
  const change = -arm * magnitude / (3 + arm * arm);
  car.contactYaw = clamp((car.contactYaw || 0) + change, -2.5, 2.5);
}

export function applyCarContact(a, b, hit, localOnly = false) {
  if (hit.closing <= 0) return;
  if (hit.rear) {
    const rear = hit.rear > 0 ? a : b, front = hit.rear > 0 ? b : a;
    // 倒车时由前方车辆承担追尾损失。相向行驶时则继续按迎面碰撞处理。
    if (front.speed >= 0 || rear.speed <= 0) {
      const striker = front.speed < 0 ? front : rear;
      if (localOnly && striker !== a) return;
      const diff = Math.max(0, rear.speed - front.speed);
      const loss = Math.min(diff, hit.closing) * 0.78;
      if (!crashImpulse(striker, hit, striker === a ? loss : -loss)) striker.speed -= Math.sign(striker.speed) * loss;
      return;
    }
  }
  // 分摊法向冲量，接近静止的车不会因原位重叠反复扣速。
  const j = (hit.closing >= 30 || a.crash || b.crash ? 0.5 : 0.54) * hit.closing;
  impulse(a, hit, j);
  if (!localOnly) impulse(b, hit, -j);
}

export function applyWallContact(car, hit) {
  if (hit.closing <= 0) return;
  const bounce = hit.material === "padding" ? 0.12 : 0.045;
  impulse(car, hit, hit.closing * (1 + bounce));
  car.slipAngle = 0;
}
