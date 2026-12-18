// 3D 渲染总入口：接管 #cv 画布（WebGL），物理/AI/HUD/联网零改动
// 车辆视觉体按 car 对象实例缓存，比赛重开/换车自动清理
import * as THREE from "three";
import { onTrackChange } from "../track/geometry.js";
import { race } from "../game/race.js";
import { buildTrackScene, createSky, prepareGantry, setGantryLights, setMaxAnisotropy, updateSkyDome, updateTrackVisibility, SKY_HORIZON, skySystem } from "./track3d.js";
import { createCarMesh, syncCarMesh, setDriverView, disposeCarMesh } from "./car/index.js";
import { updateDriverDisplay } from "./car/driver.js";
import { initEffects3D, updateEffects3D } from "./effects3d.js";
import { createRearMirrors } from "./mirrors.js";
import { createShadowController } from "./shadows.js";
import { createTrainingLine } from "./trainingLine.js";
export { preloadCars } from "./car/index.js";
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
let trainingLine = null;
let mirrors = null;
const mirrorSets = new Map();
let cockpitShadows;
let mirrorCalls = 0, mirrorTriangles = 0;
let trackDirty = false, shadowUpdated = false;
const shadows = createShadowController();

const carVisuals = new Map();   // car 对象 → THREE.Group
const seen = new Set();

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
}

export function init3D(canvas) {
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(1);   // 分辨率由 renderQuality 动态机制经 resize3D 控制
  renderer.info.autoReset = false; // 以整帧统计，避免主画面把后视镜的绘制量清空。
  // 兜底：任何被远平面裁剪的像素（如天穹缝隙）露出的应是雾色而非默认黑色
  renderer.setClearColor(SKY_HORIZON);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  // PCFSoftShadowMap 在新版 three 已移除（会被强制降级并打印警告）；
  // 用 PCF + light.shadow.radius 做柔边，效果一致且可控
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // 胶片感：ACES 色调映射 + 环境反射（车漆 PBR 需要 scene.environment）
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  scene = new THREE.Scene();
  // 每帧在主相机和镜面相机绘制前统一更新动态物体。
  scene.matrixWorldAutoUpdate = false;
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

  renderer.info.reset();
  // 选择赛道的点击事件只标记失效，让加载画面先显示。
  onTrackChange(() => { trackDirty = true; });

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
  if (renderer.domElement.width !== backingW || renderer.domElement.height !== backingH) {
    renderer.setSize(backingW, backingH, false);
  }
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
  if (renderer.shadowMap.enabled === (mode !== "low")) return;
  renderer.shadowMap.enabled = mode !== "low";
  shadows.invalidate();
  scene.traverse(o => {
    updateSeatDetail(o);
    if (!o.isMesh || !o.material) return;
    if (Array.isArray(o.material)) {
      for (const mat of o.material) mat.needsUpdate = true;
    } else o.material.needsUpdate = true;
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
export function resetLookDirection3D(immediate = false) {
  return resetLookDirection(immediate);
}

export { getAudioView3D, getCamera3DLabel, getCamera3DId, getTopPitchDeg, getTopYawDeg, CAMERA_MODES } from "./camera3d.js";

export function getRenderStats3D() {
  if (!renderer) return null;
  const { calls, triangles } = renderer.info.render;
  return { calls, triangles, mirrorCalls, mirrorTriangles, shadowUpdated };
}

function ensureTrack() {
  if (!trackDirty) return;
  const track = buildTrackScene(scene);
  track.traverse(updateSeatDetail);
  trackDirty = false;
  shadows.invalidate();
}

function syncVehicles(cars, focusCar, dt) {
  // ---- 车辆视觉体同步（创建 / 更新 / 清理退场的车） ----
  seen.clear();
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
}

// 首次绘制还包括深度材质、顶点上传和驱动端工作。轮询栅栏，不用 gl.finish 阻塞主线程。
async function waitForGrid(isCurrent) {
  const gl = renderer.getContext();
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!fence) throw new Error("无法确认首帧绘制状态");
  gl.flush();
  try {
    while (isCurrent()) {
      const status = gl.clientWaitSync(fence, 0, 0);
      if (status === gl.WAIT_FAILED || gl.isContextLost()) throw new Error("首帧绘制中断");
      if (status !== gl.TIMEOUT_EXPIRED) break;
      await new Promise(resolve => setTimeout(resolve, 8));
    }
  } finally {
    gl.deleteSync(fence);
  }
}

export async function prepareGrid3D(cars, focusIndex, isCurrent) {
  ensureTrack();
  const focus = cars[focusIndex] || cars[0];
  syncVehicles(cars, focus, 0);
  // 已下载的 GLTF 仍在 Promise 回调中组装实例，等替换占位车后再采集材质、点光源。
  await Promise.resolve();
  if (!isCurrent()) return;
  syncVehicles(cars, focus, 0);
  prepareGantry(renderer);
  // 包括当前隐藏的胎印、碎片、发车灯光晕和座舱材质。
  await renderer.compileAsync(scene, camera);
  if (!isCurrent()) return;
  render3D(cars, focusIndex, 0, { warmup: true });
  await waitForGrid(isCurrent);
}

/* 主渲染：每帧由 main.js 的 draw() 调用 */
export function render3D(cars, focusIndex, dt, opts = {}) {
  if (!renderer) return;
  ensureTrack();
  // 场边观赛时光影以原取景点为准，遮挡检测随云台转动，选中车手只影响排名面板。
  const focusCar = opts.trackside ? null : cars[focusIndex] || cars[0];
  const anchor = opts.trackside?.target ?? focusCar;
  syncVehicles(cars, focusCar, dt);
  if (focusCar?.training && !trainingLine) {
    trainingLine = createTrainingLine();
    scene.add(trainingLine.mesh);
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
  const focus = carVisuals.get(focusCar);
  if (focusCar) {
    const { modelId, cabin, chassis, body } = focus.userData;
    // 镜片位置因车型而异。只挂载当前车型的镜组，切车后不留下上一台的反射。
    const supportsMirrors = modelId === "f1" || cabin;
    if (supportsMirrors && !mirrorSets.has(modelId)) {
      const set = createRearMirrors(cabin?.spec.faces);
      set.prepare(renderer, scene, camera);
      mirrorSets.set(modelId, set);
      if (cabin) for (const screen of cabin.screens.children) renderer.initTexture(screen.material.map);
    }
    const activeSet = supportsMirrors ? mirrorSets.get(modelId) : null;
    if (activeSet !== mirrors) {
      mirrors?.hide();
      mirrors = activeSet;
    }
    if (modelId === "f1" && cockpitShadows !== renderer.shadowMap.enabled) {
      const screen = focus.userData.screen;
      updateDriverDisplay(focusCar);
      renderer.initTexture(screen.material.map);
      renderer.compile(screen, camera, scene);
      cockpitShadows = renderer.shadowMap.enabled;
    }
    update3DCamera(focusCar, dt, opts.viewDt, chassis || (cabin && body) || focus);
  } else if (opts.trackside) {
    update3DCamera(null, dt, opts.viewDt, null, opts.trackside);
  }
  if (anchor) {
    // 眼点和车内可见性使用同一帧的车身姿态、同一个切换进度。
    const blend = getFirstPersonBlend();
    // 2 米车宽的屏幕投影。近车、焦点车保持全细节，进出阈值错开避免临界处反复切换。
    const projection = renderer.domElement.height * camera.projectionMatrix.elements[5];
    const hideDistance = Math.max(30, projection / 48);
    const showDistance = Math.max(26, projection / 56);
    for (const [car, v] of carVisuals) {
      const limit = v.userData.distant ? showDistance : hideDistance;
      const distant = v !== focus && camera.position.distanceToSquared(v.position) > limit * limit;
      setDriverView(v, car, v === focus ? blend : 0, distant);
    }
    updateTrackVisibility(camera, anchor, !!opts.trackside);
    const ry = anchor.roadY || 0;
    // 阴影光源严格沿太阳真实矢量方向入射，与天空中物理太阳圆盘位置 100% 同步
    followSun(anchor.x, ry, anchor.y);
    updateSkyDome(anchor.x, anchor.y, dt);
  }

  trainingLine?.update(focusCar, dt, getFirstPersonBlend());

  // 发车龙门架灯组与 race.lights 联动（倒计时逐组点亮，灯灭发车）
  setGantryLights(race.state === "countdown" ? (race.lights | 0) : 0);

  updateEffects3D(cars, dt, opts.warmup);
  // 静态赛道只在建场时计算一次世界矩阵，两台相机共用同一帧的车辆、光源和特效变换。
  for (const child of scene.children) {
    if (child.matrixWorldAutoUpdate) child.updateMatrixWorld();
  }
  // 离开车手视角当帧停止反射。首次启动时先由主相机生成可复用的阴影贴图。
  renderer.info.reset();
  const driver = getCamera3DId() === "first" && getFirstPersonBlend() > 0.9 && carVisuals.get(focusCar);
  const grid = race.state === "loading" || race.state === "countdown";
  shadowUpdated = renderer.shadowMap.enabled && shadows.update(camera, sun, carVisuals, grid, !!driver);
  renderer.shadowMap.needsUpdate = shadowUpdated;
  if (driver?.visible && mirrors && (!renderer.shadowMap.enabled || sun.shadow.map)) {
    mirrors.render(renderer, scene, camera, driver);
  } else {
    mirrors?.hide();
  }
  mirrorCalls = renderer.info.render.calls;
  mirrorTriangles = renderer.info.render.triangles;
  renderer.render(scene, camera);
}
