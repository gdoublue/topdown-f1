// 3D 跟车镜头。机位共用车身坐标系，2D 相机提供手动缩放和小地图视野框。
import * as THREE from "three";
import { cam } from "../game/camera.js";
import { impactMotion } from "../game/impacts.js";
import { clamp } from "../utils.js";
import { pitLane, terrainAt } from "../track/geometry.js";
import { sampleGroundMeshY } from "./track/props.js";

export const CAMERA_MODES = [
  { id: "chase", label: "追尾视角", short: "追尾", dist: 13.5, height: 5.4, look: 11, fov: 60 },
  { id: "close", label: "低机位追车", short: "近景", dist: 7.6, height: 2.05, look: 5, fov: 49 },
  { id: "first", label: "第一人称视角", short: "车手", look: 28, fov: 56 },
  { id: "far",   label: "转播远景", short: "远景", dist: 25,   height: 11.5, look: 7,  fov: 54 },
  { id: "top",   label: "俯瞰视角", short: "俯瞰", dist: 0,    height: 148,  look: 2,  fov: 50 },
];
let modeIdx = 0;
export function getCamera3DId() {
  return CAMERA_MODES[modeIdx].id;
}
// 第一人称过渡权重（0=车外机位，1=座舱内），渲染层据此隐藏遮挡视线的自身车体
export function getFirstPersonBlend() {
  return _rig ? (_rig.firstW || 0) : 0;
}

// 俯瞰机位俯视角度（40°~90°，90° = 几乎垂直向下）：玩家在 VIEW 面板自选。
// 固定轨道半径，按角度解算高度与后撤距离 —— 拖到 90° 就是垂直俯视，40° 接近高空追尾。
const TOP_ORBIT_DIST = 78;
const TOP_PITCH_MIN = 40;
const TOP_PITCH_MAX = 90;
let topPitchDeg = TOP_PITCH_MAX;
const TOP_YAW_MAX = 180;
let topYawDeg = 0;

export function setTopPitchDeg(v) {
  const n = Number(v);
  const next = clamp(Number.isFinite(n) ? n : TOP_PITCH_MAX, TOP_PITCH_MIN, TOP_PITCH_MAX);
  topPitchDeg = next;
  return topPitchDeg;
}

export function getTopPitchDeg() {
  return topPitchDeg;
}

export function setTopYawDeg(v) {
  const n = Number(v);
  const next = clamp(Number.isFinite(n) ? n : 0, -TOP_YAW_MAX, TOP_YAW_MAX);
  topYawDeg = next;
  return topYawDeg;
}

export function getTopYawDeg() {
  return topYawDeg;
}

// 俯瞰机位按当前俯视角度换算实际机位参数；其余机位原样返回
function modeSpec(m) {
  if (m.id !== "top") return m;
  const p = (topPitchDeg * Math.PI) / 180;
  const back = TOP_ORBIT_DIST * Math.cos(p);     // 水平后撤距离：越接近垂直越小
  return {
    ...m,
    dist: back,
    height: TOP_ORBIT_DIST * Math.sin(p),        // 高度：90° 时等于轨道半径
    // 注视点随俯视角度前移：只后退不改注视点时，90° 与 40° 都是"正俯视的一小块路面"，
    // 画面几乎没有差别（玩家会以为滑杆失效）。前移后低角度能把前方赛道/地平线带进画面，
    // 90° 垂直俯视 → 40° 高空斜视的过渡一眼可辨。
    look: m.look + back * 0.2,
  };
}

// 机位始终以车身为原点。轨道仰角决定相机在哪，俯角决定车在画面里的位置。
// 对距离取对数，近景与高空机位之间按比例缩放，避免变焦全挤在靠近车身的一端。
const PIVOT_HEIGHT = 0.6;
const _pos = new THREE.Vector3();
const _look = new THREE.Vector3();
let _heading = 0, _surge = 0, _apexShift = 0;
let _focusCar = null, _lastX = 0, _lastY = 0;
let camera3D = null;

// 车身坐标为 +X 向前、+Y 向上、+Z 向右。眼点稍高于面罩中线，以看清前轮内缘。
const eyeOffset = new THREE.Vector3();
const eyeForward = new THREE.Vector3();
const eyeUp = new THREE.Vector3();
const eyeRotation = new THREE.Quaternion();
const eyeEuler = new THREE.Euler(0, 0, 0, "YXZ");
const ENTRY_HEIGHT = 1.32;
const LOOK_DOWN = 5 * Math.PI / 180;

function driverPose(car, body, pan, dip) {
  if (car.livery === "su7ultra") eyeOffset.set(0.18, 1.14, 0);
  else if (car.livery === "yangwang") eyeOffset.set(0.10, 1.04, 0);
  else if (car.livery === "offroad") eyeOffset.set(0.62, 1.24, 0);
  else eyeOffset.set(0.36, 0.812, 0);

  if (body) {
    // 与前轮、单体壳使用相同的四轮采样和悬挂姿态。只更新车身到根节点的链路。
    body.updateWorldMatrix(true, false);
    eyeOffset.applyMatrix4(body.matrixWorld);
    eyeRotation.setFromRotationMatrix(body.matrixWorld);
  } else {
    eyeEuler.set(-Math.atan(car.roadRoll || 0), -car.angle, Math.atan(car.roadPitch || 0));
    eyeRotation.setFromEuler(eyeEuler);
    eyeOffset.applyQuaternion(eyeRotation);
    eyeOffset.x += car.x;
    eyeOffset.y += car.visY ?? car.roadY ?? 0;
    eyeOffset.z += car.y;
  }
  eyeUp.set(0, 1, 0).applyQuaternion(eyeRotation);
  eyeForward.set(Math.cos(pan), -Math.tan(dip), Math.sin(pan)).normalize().applyQuaternion(eyeRotation);
}

function rigOf(spec, car) {
  const close = spec.id === "close", chase = spec.id === "chase", first = spec.id === "first";
  const zoom = clamp(cam.zoomScale || 1, 0.4, 3);
  const s = 1 / Math.pow(zoom, 0.75);
  const phone = chase && typeof document !== "undefined" &&
    (document.body.classList.contains("is-mobile") || window.innerWidth <= 960);
  const zoomMul = close ? clamp(s, 0.84, 1.25) : s;
  const speed = Math.abs(car.speed || 0);
  const boost = 9.5 * Math.min(1, speed / 95) + clamp((car.gLon || 0) * 1.15, -2.8, 2.2);
  // 先收拢到座舱上方，再沿车身移到眼点。负后撤在极坐标插值时会绕过车头。
  if (first) {
    const narrow = clamp(1.65 - camera3D.aspect, 0, 0.9);
    const wide = clamp(camera3D.aspect - 1.8, 0, 0.55);
    // 宽屏限制边缘拉伸。手动缩放只改变视角，不把眼点推进方向盘。
    const fov = spec.fov + 17 * narrow - 6 * wide + 1.6 * Math.min(1, speed / 95);
    return {
      logRadius: Math.log(ENTRY_HEIGHT - PIVOT_HEIGHT),
      elevation: Math.PI / 2, pitch: LOOK_DOWN, aimDistance: spec.look,
      fov: fov * clamp(zoom ** -0.22, 0.88, 1.16),
      yawDeg: 0, zoomMul: 1, chaseW: 0, closeW: 0, topW: 0, firstW: 1,
    };
  }
  // 保留原先高速时追尾、远景拉远的构图。直接按车速给出后撤距离，
  // 避免用两次世界坐标滞后来制造距离，帧率变化或切换机位也不会把车甩出画面。
  const trail = Math.min(speed, 105) * (chase ? 0.08 : spec.id === "far" ? 0.125 : 0);
  const dist = spec.dist * (phone ? 0.65 : 1) * zoomMul + trail;
  const height = close ? spec.height : spec.height * (phone ? 0.70 : 1) * s;
  const forward = dist + spec.look * (close ? 1 : s) - trail * 0.35;
  const down = height - (close ? 1.35 : 1.1);
  return {
    logRadius: Math.log(Math.hypot(dist, height - PIVOT_HEIGHT)),
    elevation: Math.atan2(height - PIVOT_HEIGHT, dist),
    pitch: Math.atan2(down, forward),
    aimDistance: Math.hypot(forward, down),
    fov: spec.fov + (chase || close ? boost : 0),
    yawDeg: spec.id === "top" ? topYawDeg : 0,
    zoomMul,
    chaseW: chase || close ? 1 : 0,
    closeW: close ? 1 : 0,
    topW: spec.id === "top" ? 1 : 0,
    firstW: 0,
  };
}

// 三个串联的一阶阻尼器的精确时间步进。只平滑相对机位，赛车位移每帧全量跟随。
// 当前值和速度会自然延续到下一次按键，收尾也不需要切回另一套跟随算法。
let _stage1, _stage2, _rig;
function followRig(target, dt, snap) {
  if (snap) {
    _stage1 = { ...target };
    _stage2 = { ...target };
    _rig = target;
    return _rig;
  }
  const t = dt * 12, decay = Math.exp(-t); // 约 0.52 秒完成 95%，0.70 秒完成 99%
  for (const key in target) {
    const goal = target[key];
    const a = _stage1[key] - goal, b = _stage2[key] - goal, c = _rig[key] - goal;
    _stage1[key] = goal + decay * a;
    _stage2[key] = goal + decay * (b + t * a);
    _rig[key] = goal + decay * (c + t * (b + t * a * 0.5));
  }
  return _rig;
}

// 左右看车：Q / E 按住时镜头绕车左右偏转，松开后平滑回正
const LOOK_YAW_MAX = 78;
let _lookLeft = false;
let _lookRight = false;
let _lookYaw = 0;          // 当前平滑后的偏航角（度，+右 / -左）
let _lookYawTarget = 0;

export function setLookLeft(on) {
  _lookLeft = !!on;
}
export function setLookRight(on) {
  _lookRight = !!on;
}
export function resetLookDirection() {
  _lookLeft = false;
  _lookRight = false;
}

export function init3DCamera(camObj) {
  camera3D = camObj;
  _focusCar = null;
  _lookYaw = _lookYawTarget = 0;
  resetLookDirection();
}

function shortestArc(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function cycleCameraMode() {
  modeIdx = (modeIdx + 1) % CAMERA_MODES.length;
  return CAMERA_MODES[modeIdx].label;
}

export function getCamera3DLabel() {
  return CAMERA_MODES[modeIdx].label;
}

// 直接切到指定机位（电脑端 VIEW 面板的固定机位按钮 / 移动端视角循环均可用）
export function setCameraModeById(id) {
  const i = CAMERA_MODES.findIndex(m => m.id === id);
  if (i >= 0) modeIdx = i;
  return CAMERA_MODES[modeIdx].label;
}

// 直接切到俯瞰机位（保留旧导出，内部复用 setCameraModeById）
export function useTopCameraMode() {
  return setCameraModeById("top");
}

// 焦点车切换 / 重开 / 跨场复位时直接切到新车，避免沿赛道飞过。
export function snapCamera3D(car) {
  _focusCar = car;
  _lastX = car.x;
  _lastY = car.y;
  _heading = car.angle;
  _surge = 0;
  _apexShift = 0;
  _rig = null;
}

// dt 是比赛推进量。按键、缩放和左右看使用屏幕帧间隔，不会随观战倍速加速。
export function update3DCamera(car, dt, viewDt = dt, body = null) {
  if (!camera3D) return;
  if (car !== _focusCar || Math.hypot(car.x - _lastX, car.y - _lastY) > 60) snapCamera3D(car);
  _lastX = car.x;
  _lastY = car.y;

  const spec = modeSpec(CAMERA_MODES[modeIdx]);
  const step = clamp(viewDt, 0, 0.05);
  const rig = followRig(rigOf(spec, car), step, !_rig);
  const { chaseW, closeW, firstW } = rig;

  // 最短弧跟随车头，侧滑时混合部分速度方向；第一人称时快速锁到车头保持座舱刚性。
  const targetHeading = car.angle - (car.slipAngle || 0) * 0.62 * chaseW;
  _heading += shortestArc(targetHeading - _heading)
    * (1 - Math.exp(-dt * (6.5 + 0.7 * chaseW + 60 * firstW)));

  // Q / E 使用独立的快速阻尼，松开和中途反向都保留角速度。
  const goalYaw = (Number(_lookRight) - Number(_lookLeft)) * LOOK_YAW_MAX;
  const t = step * 21, decay = Math.exp(-t);
  const delta = _lookYawTarget - goalYaw;
  _lookYawTarget = goalYaw + decay * delta;
  _lookYaw = goalYaw + decay * (_lookYaw - goalYaw + t * delta);
  const viewHeading = _heading + (rig.yawDeg + _lookYaw) * Math.PI / 180;
  const hx = Math.cos(viewHeading), hz = Math.sin(viewHeading);

  // 制动前倾、加速后拉及弯心前瞻随比赛时间推进。
  const surgeTarget = clamp((car.gLon || 0) * 0.24, -0.85, 0.55) * chaseW;
  _surge += (surgeTarget - _surge) * (1 - Math.exp(-dt * 6.5));
  const yawSign = Math.sign(car.yawRate || car.steer || 0);
  const apexTarget = yawSign * clamp((car.gLat || 0) * 0.22, 0, 0.95) * chaseW;
  _apexShift += (apexTarget - _apexShift) * (1 - Math.exp(-dt * 5));

  const roadY = car.visY ?? car.roadY ?? 0;
  const roadPitch = car.roadPitch || 0;
  const rise = roadPitch * closeW;
  const radius = Math.exp(rig.logRadius);
  const back = radius * Math.cos(rig.elevation);
  const dist = back + _surge * rig.zoomMul;
  const height = PIVOT_HEIGHT + radius * Math.sin(rig.elevation);
  const fwdAim = Math.cos(rig.pitch) * rig.aimDistance;
  const ahead = fwdAim - back;
  const aimY = height - Math.sin(rig.pitch) * rig.aimDistance;
  _pos.set(car.x - hx * dist, roadY + height - rise * dist, car.y - hz * dist);
  _look.set(car.x + hx * ahead - hz * _apexShift, roadY + aimY + rise * ahead,
    car.y + hz * ahead + hx * _apexShift);
  camera3D.up.set(0, 1, 0);
  const inside = THREE.MathUtils.smoothstep(firstW, 0.38, 1);
  if (inside > 0) {
    const pan = _lookYaw * Math.PI / 180;
    driverPose(car, body, pan, LOOK_DOWN * (0.5 + 0.5 * Math.cos(pan)));
    // 旋转视线，不让眼点绕车身公转。平滑接入横坡、纵坡以及制动俯仰。
    _pos.x += (eyeOffset.x - car.x) * inside;
    _pos.y += (eyeOffset.y - roadY - ENTRY_HEIGHT) * inside;
    _pos.z += (eyeOffset.z - car.y) * inside;
    eyeForward.multiplyScalar(rig.aimDistance).add(_pos);
    _look.lerp(eyeForward, inside);
    camera3D.up.lerp(eyeUp, inside).normalize();
  }
  // 在低矮卷帘门外收短跟车距离，保持视线从门洞穿过，倒车沿用车头方向。
  const facing = car.pit && pitLane
    ? (Math.sin(car.angle)*pitLane.tx-Math.cos(car.angle)*pitLane.ty)*pitLane.side : 0;
  const docking = car.pit?.zone === "apron" || car.pit?.zone === "garage"
    || (car.pit?.zone === "lane" && Math.abs(facing)>0.24);
  if (docking) {
    // 摄像机不退到指挥台内部。空间不足时抬高机位，倒入车库则从门外看车头。
    const sign = facing < -0.24 ? -1 : 1;
    const fx = Math.cos(car.angle)*sign, fz = Math.sin(car.angle)*sign;
    const reach = 8.3 - 1.6 * closeW;
    const clear = (car.pit.v-pitLane.wall-3.15)/Math.max(0.05,Math.abs(facing));
    const dist = clamp(clear,0.8,reach);
    const height = (2.75 - 0.9 * closeW) + (reach-dist)*0.83;
    const weight = 1 - inside;
    _pos.lerp(eyeOffset.set(car.x-fx*dist,roadY+height-sign*roadPitch*dist,car.y-fz*dist), weight);
    const look = 1.4*dist/reach - (reach-dist)*0.32;
    _look.lerp(eyeForward.set(car.x+fx*look,roadY+0.86,car.y+fz*look), weight);
  }
  const gFloor = sampleGroundMeshY(_pos.x, _pos.z);
  const tFloor = terrainAt && !car.pit ? terrainAt(_pos.x, _pos.z) : -Infinity;
  const camFloor = Math.max(gFloor, tFloor) + 1.2 - 0.95 * firstW;
  _pos.y = Math.max(_pos.y, roadY + 1.15 - 0.6 * firstW, camFloor);

  // 草地、重刹锁胎与压路肩的高频微震
  const spd = Math.abs(car.speed || 0);
  const shakeW = chaseW + 0.55 * firstW;
  const lockVib = (car.lockShake || 0) * 0.28 * shakeW;
  const kerbVib = (car.surf === 1 && spd > 18) ? 0.14 * Math.min(1, spd / 55) * shakeW : 0;
  const totalShake = ((car.shake > 0.2 ? car.shake : 0) + lockVib + kerbVib) * (1 - 0.85 * inside);
  if (totalShake > 0.04) {
    camera3D.position.set(
      _pos.x + (Math.random() - 0.5) * totalShake * 0.11,
      _pos.y + (Math.random() - 0.5) * totalShake * 0.055,
      _pos.z + (Math.random() - 0.5) * totalShake * 0.11
    );
  } else {
    camera3D.position.copy(_pos);
  }
  const pulse = chaseW > 0.001 && impactMotion(car);
  if (pulse) {
    camera3D.position.x += pulse.x * 0.22 * chaseW;
    camera3D.position.z += pulse.y * 0.22 * chaseW;
    camera3D.position.y += pulse.amplitude * 0.085 * chaseW;
  }
  camera3D.lookAt(_look);

  // 机位、视角和速度感共用同一过渡进度，避免机位到达后视野再单独收缩。
  const fov = docking ? 57 + (rig.fov - 57) * inside : rig.fov;
  const near = 0.3 - 0.22 * inside;
  if (Math.abs(fov - camera3D.fov) > 0.001 || Math.abs(near - camera3D.near) > 0.00001) {
    camera3D.fov = fov;
    camera3D.near = near;
    camera3D.updateProjectionMatrix();
  }

  const box = (175 - 45 * rig.topW) / clamp(cam.zoomScale || 1, 0.4, 3);
  cam.view.x = cam.x - box / 2;
  cam.view.y = cam.y - box / 2;
  cam.view.w = box;
  cam.view.h = box;
}
