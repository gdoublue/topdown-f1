// 小米 SU7 Ultra 真实车模（livery === "su7ultra"）：
// public/models/su7/sm_car.gltf（EXT_meshopt + webp 贴图，来源 github.com/Yechuanjie/xiaomi-su7）
// 轮组和车身在预加载时分离，运行时分别处理接地、转向和悬挂。
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import {
  sampleRearLampEmitters, createBrakeGlow, disposeBrakeGlow, createRoadCarShadow,
} from "./shared.js";
import { bindRoadWheels, rollRoadWheels } from "./roadCarRig.js";
import { makeSu7Template, syncSu7Suspension } from "./su7Rig.js";
import { prepareRoadCockpit } from "./roadCockpit.js";
import { installRoadCockpit } from "./roadDisplay.js";

export const id = "su7";

// 灯光材质：Car_ight 同时用于头灯与尾灯（带自发光贴图），只能按网格位置区分
const LIGHT_MAT = /ight/i;
const BRAKE_GLOW = 8.5;       // 刹车时尾灯自发光放大倍数（配合贴合灯带的多点光核抵抗 ACES 压暗）

export function isSu7Car(car) {
  return !!car && car.livery === "su7ultra";
}

export function match(car) {
  return isSu7Car(car);
}

let su7TemplatePromise = null;

function su7ModelUrl() {
  return new URL("models/su7/sm_car.gltf", document.baseURI).href;
}

function getSu7Template(onProgress) {
  if (!su7TemplatePromise) {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    su7TemplatePromise = loader.loadAsync(su7ModelUrl(), onProgress).then(gltf =>
      prepareRoadCockpit(makeSu7Template(gltf.scene), "su7ultra")
    ).catch(err => {
      console.warn("[render3d] SU7 模型加载失败，回退程序化车体", err);
      su7TemplatePromise = null;
      throw err;
    });
  }
  return su7TemplatePromise;
}

export function preload(onProgress) {
  return getSu7Template(onProgress);
}

function buildSu7Instance(root, template, car) {
  // 克隆时尚未挂上赛道中的 root，轮心和尾灯位置始终在车身坐标内计算。
  const inst = template.clone(true);
  const u = root.userData;
  u.body = inst.getObjectByName("su7Body");
  const hubs = inst.children.filter(o => o.name === "su7Hub");
  bindRoadWheels(u, hubs.map(o => o.getObjectByName("su7Spin")));
  inst.updateMatrixWorld(true);
  inst.traverse(o => {
    if (!o.isMesh) return;
    o.material = Array.isArray(o.material) ? o.material.map(m => m.clone()) : o.material.clone();
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      u.mats.push(m);
      m.aoMap = null;
      if (m.name === "Car_body") m.color.set(car.color || "#f5c518");
    }
  });

  const box = new THREE.Box3();

  // 尾灯：Car_ight 材质前后灯共用（材质逐网格克隆），按网格位置只取车尾（-X）那一组
  const brakeMats = [];
  const rearLightMeshes = [];
  const rearLightBox = new THREE.Box3();
  inst.traverse(o => {
    if (!o.isMesh) return;
    const ms = Array.isArray(o.material) ? o.material : [o.material];
    if (!ms.some(m => LIGHT_MAT.test(m.name || ""))) return;
    box.setFromObject(o);
    if (box.getCenter(new THREE.Vector3()).x >= -0.2) return;
    rearLightBox.union(box);
    rearLightMeshes.push(o);
    for (const m of ms) {
      if (!LIGHT_MAT.test(m.name || "")) continue;
      m.userData.baseEmissiveIntensity = Math.max(0.85, m.emissiveIntensity || 1);
      m.emissive.setRGB(1.0, 0.35, 0.25);
      brakeMats.push(m);
    }
  });

  // 在 root 局部坐标（归零态）下沿 SU7 贯穿式星环尾灯 3D 曲面采样 9 个连续灯带发光核
  const lampEmitters = sampleRearLampEmitters(rearLightMeshes, rearLightBox, {
    count: 9,
    back: 0.014,
    size: 0.24,
    coreSize: 0.115,
    aspectX: 1.65,
    aspectY: 0.72,
  });

  u.brakeMats = brakeMats;
  u.brakeGlowObj = createBrakeGlow(u.body, lampEmitters, {
    groundRoot: root,
    color: 0xff280e,
    coreColor: 0xfff2d8,
    lightPower: 5.4,
    lightDistance: 5.5,
    poolLength: 2.35,
    idleGlow: 0.14,
  });

  u.contactShadow = createRoadCarShadow(template, u.hubs);
  installRoadCockpit(root, car);
  root.add(inst, u.contactShadow);
}

function createSu7Mesh(car) {
  const root = new THREE.Group();
  root.userData = {
    isGlb: true, glbReady: false, spinNodes: [], steerNodes: [], mats: [],
    brakeMats: [], brakeGlowObj: null, steerVis: 0, brakeGlow: 0,
    lastAlpha: null,
  };
  const placeholder = new THREE.Mesh(
    new THREE.BoxGeometry(5.0, 1.4, 1.96),
    new THREE.MeshStandardMaterial({ color: 0xf5c518, roughness: 0.35, metalness: 0.5 })
  );
  placeholder.position.y = 0.7;
  placeholder.castShadow = true;
  placeholder.name = "placeholder";
  root.add(placeholder);
  getSu7Template().then(tpl => {
    if (root.userData.disposed) return;
    buildSu7Instance(root, tpl, car);
    root.userData.glbReady = true;
    root.userData.lastAlpha = null;
    const ph = root.getObjectByName("placeholder");
    if (ph) {
      root.remove(ph);
      ph.geometry.dispose();
      ph.material.dispose();
    }
  }).catch(() => { /* 占位盒保留 */ });
  return root;
}

export function create(car) {
  return createSu7Mesh(car);
}

// glTF 车模：车轮子节点绕本地 z 滚动，前轮外包 pivot 绕轮毂中心竖直轴转向
// （幽灵透明度由 shared.applyGhost 统一处理）
export function sync(root, car, ctx) {
  const u = root.userData;
  const dt = ctx.dt ?? 0.016;

  if (u.glbReady) {
    rollRoadWheels(u.spinNodes, car, dt);
    syncSu7Suspension(root, car, dt);
    u.contactShadow.material.opacity = ctx.ghostA;
  }

  if (u.brakeMats && u.brakeMats.length) {
    const g = u.brakeGlow;
    for (const m of u.brakeMats) {
      m.emissiveIntensity = (m.userData.baseEmissiveIntensity || 1) * (0.65 + g * BRAKE_GLOW);
      // 保留适量绿/蓝通道，使高亮度下灯带中心经过 ACES 色调映射后呈现真实炽热橙白灯芯、边缘深红
      m.emissive.setRGB(1.0, 0.32 - 0.08 * g, 0.22 - 0.15 * g);
    }
  }
}

/* 释放车模实例化出来的独立材质与尾灯辉光（共享模板与贴图不释放） */
export function dispose(root) {
  root.userData.disposed = true;
  const shadow = root.userData.contactShadow;
  shadow?.geometry.dispose();
  shadow?.material.dispose();
  (root.userData.mats || []).forEach(m => m.dispose());
  disposeBrakeGlow(root.userData.brakeGlowObj);
  root.userData.brakeGlowObj = null;
}
