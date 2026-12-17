// 仰望 U9 Xtreme 真实车模（livery === "yangwang"）：
// public/models/u9/u9.glb（Sketchfab 导出，5.3MB，12 张贴图全部内嵌；
// 用到 KHR_materials_clearcoat / _specular / _transmission）。
// 原始坐标：+Z 车头、+Y 向上、整车长度约 0.045 单位（根节点 0.01 缩放 + -90° 轴变换），
// 加载后统一旋转到项目约定（+X 车头、+Y 向上、+Z 车身右侧）并按车长归一化。
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import {
  sampleRearLampEmitters, createBrakeGlow, disposeBrakeGlow, createRoadCarShadow,
} from "./shared.js";
import { bindRoadWheels, rollRoadWheels } from "./roadCarRig.js";
import { makeYangwangTemplate, syncYangwangSuspension } from "./yangwangRig.js";
import { prepareRoadCockpit } from "./roadCockpit.js";
import { installRoadCockpit } from "./roadDisplay.js";

export const id = "yangwang";

export function isYangwangCar(car) {
  return !!car && car.livery === "yangwang";
}

export function match(car) {
  return isYangwangCar(car);
}

const MODEL_URL = "models/u9/u9.glb";
const BODY_MAT = "MAT_BYD_YangWang_U9_Carpaint";
// 灯光材质：MAT_Lights 同时用于头灯、尾灯与灯带，只能按网格位置区分车头/车尾
const LIGHT_MAT = /Lights?/i;
const BRAKE_GLOW = 11.5;          // 刹车时尾灯自发光强度（配合贴合灯带光核抵抗 ACES 压暗）

let templatePromise = null;

function modelUrl() {
  return new URL(MODEL_URL, document.baseURI).href;
}

function loadTemplate(onProgress) {
  if (!templatePromise) {
    const loader = new GLTFLoader();
    templatePromise = loader.loadAsync(modelUrl(), onProgress)
      .then(gltf => prepareRoadCockpit(makeYangwangTemplate(gltf.scene), "yangwang"))
      .catch(err => {
        console.warn("[render3d] 仰望 U9 模型加载失败，回退占位车体", err);
        templatePromise = null;
        throw err;
      });
  }
  return templatePromise;
}

export function preload(onProgress) {
  return loadTemplate(onProgress);
}

function buildInstance(root, template, car) {
  // 在挂入赛道前采样灯带，避免异步加载期间车身的世界位移被重复计算。
  const inst = template.clone(true);
  const u = root.userData;
  u.body = inst.getObjectByName("u9Body");
  bindRoadWheels(u, inst.getObjectsByProperty("name", "u9Spin"));
  inst.updateMatrixWorld(true);
  const brakeMats = [];
  const rearLightMeshes = [];
  const rearLightBox = new THREE.Box3();
  const box = new THREE.Box3();
  inst.traverse(o => {
    if (!o.isMesh) return;
    const src = Array.isArray(o.material) ? o.material : [o.material];
    const cloned = src.map(m => m.clone());
    o.material = Array.isArray(o.material) ? cloned : cloned[0];
    for (const m of cloned) {
      u.mats.push(m);
      if (m.name === BODY_MAT) m.color.set(car.color || "#f59e0b");
    }
    // 尾灯：材质逐网格克隆，按网格在车尾（-X）挑出尾灯组，免得头灯一起亮
    if (cloned.some(m => LIGHT_MAT.test(m.name || ""))) {
      box.setFromObject(o);
      if (box.getCenter(new THREE.Vector3()).x < -0.2) {
        rearLightBox.union(box);
        rearLightMeshes.push(o);
        for (const m of cloned) {
          if (!LIGHT_MAT.test(m.name || "")) continue;
          m.emissive.setRGB(0.65, 0.05, 0.02);
          m.emissiveIntensity = 0.55;
          brakeMats.push(m);
        }
      }
    }
  });

  const lampEmitters = sampleRearLampEmitters(rearLightMeshes, rearLightBox, {
    count: 8,
    back: 0.015,
    size: 0.26,
    coreSize: 0.125,
    aspectX: 1.48,
    aspectY: 0.85,
  });

  // 矩阵尾灯多点灯芯光晕 + 左右灯位点光源 + 车后地面扇形红光池
  u.brakeGlowObj = createBrakeGlow(u.body, lampEmitters, {
    groundRoot: root,
    color: 0xff260c,
    coreColor: 0xfff2d6,
    lightPower: 5.6,
    lightDistance: 5.6,
    poolLength: 2.4,
    idleGlow: 0.12,
  });

  u.brakeMats = brakeMats;
  u.contactShadow = createRoadCarShadow(template, u.hubs);
  installRoadCockpit(root, car);
  root.add(inst, u.contactShadow);
  u.glbReady = true;
  u.lastAlpha = null;
}

export function create(car) {
  const root = new THREE.Group();
  root.userData = {
    isGlb: true, glbReady: false, spinNodes: [], steerNodes: [], mats: [],
    brakeMats: [], brakeGlowObj: null, steerVis: 0, brakeGlow: 0,
    lastAlpha: null,
  };
  const placeholder = new THREE.Mesh(
    new THREE.BoxGeometry(5.0, 1.15, 2.0),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35, metalness: 0.5 })
  );
  placeholder.position.y = 0.575;
  placeholder.castShadow = true;
  placeholder.name = "placeholder";
  root.add(placeholder);

  loadTemplate().then(tpl => {
    if (root.userData.disposed) return;
    buildInstance(root, tpl, car);
    const ph = root.getObjectByName("placeholder");
    if (ph) {
      root.remove(ph);
      ph.geometry.dispose();
      ph.material.dispose();
    }
  }).catch(() => { /* 占位盒保留 */ });

  return root;
}

// glTF 车模：轮组自转 + 前轮转向（幽灵透明度由 shared.applyGhost 统一处理）
export function sync(root, car, ctx) {
  const u = root.userData;
  const dt = ctx.dt ?? 0.016;

  if (u.glbReady) {
    rollRoadWheels(u.spinNodes, car, dt);
    syncYangwangSuspension(root, car, dt);
    u.contactShadow.material.opacity = ctx.ghostA;
  }

  if (u.brakeMats && u.brakeMats.length) {
    const g = u.brakeGlow;
    for (const m of u.brakeMats) {
      m.emissive.setRGB(0.65 + 0.35 * g, 0.05 + 0.23 * g, 0.02 + 0.07 * g);
      m.emissiveIntensity = 0.55 + g * BRAKE_GLOW;
    }
  }
}

/* 释放车模实例化出来的独立材质与尾灯辉光（共享模板、几何与贴图不释放） */
export function dispose(root) {
  root.userData.disposed = true;
  const shadow = root.userData.contactShadow;
  shadow?.geometry.dispose();
  shadow?.material.dispose();
  (root.userData.mats || []).forEach(m => m && m.dispose());
  disposeBrakeGlow(root.userData.brakeGlowObj);
  root.userData.brakeGlowObj = null;
}
