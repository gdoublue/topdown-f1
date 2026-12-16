// 3D 渲染总入口：接管 #cv 画布（WebGL），物理/AI/HUD/联网零改动
// 车辆视觉体按 car 对象实例缓存，比赛重开/换车自动清理
import * as THREE from "three";
import { onTrackChange } from "../track/geometry.js";
import { race } from "../game/race.js";
import { buildTrackScene, createSky, setGantryLights, setMaxAnisotropy, updateSkyDome, updateTrackVisibility, SKY_HORIZON, skySystem } from "./track3d.js";
import { createCarMesh, syncCarMesh, setDriverView, disposeCarMesh } from "./car/index.js";
import { initEffects3D, updateEffects3D } from "./effects3d.js";
import { createRearMirrors } from "./mirrors.js";
import {
  init3DCamera, update3DCamera, cycleCameraMode, getCamera3DId, getCamera3DLabel, CAMERA_MODES,
  setTopPitchDeg, setTopYawDeg, useTopCameraMode, setCameraModeById, setLookLeft, setLookRight,
  resetLookDirection, getFirstPersonBlend,
} from "./camera3d.js";

let renderer = null;
let scene = null;
let camera = null;
let sun = null;
let carGroup = null;
let aiLine = null;
let aiTargetRing = null;
let mirrors = null;

const carVisuals = new Map();   // car 对象 → THREE.Group

// 按阴影纹素对齐光源的平移，避免跟车时轮廓在路面上抖动。
const sunOffset = new THREE.Vector3(), across = new THREE.Vector3(), vertical = new THREE.Vector3();
function followSun(x, y, z) {
  sunOffset.copy(skySystem.getSunDirection()).multiplyScalar(240);
  const center = sun.target.position.set(x, y, z);
  if (renderer.shadowMap.enabled) {
    const { camera, mapSize } = sun.shadow;
    across.set(sunOffset.z, 0, -sunOffset.x).normalize();
    vertical.crossVectors(sunOffset, across).normalize();
    const dx = (camera.right - camera.left) / mapSize.x;
    const dy = (camera.top - camera.bottom) / mapSize.y;
    const u = center.dot(across), v = center.dot(vertical);
    center.addScaledVector(across, Math.round(u / dx) * dx - u);
    center.addScaledVector(vertical, Math.round(v / dy) * dy - v);
  }
  sun.position.copy(center).add(sunOffset);
  sun.target.updateMatrixWorld();
}

export function init3D(canvas) {
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(1);   // 分辨率由 renderQuality 动态机制经 resize3D 控制
  // 兜底：任何被远平面裁剪的像素（如天穹缝隙）露出的应是雾色而非默认黑色
  renderer.setClearColor(SKY_HORIZON);
  renderer.shadowMap.enabled = true;
  // PCFSoftShadowMap 在新版 three 已移除（会被强制降级并打印警告）；
  // 用 PCF + light.shadow.radius 做柔边，效果一致且可控
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // 胶片感：ACES 色调映射 + 环境反射（车漆 PBR 需要 scene.environment）
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(60, 1, 0.3, 8000);
  init3DCamera(camera);

  setMaxAnisotropy(renderer.capabilities.getMaxAnisotropy());
  sun = createSky(scene, renderer);
  buildTrackScene(scene);
  initEffects3D(scene);

  carGroup = new THREE.Group();
  scene.add(carGroup);

  // AI 探测线（视图面板开关）：焦点车 → 前瞻目标点
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(6), 3).setUsage(THREE.DynamicDrawUsage));
  aiLine = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: 0x00ffb4, transparent: true, opacity: 0.5 }));
  aiLine.visible = false;
  aiLine.frustumCulled = false;
  scene.add(aiLine);
  const ringGeo = new THREE.TorusGeometry(1.1, 0.09, 6, 20);
  aiTargetRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0x00ffb4, transparent: true, opacity: 0.8 }));
  aiTargetRing.rotation.x = -Math.PI / 2;
  aiTargetRing.visible = false;
  scene.add(aiTargetRing);

  // 赛道上下文任何切换（选赛道 / 在线下发 / 练习房）都自动重建 3D 场景
  onTrackChange(() => {
    const track = buildTrackScene(scene);
    track.traverse(updateSeatDetail);
  });

  // 调试句柄（控制台：__r3d.scene / __r3d.camera）
  window.__r3d = {
    get scene() { return scene; },
    get camera() { return camera; },
    get renderer() { return renderer; },
  };

  return renderer;
}

export function resize3D(backingW, backingH) {
  if (!renderer) return;
  renderer.setSize(backingW, backingH, false);
  camera.aspect = backingW / Math.max(1, backingH);
  camera.updateProjectionMatrix();
}

// 低画质仍保留实际台阶、楼梯和栏杆，只在贴近看台时绘制每张椅子。
function updateSeatDetail(o) {
  if (o.isLOD && o.userData.seatDetail) {
    o.levels[1].distance = renderer.shadowMap.enabled ? o.userData.seatDetail : 18;
  }
}

export function applyQuality3D(mode) {
  if (!renderer) return;
  renderer.shadowMap.enabled = mode !== "low";
  scene.traverse(o => {
    updateSeatDetail(o);
    if (o.isMesh || o.isInstancedMesh) o.material && (o.material.needsUpdate = true);
  });
}

export function cycleCamera3D() {
  return cycleCameraMode();
}

export function setTopPitch3D(v) {
  return setTopPitchDeg(v);
}

export function setTopYaw3D(v) {
  return setTopYawDeg(v);
}

export function switchToTopCamera3D() {
  return useTopCameraMode();
}

export function setCameraMode3D(id) {
  return setCameraModeById(id);
}

export function setLookLeft3D(on) {
  return setLookLeft(on);
}
export function setLookRight3D(on) {
  return setLookRight(on);
}
export function resetLookDirection3D() {
  return resetLookDirection();
}

export { getCamera3DLabel, getCamera3DId, getTopPitchDeg, getTopYawDeg, CAMERA_MODES } from "./camera3d.js";

/* 主渲染：每帧由 main.js 的 draw() 调用 */
export function render3D(cars, focusIndex, dt, opts = {}) {
  if (!renderer) return;
  const focusCar = cars[focusIndex] || cars[0];

  // ---- 车辆视觉体同步（创建 / 更新 / 清理退场的车） ----
  const seen = new Set();
  for (const car of cars) {
    if (!car) continue;
    seen.add(car);
    let v = carVisuals.get(car);
    if (!v) {
      v = createCarMesh(car);
      carVisuals.set(car, v);
      carGroup.add(v);
    }
    syncCarMesh(v, car, dt);
    // 保留整队尾灯与地面光斑，只给焦点车计算实时照明，低画质关闭点光。
    const lamps = v.userData.brakeGlowObj?.lights;
    if (lamps) for (const { light } of lamps) light.visible = renderer.shadowMap.enabled && car === focusCar;
  }
  if (carVisuals.size > seen.size) {
    for (const [car, v] of carVisuals) {
      if (!seen.has(car)) {
        carGroup.remove(v);
        disposeCarMesh(v);
        carVisuals.delete(car);
      }
    }
  }

  // ---- AI 探测线 ----
  const inp = opts.aiTarget;
  if (opts.showAILine && inp && inp.targetX != null && focusCar) {
    const ry = focusCar.roadY || 0;
    const p = aiLine.geometry.getAttribute("position");
    p.setXYZ(0, focusCar.x, ry + 0.5, focusCar.y);
    p.setXYZ(1, inp.targetX, ry + 0.5, inp.targetY);
    p.needsUpdate = true;
    aiLine.material.color.set(focusCar.color || "#00ffb4");
    aiTargetRing.material.color.copy(aiLine.material.color);
    aiTargetRing.position.set(inp.targetX, ry + 0.14, inp.targetY);
    aiLine.visible = true;
    aiTargetRing.visible = true;
  } else {
    aiLine.visible = false;
    aiTargetRing.visible = false;
  }

  // 车辆跟随使用比赛步长，机位过渡使用实际帧间隔。
  if (focusCar) {
    const focus = carVisuals.get(focusCar);
    update3DCamera(focusCar, dt, opts.viewDt, focus.userData.chassis || focus);
    // 眼点和车内可见性使用同一帧的车身姿态、同一个切换进度。
    const blend = getFirstPersonBlend();
    for (const [car, v] of carVisuals) setDriverView(v, car, v === focus ? blend : 0);
    updateTrackVisibility(camera, focusCar);
    const ry = focusCar.roadY || 0;
    // 阴影光源严格沿太阳真实矢量方向入射，与天空中物理太阳圆盘位置 100% 同步
    followSun(focusCar.x, ry, focusCar.y);
    // 天穹跟随相机 XZ，并传入 dt 驱动程序化高空卷云微风漂移
    updateSkyDome(focusCar.x, focusCar.y, dt);
  }

  // 发车龙门架灯组与 race.lights 联动（倒计时逐组点亮，灯灭发车）
  setGantryLights(race.state === "countdown" ? (race.lights | 0) : 0);

  updateEffects3D(cars, dt);
  // 离开车手视角当帧停止反射。首次启动时先由主相机生成可复用的阴影贴图。
  const driver = getCamera3DId() === "first" && getFirstPersonBlend() > 0.9 && carVisuals.get(focusCar);
  if (driver?.visible && driver.userData.modelId === "f1" && (!renderer.shadowMap.enabled || sun.shadow.map)) {
    mirrors ??= createRearMirrors();
    mirrors.render(renderer, scene, camera, driver);
  } else {
    mirrors?.hide();
  }
  renderer.render(scene, camera);
}
