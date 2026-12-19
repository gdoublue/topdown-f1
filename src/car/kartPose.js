// 单位为米。按站立身高分配腿、躯干和头颈的长度，再绕髋关节摆到座椅上。
// 坐垫上表面为基准，帽冠不计入身高。车头为 +X，+Y 向上，+Z 向右。
const height = 1.75;
const ankleHeight = .04 * height, shin = .245 * height, thigh = .245 * height;
const torso = .288 * height, neckToHead = .12 * height, crown = .062 * height;
const floor = .127, seatTop = .19, recline = 15 * Math.PI / 180;
const hip = [-.22, seatTop + .05 * height, .058 * height];
const waist = [hip[0] - .027, hip[1] + .097, 0];
const shoulder = [hip[0] - torso * Math.sin(recline), hip[1] + torso * Math.cos(recline), .093 * height];
const head = [shoulder[0] + .039, shoulder[1] + neckToHead, 0];
const eye = [head[0] + .097, head[1] - .017, 0];

// 膝盖微屈，脚跟落在底板上，沿前后方向求出膝盖和脚踝的位置。
function forward(a, y, z, length) {
  const dx = Math.sqrt(length ** 2 - (a[1] - y) ** 2 - (a[2] - z) ** 2);
  return [a[0] + dx, y, z];
}
const knee = forward(hip, seatTop + .172, .119, thigh);
const ankle = forward(knee, floor + ankleHeight, .113, shin);
const boot = [ankle[0] + .044, ankle[1] - .003, ankle[2]];

// 入弯往内侧压肩。停车打轮仅微微探身，行驶时按实际横向 G 值增加幅度。
// 转角限制横向载荷的贡献，避免回正、反打时上一弯的余量带动身体突然换边。
export function kartLeanTarget(turn, speed, gLat) {
  const moving = Math.min(1, Math.abs(speed) / 10);
  const load = Math.min(1, Math.abs(turn) * 1.35, Math.abs(gLat || 0) / 2.1);
  return turn * (.04 + .108 * moving) + Math.sign(turn) * .18 * moving * load;
}

// 加速时后仰（绕 +Z），减速时前倾。座椅限制后仰，前倾由双臂支撑。
// 远端和回放不传纵向 G 值，已有的速度差分 accel 单位为 m/s²。
export function kartPitchTarget(car) {
  const g = car.isRemote || car.gLon == null ? (car.accel || 0) / 9.81 : car.gLon;
  return Math.max(-.195, Math.min(.098, g * .08));
}

export const KART_POSE = {
  height, ankleHeight, crown, floor, seatTop, recline, hip, waist, shoulder, head, eye, knee, ankle,
  boot, bootTilt: .34, bootRadius: .119,
  upperArm: .186 * height, forearm: .148 * height,
  wheel: [hip[0] + .379, seatTop + .431, 0], wheelTilt: -.39, grip: .155,
};
