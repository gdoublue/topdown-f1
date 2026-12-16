// 3D 追尾镜头：四种机位（追尾 / 低机位 / 转播远景 / 俯瞰），指数平滑 + 速度感 FOV
// 焦点复用 2D cam.x/cam.y（已含前瞻与平滑），小地图视野框也从这里同步
import * as THREE from "three";
import { cam } from "../game/camera.js";
import { impactMotion } from "../game/impacts.js";
import { clamp } from "../utils.js";
import { pitLane, terrainAt } from "../track/geometry.js";
import { sampleGroundMeshY } from "./track/props.js";

export const CAMERA_MODES = [
  { id: "chase", label: "追尾视角", short: "追尾", dist: 13.5, height: 5.4, look: 11, fov: 60 },
  { id: "close", label: "低机位追车", short: "近景", dist: 7.6, height: 2.05, look: 5, fov: 49 },
  { id: "far",   label: "转播远景", short: "远景", dist: 25,   height: 11.5, look: 7,  fov: 54 },
  { id: "top",   label: "俯瞰视角", short: "俯瞰", dist: 0,    height: 148,  look: 2,  fov: 50 },
];
let modeIdx = 0;
export function getCamera3DId() {
  return CAMERA_MODES[modeIdx].id;
}

// 俯瞰机位俯视角度（40°~90°，90° = 几乎垂直向下）：玩家在 VIEW 面板自选。
// 固定轨道半径，按角度解算高度与后撤距离 —— 拖到 90° 就是垂直俯视，40° 接近高空追尾。
const TOP_ORBIT_DIST = 78;
const TOP_PITCH_MIN = 40;
const TOP_PITCH_MAX = 90;
let topPitchDeg = TOP_PITCH_MAX;
const TOP_YAW_MAX = 180;
let topYawDeg = 0;

let _pitchDirty = false;      // 滑杆刚改过：下一帧直接吸附，拖动就是实时的

export function setTopPitchDeg(v) {
  const n = Number(v);
  const next = clamp(Number.isFinite(n) ? n : TOP_PITCH_MAX, TOP_PITCH_MIN, TOP_PITCH_MAX);
  if (next !== topPitchDeg) {
    topPitchDeg = next;
    _pitchDirty = true;
  }
  return topPitchDeg;
}

export function getTopPitchDeg() {
  return topPitchDeg;
}

export function setTopYawDeg(v) {
  const n = Number(v);
  const next = clamp(Number.isFinite(n) ? n : 0, -TOP_YAW_MAX, TOP_YAW_MAX);
  if (next !== topYawDeg) {
    topYawDeg = next;
    _pitchDirty = true;
  }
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

const _pos = new THREE.Vector3();
const _look = new THREE.Vector3();
let _heading = 0;
let _surge = 0;
let _apexShift = 0;
let _initialized = false;
let _lastFov = 0;
let camera3D = null;

export function init3DCamera(camObj) {
  camera3D = camObj;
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
  if (i < 0) return CAMERA_MODES[modeIdx].label;
  if (i !== modeIdx) {
    modeIdx = i;
    _initialized = false;    // 下一帧直接吸附到目标机位，不从上一个机位慢慢飞过来
  }
  return CAMERA_MODES[modeIdx].label;
}

// 直接切到俯瞰机位（保留旧导出，内部复用 setCameraModeById）
export function useTopCameraMode() {
  return setCameraModeById("top");
}

// 焦点车切换 / 重开时由外部调用：镜头立即吸附，不做跨场平滑
export function snapCamera3D(car) {
  const ry = car.visY ?? car.roadY ?? 0;
  const m = modeSpec(CAMERA_MODES[modeIdx]);
  const gFloor = sampleGroundMeshY(cam.x, cam.y);
  const tFloor = terrainAt ? terrainAt(cam.x, cam.y) : -Infinity;
  const floor = Math.max(gFloor, tFloor) + 1.2;
  _pos.set(cam.x, Math.max(ry + m.height, floor), cam.y);
  _look.set(car.x, ry + 1.1, car.y);
  _heading = car.angle;
  _surge = 0;
  _apexShift = 0;
  _initialized = true;
}

export function update3DCamera(car, dt) {
  if (!camera3D) return;
  const m = modeSpec(CAMERA_MODES[modeIdx]);
  const close = m.id === "close";
  const isChase = m.id === "chase" || close;
  const zoom = clamp(cam.zoomScale || 1, 0.4, 3);
  const s = 1 / Math.pow(zoom, 0.75);   // 手动视野缩放：越大越近

  // 焦点大幅跳变（切车 / 重开 / 在线瞬移）：直接吸附
  const jump = Math.hypot(cam.x - _look.x, cam.y - _look.z);
  if (!_initialized || jump > 60) {
    snapCamera3D(car);
  }

  // 航向平滑（最短弧插值）：追尾视角混合 60% 速度矢量方向（car.angle - slipAngle），
  // 过弯侧滑时镜头略滞后于车头，让玩家清晰看见并感知车尾外摆，反打救车更直觉！
  const slipBlend = isChase ? (car.slipAngle || 0) * 0.62 : 0;
  const targetHeading = car.angle - slipBlend;
  _heading += shortestArc(targetHeading - _heading) * Math.min(1, dt * (isChase ? 7.2 : 6.5));
  const yawRad = (m.id === "top" ? (topYawDeg * Math.PI) / 180 : 0);
  const viewHeading = _heading + yawRad;
  const hx = Math.cos(viewHeading), hz = Math.sin(viewHeading);
  const rx = -hz, rz = hx;

  // 纵向 G 惯性伸缩（重刹镜头微前倾贴近、大油门略后拉）+ 弯心微侧移前瞻
  const gLon = clamp(car.gLon || 0, -5.5, 2.0);
  const surgeTarget = isChase ? clamp(gLon * 0.24, -0.85, 0.55) : 0;
  _surge += (surgeTarget - _surge) * Math.min(1, dt * 6.5);

  const yawSign = Math.sign(car.yawRate || car.steer || 0);
  const apexTarget = isChase ? yawSign * clamp((car.gLat || 0) * 0.22, 0, 0.95) : 0;
  _apexShift += (apexTarget - _apexShift) * Math.min(1, dt * 5.0);

  const roadY = car.visY ?? car.roadY ?? 0;
  // 手机端追尾视角自动拉近且压低机位（车体更饱满、速度感更强，贴近 QQ 飞车手游镜头比例）
  const isMobileView = typeof document !== "undefined"
    && (document.body.classList.contains("is-mobile") || window.innerWidth <= 960);
  const mobileDistScale = (!close && isChase && isMobileView) ? 0.65 : 1.0;
  const mobileHeightScale = (!close && isChase && isMobileView) ? 0.70 : 1.0;
  const effDist = (m.dist * mobileDistScale + _surge) * (close ? clamp(s, 0.84, 1.25) : s);
  const want = new THREE.Vector3(
    cam.x - hx * effDist,
    roadY + m.height * mobileHeightScale * s, // 相对路面抬高：真实 100m 落差下不悬空/贴地
    cam.y - hz * effDist
  );
  const wantLook = new THREE.Vector3(
    cam.x + hx * m.look * s + rx * _apexShift,
    roadY + 1.1,
    cam.y + hz * m.look * s + rz * _apexShift
  );
  // 近景直接跟随车身，避免高速时相机平滑与二维前瞻叠加使车体移出画面。
  if (close) {
    const rise = car.roadPitch || 0;
    want.set(car.x - hx * effDist, roadY + m.height - rise * effDist, car.y - hz * effDist);
    wantLook.set(car.x + hx * m.look + rx * _apexShift, roadY + 1.35 + rise * m.look,
      car.y + hz * m.look + rz * _apexShift);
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
    const reach = close ? 6.7 : 8.3;
    const clear = (car.pit.v-pitLane.wall-3.15)/Math.max(0.05,Math.abs(facing));
    const dist = clamp(clear,0.8,reach);
    const height = (close ? 1.85 : 2.75) + (reach-dist)*0.83;
    want.set(car.x-fx*dist,roadY+height-sign*(car.roadPitch || 0)*dist,car.y-fz*dist);
    const look = 1.4*dist/reach - (reach-dist)*0.32;
    wantLook.set(car.x+fx*look,roadY+0.86,car.y+fz*look);
  }
  if (_pitchDirty || close) {
    // 俯视角度滑杆：玩家拖动的就是"相机角度"，必须立刻到位；
    // 走平滑插值会让调整看起来像没反应（尤其每秒都在拖一点点的时候）
    _pos.copy(want);
    _look.copy(wantLook);
    _pitchDirty = false;
  } else {
    _pos.lerp(want, Math.min(1, dt * (docking ? 12 : isChase ? 5.6 : 4.5)));
    _look.lerp(wantLook, Math.min(1, dt * (docking ? 12 : isChase ? 8.2 : 7.0)));
  }
  const gFloor = sampleGroundMeshY(_pos.x, _pos.z);
  const tFloor = terrainAt && !car.pit ? terrainAt(_pos.x, _pos.z) : -Infinity;
  const camFloor = Math.max(gFloor, tFloor) + 1.2;
  _pos.y = Math.max(_pos.y, roadY + 1.15, camFloor);

  // 草地、重刹锁胎与压路肩的高频微震
  const spd = Math.abs(car.speed || 0);
  const lockVib = isChase ? (car.lockShake || 0) * 0.28 : 0;
  const kerbVib = (isChase && car.surf === 1 && spd > 18) ? 0.14 * Math.min(1, spd / 55) : 0;
  const totalShake = (car.shake > 0.2 ? car.shake : 0) + lockVib + kerbVib;
  if (totalShake > 0.04) {
    camera3D.position.set(
      _pos.x + (Math.random() - 0.5) * totalShake * 0.11,
      _pos.y + (Math.random() - 0.5) * totalShake * 0.055,
      _pos.z + (Math.random() - 0.5) * totalShake * 0.11
    );
  } else {
    camera3D.position.copy(_pos);
  }
  const pulse = isChase && impactMotion(car);
  if (pulse) {
    camera3D.position.x += pulse.x * 0.22;
    camera3D.position.z += pulse.y * 0.22;
    camera3D.position.y += pulse.amplitude * 0.085;
  }
  camera3D.lookAt(_look);

  // 速度感 + 加减速 G 值动态 FOV：加速略拉广，重刹略收束聚焦弯心
  const accelFov = isChase ? clamp(gLon * 1.15, -2.8, 2.2) : 0;
  const fovTarget = docking ? 57 : m.fov + (isChase ? 9.5 * Math.min(1, spd / 95) + accelFov : 0);
  if (Math.abs(fovTarget - _lastFov) > 0.05) {
    camera3D.fov += (fovTarget - camera3D.fov) * Math.min(1, dt * 4.0);
    if (Math.abs(fovTarget - camera3D.fov) < 0.05) camera3D.fov = fovTarget;
    camera3D.updateProjectionMatrix();
    _lastFov = camera3D.fov;
  }

  // 同步 2D cam.view（小地图视野框）：以镜头焦点为中心的近似方框
  // 俯瞰机位按轨道半径 78m（与 TOP_ORBIT_DIST 同步）取视野；追尾/远景给个固定近似值
  const box = (m.id === "top" ? 130 : 175) / zoom;
  cam.view.x = cam.x - box / 2;
  cam.view.y = cam.y - box / 2;
  cam.view.w = box;
  cam.view.h = box;
}
