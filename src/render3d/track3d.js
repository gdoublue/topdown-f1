// 3D 赛道场景门面：组装共享景物层（track/props.js）与每赛道个性化模块（track/tracks/<id>.js）。
// 对外 API 与拆分前完全一致（renderer.js 零改动）：SKY_HORIZON / setMaxAnisotropy /
// createSky / updateSkyDome / setGantryLights / buildTrackScene。
// 世界坐标映射：2D (x, y) → three.js (x, y0, z)，y 轴向上为高度；
// 赛道几何一律 import 自 src/track/geometry.js 权威数据（与物理判定同源）。
import * as THREE from "three";
import {
  pts, N, nor, tan, hw, kerbFlag, cumDist, curvS, currentTrackId, pitLane,
  h, bank, bridges, roadElev, roadAt, indexAtDistance, isLinear, LAP_LENGTH, terrainAt,
} from "../track/geometry.js";
import {
  setMaxAnisotropy as _setMaxAnisotropy,
  sampleIndices, ribbonGeometry, quadSegmentsGeometry, hash01,
} from "./track/shared.js";
import {
  prepareGroundSampler, buildGround, buildAsphalt, buildEdgeLines, buildKerbs,
  buildStartLine, buildTrees, buildGrandstands, buildGantry, buildPit, gantryLampMats,
  buildBoards, buildBridgePiers, buildClouds, buildGuardrails,
} from "./track/props.js";
import { ProceduralSkySystem } from "./sky.js";
import { createSurfaceCuller } from "./track/surfaceTiles.js";

export { setGantryLights } from "./track/props.js";
import TRACK_SCENE_MODULES from "./track/tracks/index.js";

export const SKY_HORIZON = 0xbcdcee;

export function prepareGantry(renderer) {
  // 五组光晕共用一张纹理，不必提前点亮红灯。
  const glow = gantryLampMats[0]?.userData.halo.map;
  if (glow) renderer.initTexture(glow);
}

export function setMaxAnisotropy(v) {
  _setMaxAnisotropy(v);
}

/* ================= 程序化物理天空穹顶 + 动态太阳 + 场景光照与雾气系统 =================
   使用 Rayleigh 大气散射、Mie 漫散射晕圈、HDR 太阳圆盘、FBM 动态高空流云。
   天穹跟随相机 XZ：保证穹壁视距恒定 2600m，永不被相机远平面（3200）裁剪。 */
export let skySystem = null;

export function updateSkyDome(x, z, dt = 0.016) {
  if (skySystem) skySystem.update(dt, { x, z });
}

export function createSky(scene, renderer = null) {
  if (skySystem) {
    skySystem.dispose();
    skySystem = null;
  }
  // 建立全新零资源物理程序化天空与太阳系统
  skySystem = new ProceduralSkySystem(scene, {
    elevationDeg: 34,    // 真实通透的下午黄金阳光角度
    azimuthDeg: 46,      // 最佳侧逆光赛道立体入射角
    hazeStrength: 0.45,  // 清新大奖赛空气质感
    cloudCover: 0.40,    // 高空柔和卷云
    renderer,
  });

  return skySystem.sunLight;
}

/* ================= 赛道场景组装（换赛道时调用） ================= */
let trackGroup = null;
const overhead = [];
const sightLine = new THREE.Ray();
const target = new THREE.Vector3(), hit = new THREE.Vector3();

// 只隐藏挡住当前视线的跨线建筑。场边镜头转动后仍按原来的取景距离检查。
export function updateTrackVisibility(camera, car, trackside = false) {
  if (!overhead.length) return;
  target.set(car.x, (car.visY ?? car.roadY ?? 0) + 0.55, car.y);
  sightLine.origin.copy(camera.position);
  if (trackside) camera.getWorldDirection(sightLine.direction);
  else sightLine.lookAt(target);
  const distance = camera.position.distanceToSquared(target);
  for (const { object, bounds } of overhead) {
    object.visible = !sightLine.intersectBox(bounds, hit) || camera.position.distanceToSquared(hit) >= distance;
  }
}

export function buildTrackScene(scene) {
  overhead.length = 0;
  if (trackGroup) {
    scene.remove(trackGroup);
    trackGroup.traverse(o => {
      if (o.isInstancedMesh) o.dispose();
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        (Array.isArray(o.material) ? o.material : [o.material]).forEach(mm => {
          if (mm.map) mm.map.dispose();
          if (mm.bumpMap) mm.bumpMap.dispose();
          if (mm.normalMap) mm.normalMap.dispose();
          if (mm.roughnessMap) mm.roughnessMap.dispose();
          mm.dispose();
        });
      }
    });
  }

  const sampler = prepareGroundSampler();
  // 每赛道渲染 options：track/tracks/<id>.js 的 options 覆盖默认值
  const mod = TRACK_SCENE_MODULES[currentTrackId];
  const opts = { treeDensity: 1, cloudCount: 0, ...(mod && mod.options) };

  trackGroup = new THREE.Group();
  const ground = buildGround();
  trackGroup.add(ground);
  const asphalt = buildAsphalt();
  if (opts.damp) {
    asphalt.material.color.set(0xb1b8c1);
    asphalt.material.roughness = 0.73;
  }
  trackGroup.add(asphalt);
  trackGroup.add(buildEdgeLines());
  trackGroup.add(buildBridgePiers());
  const kerbs = buildKerbs();
  trackGroup.add(kerbs);
  trackGroup.add(buildStartLine());
  if (!opts.customGrandstands) trackGroup.add(buildGrandstands());
  trackGroup.add(buildGantry());
  if (!opts.customPit) trackGroup.add(buildPit());
  if (!opts.customTrees) trackGroup.add(buildTrees(opts));
  if (!opts.customBoards) trackGroup.add(buildBoards(opts));
  if (!opts.customGuardrails) trackGroup.add(buildGuardrails());
  // 旧版假白云球体已移除，真实高空云层由 skySystem 程序化天穹实时驱动渲染
  if (skySystem) {
    const light = skySystem.sunLight;
    const radius = opts.shadowRadius ?? 175;
    Object.assign(light.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius });
    light.shadow.camera.updateProjectionMatrix();
    light.shadow.bias = opts.shadowRadius ? -0.00006 : -0.0004;
    light.shadow.radius = opts.shadowRadius ? 1.2 : 2.2;
    [skySystem.fog.near, skySystem.fog.far] = opts.fogRange ?? [2400, 7200];
    const cover = opts.cloudCover ?? (opts.cloudCount ? Math.min(0.55, 0.22 + opts.cloudCount * 0.022) : 0.40);
    skySystem.setCloudCover(cover);
    skySystem.setSunPosition(opts.sunElevation ?? 34, opts.sunAzimuth ?? 46, opts.weather);
  }
  scene.add(trackGroup);

  // 每赛道个性化装饰钩子：模块缺失时静默跳过（新赛道可只加数据不加文件）
  if (mod && typeof mod.decorate === "function") {
    try {
      mod.decorate({
        THREE,
        group: trackGroup,
        pit: pitLane,
        ground,
        opts,
        pts, N, nor, tan, hw, kerbFlag, cumDist, curvS,
        h, bank, bridges, roadElev, roadAt, indexAtDistance, isLinear, LAP_LENGTH,
        groundAt: sampler, terrainAt,
        sampleIndices, ribbonGeometry, quadSegmentsGeometry, hash01,
      });
    } catch (e) {
      console.error("[track3d] decorate 钩子异常 (" + currentTrackId + ")", e);
    }
  }
  // 赛道在换场时重建。发车灯和看台 LOD 只改变材质或可见性，位置固定。
  trackGroup.updateMatrixWorld(true);
  trackGroup.matrixWorldAutoUpdate = false;
  scene.onBeforeRender = createSurfaceCuller([...ground.children, asphalt, kerbs]);
  for (const object of trackGroup.children) {
    if (!object.userData.overhead) continue;
    overhead.push({ object, bounds: object.userData.overhead.clone().applyMatrix4(object.matrixWorld) });
  }
  return trackGroup;
}
