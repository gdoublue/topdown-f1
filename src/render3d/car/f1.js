import { FORMULA } from "../../car/handling.js";
// F1 赛车 3D 视觉体：2024–2026 地面效应赛车架构，全部程序化曲面放样 + 翼型几何（零外部资源）。
// 车头朝局部 +x；挂载到场景时 rotation.y = -car.angle（2D 画布角度 → three 坐标）。
// 车身几何与 2D 物理包围盒一致（长 5.6m / 宽 2.0m）；轮位与 physics.js 落印坐标严格对齐，
// 刹车印才能精确压在轮胎正下方。
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { controlPrintMap, driverDisplay, updateDriverDisplay } from "./driver.js";
import { createSteeringWheelGeometry } from "./steeringWheel.js";
import { createGloves, createSleeve, createGloveMaterial, poseSleeves } from "./driverGloves.js";
import { mirrorMounts, mirrorHeight, mirrorWidth } from "../mirrors.js";
import { HALO_FRONT, HALO_REAR, HELMET, haloSections } from "./formulaCockpit.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { CAR_LIVERIES } from "../../car/render.js";
import {
  _up, _one, mergeBucket, loftRings, makeSuperSection, buildSweptAirfoil,
  numberTexture, createBrakeGlow, disposeBrakeGlow,
} from "./shared.js";

export const id = "f1";

const WHEEL_R = 0.36;
const EXHAUST_Y = 0.386;
const { frontX: WHEEL_FRONT_X, rearX: WHEEL_REAR_X, frontZ: WHEEL_FRONT_Z, rearZ: WHEEL_REAR_Z,
  frontW: WHEEL_FRONT_W, rearW: WHEEL_REAR_W } = FORMULA;

/* ================= 车轮与轮胎专用高精细几何 ================= */

// 18 寸圆弧胎肩轮胎，两个侧壁共用一个材质组。
function createProfiledTireGeometry(R, W, treadWidth, radialSegs = 56) {
  const hw = treadWidth * 0.5;
  const rRim = R * 0.63;
  const shW = W * 0.135;
  const rShoulder = R * 0.93;

  // 1) 胎面（包含圆润胎肩）：带完整 UV 的回转体
  const treadProfile = [
    [-hw, rShoulder],
    [-hw + shW * 0.10, R * 0.966],
    [-hw + shW * 0.34, R * 0.986],
    [-hw + shW, R * 0.996],
    [0, R],
    [hw - shW, R * 0.996],
    [hw - shW * 0.34, R * 0.986],
    [hw - shW * 0.10, R * 0.966],
    [hw, rShoulder],
  ];
  const lathePts = treadProfile.map(([ty, tr]) => new THREE.Vector2(tr, ty));
  const treadGeo = new THREE.LatheGeometry(lathePts, radialSegs);
  // U 沿滚动方向，V 按真实胎宽分配，避免在密集的胎肩截面上压缩磨痕。
  const { position, uv } = treadGeo.attributes;
  for (let i = 0; i < position.count; i++) uv.setY(i, 0.5 + position.getY(i) / treadWidth);

  // 2) 左右胎壁（从 rRim 到 rShoulder，带微鼓弧度与平面 UV 供倍耐力彩色胎壁贴图映射）
  const makeSidewall = (sideSign) => {
    const g = new THREE.RingGeometry(rRim * 0.96, rShoulder * 1.002, radialSegs, 3);
    const pos = g.attributes.position;
    const uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i), py = pos.getY(i);
      const rad = Math.hypot(px, py);
      const u = Math.max(0, Math.min(1, (rad - rRim) / (rShoulder - rRim)));
      const bulge = Math.sin(u * Math.PI) * (W / 2 - hw);
      const yPos = sideSign * (hw + bulge);
      pos.setXYZ(i, px, yPos, -py * sideSign);
      uv.setXY(i, 0.5 + (px / (R * 2.02)), 0.5 + (py / (R * 2.02)));
    }
    g.computeVertexNormals();
    return g;
  };

  const walls = mergeGeometries([makeSidewall(1), makeSidewall(-1)]);
  const merged = mergeGeometries([treadGeo, walls], true);
  treadGeo.dispose(); walls.dispose();
  return merged;
}

// 接地点的天空反光受路面遮挡。用相对轮心的世界高度，让暗区保持在轮底，磨痕仍随胎旋转。
function tireContactShading(shader) {
  shader.vertexShader = "varying float vWheelHeight;\n" + shader.vertexShader.replace(
    "#include <begin_vertex>",
    `#include <begin_vertex>
     vWheelHeight = (mat3(modelMatrix) * position).y;`,
  );
  shader.fragmentShader = "varying float vWheelHeight;\n" + shader.fragmentShader.replace(
    "#include <opaque_fragment>",
    `outgoingLight *= mix(0.045, 1.0, smoothstep(-0.35, -0.08, vWheelHeight));
     #include <opaque_fragment>`,
  );
}

// 18 寸封闭轮毂盖。凹入的中心锁孔和两道环形折线用同一条回转截面生成。
function createAeroWheelCoverGeometry(R, W) {
  const rim = R * 0.637;
  const recess = [
    [0.006, -0.038], [0.034, -0.038], [0.04, -0.036],
    [0.045, -0.019], [0.05, -0.016], [0.057, -0.016],
    [0.063, -0.019], [0.082, -0.022], [rim * 0.72, -0.013],
    [rim * 0.88, -0.004], [rim * 0.905, -0.008], [rim * 0.93, -0.005],
    [rim * 0.975, 0.002], [rim, 0.001], [rim, -0.016],
    // 翻过内侧轮缘，接到刹车鼓后方，驾驶位不能从胎壁和刹车鼓之间看穿车轮。
    [rim, -W + 0.006], [rim - 0.008, -W + 0.001], [rim - 0.016, -W + 0.003],
    [rim - 0.027, -W + 0.017], [rim - 0.034, -W + 0.05],
    [rim - 0.034, -0.026], [rim - 0.052, -0.023],
  ].reverse().map(([r, offset]) => new THREE.Vector2(r, W * 0.5 + offset));
  return new THREE.LatheGeometry(recess, 48).rotateX(Math.PI / 2);
}

// 刹车通风盘 + 卡钳 + 碳纤维刹车鼓 + 前轮眉导流翼（挂在转向节 steer 组上，随前轮转向但不随轮胎自转）
function createUprightBrakeGeometry(R, W, isFront, zSgn = 1) {
  const carbonParts = [];
  const discParts = [];
  const caliperParts = [];

  // 内部碳纤维刹车鼓（Cake-tin）封闭轮腔
  const drum = new THREE.CylinderGeometry(R * 0.52, R * 0.50, W * 0.78, 22);
  drum.rotateX(Math.PI / 2);
  drum.translate(0, 0, -zSgn * 0.01);
  carbonParts.push(drum);

  // 刹车通风盘（位于轮毂内侧间隙，重刹时发红光）
  const disc = new THREE.CylinderGeometry(R * 0.46, R * 0.46, 0.032, 24);
  disc.rotateX(Math.PI / 2);
  disc.translate(0, 0, -zSgn * W * 0.24);
  discParts.push(disc);

  // 六活塞制动卡钳
  const cal = new THREE.BoxGeometry(0.13, 0.22, 0.075);
  cal.translate(isFront ? -R * 0.34 : R * 0.34, 0.03, -zSgn * W * 0.24);
  caliperParts.push(cal);

  if (isFront) {
    // 2022–2026 F1 标志性前轮上方导流眉翼（Wheel Wake Deflector / Wheel Brow）
    const browPts = [];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      const ang = 0.34 + t * 1.4;
      const point = (offset, lateral) => {
        const rad = R + 0.021 + offset;
        return [Math.cos(ang) * rad, Math.sin(ang) * rad, -zSgn * W * lateral];
      };
      browPts.push([
        point(0, 0.54), point(0.013, 0.54),
        point(0.018, 0.29 - t * 0.04), point(0.011, 0.29 - t * 0.04),
      ]);
    }
    carbonParts.push(loftRings(browPts, true, true, true));
    const strut = new THREE.BoxGeometry(0.068, 0.215, 0.018);
    strut.translate(-0.022, R * 0.77, -zSgn * W * 0.51);
    carbonParts.push(strut);
  } else {
    // 后轮内侧紧凑刹车导管小翼（收纳于轮毂内侧，不超出轮胎后缘）
    for (let k = 0; k < 2; k++) {
      const fin = new THREE.BoxGeometry(0.085, 0.010, 0.065);
      fin.rotateZ(-0.18);
      fin.translate(-0.04, -0.03 + k * 0.055, -zSgn * W * 0.40);
      carbonParts.push(fin);
    }
  }

  return {
    carbon: mergeBucket(carbonParts),
    disc: mergeBucket(discParts),
    caliper: mergeBucket(caliperParts),
  };
}

// 头盔、面罩和胶边采用同一组水平截面。下巴前伸，后脑收进头枕，避免球壳穿出面罩。
function createHelmet() {
  // 相对头部中心的高度、后缘 X、前缘 X、横向半宽
  const profile = [
    [-0.119, -0.082, 0.13, 0.085], [-0.11, -0.119, 0.158, 0.11],
    [-0.076, -0.15, 0.17, 0.125], [-0.032, -0.165, 0.158, 0.131],
    [-0.005, -0.168, 0.148, 0.132], [0.003, -0.168, 0.146, 0.132],
    [0.035, -0.161, 0.14, 0.13], [0.052, -0.153, 0.134, 0.127],
    [0.061, -0.148, 0.131, 0.124], [0.078, -0.136, 0.119, 0.115],
    [0.101, -0.11, 0.095, 0.093], [0.12, -0.077, 0.059, 0.065],
    [0.13, -0.044, 0.021, 0.033], [0.133, -0.018, -0.004, 0.007],
  ];
  function section([y, back, front, half], gap = 0, arc = Math.PI) {
    const closed = arc === Math.PI;
    return Array.from({ length: closed ? 40 : 25 }, (_, i) => {
      const a = arc * (2 * i / (closed ? 40 : 24) - 1);
      return [(front + back) / 2 + ((front - back) / 2 + gap) * Math.cos(a),
        y, (half + gap) * Math.sin(a)];
    });
  }
  const shell = loftRings(profile.map(p => section(p)), true, true, true);
  const visor = loftRings(profile.slice(5, 8).map(p => section(p, 0.005, 1.46)), false);
  // 沿盔壳插值，避免下巴通风口和侧面饰带在转头时露缝。
  function shellBand(row, t, arc) {
    const p = profile[row].map((n, i) => THREE.MathUtils.lerp(n, profile[row + 1][i], t));
    return section(p, 0.002, arc);
  }
  const trim = [
    loftRings(profile.slice(4, 9).map(p => section(p, 0.0025, 1.55)), false),
    loftRings([shellBand(1, 0.48, Math.PI), shellBand(1, 0.78, Math.PI)]),
    loftRings([shellBand(2, 0.1, 0.36), shellBand(2, 0.32, 0.31)], false),
    loftRings([shellBand(2, 0.42, 0.26), shellBand(2, 0.55, 0.24)], false),
  ];
  // 侧面饰带从下颌向后脑上扬，避开面罩铰链。
  const stripe = [0.28, 0.48].map(t => {
    const upper = shellBand(3, t, 2.61);
    return shellBand(2, t, 2.61).map((point, i) => {
      const rise = THREE.MathUtils.smoothstep(-point[0], -0.115, 0.14);
      return point.map((v, k) => THREE.MathUtils.lerp(v, upper[i][k], rise));
    });
  });
  for (const start of [0, 15]) trim.push(loftRings(stripe.map(r => r.slice(start, start + 10)), false));
  for (const s of [-1, 1]) {
    trim.push(new THREE.CylinderGeometry(0.012, 0.012, 0.006, 14)
      .rotateX(Math.PI / 2).translate(-0.005, 0.022, s * 0.134));
    trim.push(new RoundedBoxGeometry(0.046, 0.009, 0.016, 2, 0.004)
      .rotateZ(-0.39).translate(0.052, 0.118, s * 0.033));
  }
  return { helmet: shell, visor, helmetTrim: mergeBucket(trim) };
}

const G = {
  tireF: createProfiledTireGeometry(WHEEL_R, WHEEL_FRONT_W, 0.305),
  tireR: createProfiledTireGeometry(WHEEL_R, WHEEL_REAR_W, 0.405),
  coverF: createAeroWheelCoverGeometry(WHEEL_R, WHEEL_FRONT_W),
  coverR: createAeroWheelCoverGeometry(WHEEL_R, WHEEL_REAR_W),
  // 远车的轮胎仍按原有胎宽、胎面贴图与转向节运动，封闭轮毂盖只保留外形。
  distantTireF: createProfiledTireGeometry(WHEEL_R, WHEEL_FRONT_W, 0.305, 20),
  distantTireR: createProfiledTireGeometry(WHEEL_R, WHEEL_REAR_W, 0.405, 20),
  distantCoverF: new THREE.CylinderGeometry(0.228, 0.228, WHEEL_FRONT_W, 20).rotateX(Math.PI / 2),
  distantCoverR: new THREE.CylinderGeometry(0.228, 0.228, WHEEL_REAR_W, 20).rotateX(Math.PI / 2),
  rimRing: new THREE.RingGeometry(WHEEL_R * 0.608, WHEEL_R * 0.630, 48),
  wheelNut: new THREE.LatheGeometry([
    new THREE.Vector2(0.033, -0.014), new THREE.Vector2(0.033, 0.007),
    new THREE.Vector2(0.029, 0.012), new THREE.Vector2(0.019, 0.012),
    new THREE.Vector2(0.016, 0.009), new THREE.Vector2(0.016, -0.014),
  ], 12).rotateX(Math.PI / 2),
  uprightFP: createUprightBrakeGeometry(WHEEL_R, WHEEL_FRONT_W, true, 1),
  uprightFN: createUprightBrakeGeometry(WHEEL_R, WHEEL_FRONT_W, true, -1),
  uprightRP: createUprightBrakeGeometry(WHEEL_R, WHEEL_REAR_W, false, 1),
  uprightRN: createUprightBrakeGeometry(WHEEL_R, WHEEL_REAR_W, false, -1),
  ...createHelmet(),
  steerWheel: createSteeringWheelGeometry(),
  gloves: createGloves(),
  sleeve: createSleeve(),
  finNumber: new THREE.PlaneGeometry(0.23, 0.26),
  flame: new THREE.ConeGeometry(0.042, 0.34, 12, 1, true).rotateZ(Math.PI / 2).translate(-0.17, 0, 0),
};

/* ================= 程序化 F1 车体（2024–2026 地面效应赛车架构） =================
   形状只构建一次跨车共享（按材质桶合并成静态网格，极致省 draw call）；
   材质逐车独立（支持多色分区涂装、清漆高光、碳纤维编织纹与幽灵车透明度）。
   坐标约定：x 向前（+2.8 车头），y 向上，z 向右；地面 y=0。 */

const NOSE_STATIONS = [
  // [x, yBot, yTop, wBot, wTop, yMidFrac, wMidScale]
  [2.68, 0.195, 0.235, 0.042, 0.034, 0.50, 1.02], // 鼻锥最前尖端
  [2.52, 0.185, 0.275, 0.078, 0.068, 0.48, 1.04], // 前翼吊柱挂载区
  [2.20, 0.185, 0.355, 0.125, 0.112, 0.48, 1.05], // 鼻锥中段
  [1.82, 0.180, 0.445, 0.172, 0.155, 0.50, 1.06], // 前轮轴线隔舱（前悬挂挂载点）
  [1.42, 0.165, 0.550, 0.215, 0.195, 0.52, 1.06], // 驾驶舱前风挡前沿
  // 前围和鼻锥同一张曲面，环绕 Halo 前脚后向座舱内收。
  [1.16, 0.155, 0.625, 0.241, 0.222, 0.52, 1.07],
  [1.07, 0.152, 0.654, 0.25, 0.231, 0.52, 1.08],
  [1.035, 0.151, 0.657, 0.254, 0.234, 0.52, 1.08],
  [1.008, 0.150, 0.646, 0.256, 0.236, 0.52, 1.08],
  [0.986, 0.150, 0.619, 0.258, 0.238, 0.52, 1.08],
  [0.90, 0.150, 0.610, 0.267, 0.245, 0.52, 1.08],
  [0.52, 0.145, 0.555, 0.305, 0.275, 0.50, 1.08], // 座舱中部
  [0.05, 0.145, 0.575, 0.310, 0.265, 0.50, 1.07], // 座舱后沿/头枕区
  [-0.35, 0.145, 0.560, 0.280, 0.210, 0.48, 1.06], // 油箱段
  [-0.95, 0.145, 0.515, 0.230, 0.145, 0.45, 1.05], // 引擎盖中段
  [-1.65, 0.150, 0.440, 0.165, 0.095, 0.45, 1.04], // 可乐瓶收尾段
];

function sampleMonocoqueAt(x) {
  if (x >= NOSE_STATIONS[0][0]) return NOSE_STATIONS[0];
  for (let i = 0; i < NOSE_STATIONS.length - 1; i++) {
    const a = NOSE_STATIONS[i], b = NOSE_STATIONS[i + 1];
    if (x <= a[0] && x >= b[0]) {
      const t = (a[0] - x) / Math.max(1e-5, a[0] - b[0]);
      return a.map((va, idx) => va + (b[idx] - va) * t);
    }
  }
  return NOSE_STATIONS[NOSE_STATIONS.length - 1];
}

// 把车队字样直接映射到可调翼片的背面。UV 沿弦长计算，随翼面弯曲和两端上翘。
function rearFlapGeometry() {
  const span = 1.19, chord = 0.235, angle = -1.0;
  const rise = v => 0.018 * v * v;
  const geo = buildSweptAirfoil(v => ({
    x: -2.55, y: 0.878 + rise(v), z: v * span / 2, chord, angle, thick: 0.10, camber: 0.052,
  }), 28, 20);
  const { position, normal } = geo.attributes;
  const uv = new THREE.BufferAttribute(new Float32Array(position.count * 2), 2);
  for (let i = 0; i < position.count; i++) {
    const v = position.getZ(i) * 2 / span;
    const dx = position.getX(i) + 2.55;
    const dy = position.getY(i) - 0.878 - rise(v);
    const t = 0.5 - (dx * Math.cos(angle) + dy * Math.sin(angle)) / chord;
    // 从驾驶舱一侧看也保持字样正向，前后缘的 UV 过渡在留白区内。
    uv.setXY(i, 0.5 + v * (normal.getX(i) < 0 ? 0.5 : -0.5), t);
  }
  geo.setAttribute("uv", uv);
  return geo;
}

// 车身狭缝小于赛道阴影贴图的分辨率。只在建模时计算侧箱内侧、底板和轮拱附近的遮蔽。
function shadeBody(geometry) {
  const { position } = geometry.attributes;
  const color = new THREE.BufferAttribute(new Uint8Array(position.count * 3), 3, true);
  const smooth = THREE.MathUtils.smoothstep;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = Math.abs(position.getZ(i));
    const deck = (1 - smooth(x, 0.75, 1.32)) * (1 - smooth(y, 0.46, 0.72));
    const spine = deck * (1 - smooth(z, 0.09, 0.39));
    const wheel = 1 - smooth(Math.abs(x - WHEEL_REAR_X), 0.20, 0.95);
    const floor = 1 - smooth(y, 0.15, 0.45);
    const shade = (1 - 0.56 * spine) * (1 - 0.62 * floor) * (1 - 0.57 * wheel * deck);
    color.setXYZ(i, shade, shade, shade);
  }
  geometry.setAttribute("color", color);
  return geometry;
}

let f1GeoCache = null;
function f1PartGeometry() {
  if (f1GeoCache) return f1GeoCache;
  const B = { livery: [], dark: [], accent: [], carbon: [], susp: [], metal: [], glass: [], lens: [], core: [] };

  const push = (name, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    if (x !== 0 || y !== 0 || z !== 0 || rx !== 0 || ry !== 0 || rz !== 0) {
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
        _one,
      );
      geo.applyMatrix4(m);
    }
    B[name].push(geo);
  };

  const box = (name, sx, sy, sz, x, y, z, rx = 0, ry = 0, rz = 0) =>
    push(name, new THREE.BoxGeometry(sx, sy, sz), x, y, z, rx, ry, rz);

  const rod = (name, x1, y1, z1, x2, y2, z2, r = 0.016, scaleX = 1, scaleZ = 1) => {
    const a = new THREE.Vector3(x1, y1, z1);
    const b = new THREE.Vector3(x2, y2, z2).sub(a);
    const len = b.length();
    const g = new THREE.CylinderGeometry(r, r, len, 8);
    if (scaleX !== 1 || scaleZ !== 1) g.scale(scaleX, 1, scaleZ);
    g.applyMatrix4(new THREE.Matrix4().compose(
      new THREE.Vector3(x1, y1, z1).addScaledVector(b, 0.5),
      new THREE.Quaternion().setFromUnitVectors(_up, b.normalize()),
      _one,
    ));
    B[name].push(g);
  };

  const side = (name, shape, depth, bevel, z0 = 0) => {
    const g = new THREE.ExtrudeGeometry(shape, {
      depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel,
      bevelSegments: 2, curveSegments: 16,
    });
    g.translate(0, 0, z0 - depth / 2);
    B[name].push(g);
  };

  const plan = (name, shape, depth, bevel, topY) => {
    const g = new THREE.ExtrudeGeometry(shape, {
      depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel,
      bevelSegments: 2, curveSegments: 16,
    });
    g.rotateX(Math.PI / 2);
    g.translate(0, topY - bevel, 0);
    B[name].push(g);
  };

  /* ---- 1. 3D 连续放样单体壳 + 垂坠鼻锥 + 引擎盖可乐瓶尾椎 ---- */
  {
    const monoRings = NOSE_STATIONS.map(([x, yBot, yTop, wBot, wTop, yMidFrac, wMidScale]) =>
      makeSuperSection(x, yBot, yTop, wBot, wTop, yMidFrac, wMidScale, 28)
    );
    // 座舱内收出凹槽，保留两侧肩线，避免单体壳上表面穿过方向盘。
    for (const ring of monoRings) {
      if (ring[0][0] < 0.05 || ring[0][0] > 0.9) continue;
      for (const point of ring) {
        if (Math.abs(point[2]) < 0.19) point[1] = Math.min(point[1], 0.36);
      }
    }
    push("livery", loftRings(monoRings, true, true, true));

    // 鼻锥前端冷却进气孔
    box("carbon", 0.04, 0.022, 0.055, 2.67, 0.215, 0, 0, 0, -0.18);

    // 鼻锥顶部至座舱前沿的车队流线拉花饰条
    const stripeRings = [];
    for (let i = 0; i <= 16; i++) {
      const x = 2.55 - (i / 16) * 1.48;
      const st = sampleMonocoqueAt(x);
      const yTop = st[2] + 0.003;
      const sw = 0.026 + (1 - i / 16) * 0.022;
      stripeRings.push([
        [x, yTop - 0.004, -sw],
        [x, yTop + 0.002, -sw * 0.5],
        [x, yTop + 0.002, sw * 0.5],
        [x, yTop - 0.004, sw],
      ]);
    }
    // 车号区域留出底漆，避免饰条和号码争抢深度。
    push("accent", loftRings(stripeRings.slice(0, 6), true, true, true));
    push("accent", loftRings(stripeRings.slice(8), true, true, true));

    // 鼻锥上的空速管做成低矮的前向探头，安装脚嵌入车壳。
    rod("carbon", 1.73, 0.453, 0, 1.716, 0.494, 0, 0.004, 1.8, 0.75);
    rod("metal", 1.716, 0.494, 0, 1.792, 0.494, 0, 0.0025);
  }

  /* ---- 2. 引擎盖高耸背脊 + 进气空箱（Airbox / Roll Hoop）+ T-Cam + 鲨鱼鳍 + 排气系统 ---- */
  {
    const airboxStations = [
      [0.145, 0.50, 0.988, 0.145, 0.115, 0.55, 1.08],
      [0.025, 0.51, 1.005, 0.160, 0.105, 0.52, 1.08],
      [-0.45, 0.48, 0.79, 0.140, 0.068, 0.48, 1.05],
      [-1.05, 0.43, 0.555, 0.115, 0.042, 0.45, 1.04],
      [-1.70, 0.37, 0.455, 0.085, 0.028, 0.45, 1.02],
      [-2.25, 0.33, 0.395, 0.062, 0.022, 0.45, 1.00],
    ];
    const abRings = airboxStations.map(s => makeSuperSection(...s, 32));
    push("livery", loftRings(abRings, true, true, true));

    // 顶部碳纤维罩随进气箱横截面收束到鲨鱼鳍，边线贴合罩面。
    const spine = abRings.slice(0, 4).map(ring => [30, 31, 0, 1, 2].map(i => {
      const [x, y, z] = ring[i];
      return [x, y + 0.002, z];
    }));
    push("carbon", loftRings(spine, false));
    for (let i = 1; i < spine.length; i++) {
      for (const edge of [0, 4]) rod("accent", ...spine[i - 1][edge], ...spine[i][edge], 0.0035);
    }

    // 防滚架进气口外缘向前卷起，再翻回内腔，形成有厚度的唇口。
    const inlet = [
      makeSuperSection(0.135, 0.806, 0.979, 0.118, 0.063),
      makeSuperSection(0.17, 0.814, 0.968, 0.108, 0.058),
      makeSuperSection(0.177, 0.82, 0.962, 0.101, 0.053),
      makeSuperSection(0.174, 0.828, 0.954, 0.093, 0.048),
      makeSuperSection(0.15, 0.833, 0.95, 0.089, 0.045),
    ];
    push("livery", loftRings(inlet));
    push("carbon", loftRings([makeSuperSection(0.14, 0.822, 0.958, 0.1, 0.055), inlet.at(-1)], true, false, true));
    box("livery", 0.026, 0.148, 0.009, 0.162, 0.888, 0);

    // 鲨鱼鳍导流板（Shark Fin）+ 顶缘车队拉花饰边
    const finShape = new THREE.Shape();
    finShape.moveTo(-0.18, 0.64);
    finShape.lineTo(-0.18, 0.775);
    finShape.quadraticCurveTo(-0.95, 0.745, -1.65, 0.685);
    finShape.lineTo(-1.96, 0.645);
    finShape.lineTo(-1.90, 0.42);
    finShape.lineTo(-0.18, 0.52);
    finShape.closePath();
    side("dark", finShape, 0.011, 0.003, 0);
    const finTrim = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-0.18, 0.775, 0),
      new THREE.Vector3(-0.95, 0.745, 0),
      new THREE.Vector3(-1.65, 0.685, 0),
    );
    push("accent", new THREE.TubeGeometry(finTrim, 12, 0.006, 6));
    rod("accent", -1.65, 0.685, 0, -1.96, 0.645, 0, 0.006);

    // T-Cam 的立柱嵌入防滚架顶面。
    push("carbon", new RoundedBoxGeometry(0.086, 0.07, 0.026, 2, 0.009), 0.045, 1.02, 0, 0, 0, -0.15);
    push("carbon", new RoundedBoxGeometry(0.075, 0.024, 0.28, 2, 0.01), 0.05, 1.052, 0);
    for (const s of [-1, 1]) {
      rod("susp", 0.01, 1.052, s * 0.13, 0.105, 1.052, s * 0.13, 0.016);
      rod("accent", 0.076, 1.052, s * 0.13, 0.092, 1.052, s * 0.13, 0.0165);
    }

    // 变速箱外壳连接后悬挂、尾翼吊柱和排气隔热罩。
    const casing = [
      [-1.42, 0.155, 0.465, 0.185, 0.148],
      [-1.94, 0.152, 0.442, 0.167, 0.132],
      [-2.23, 0.155, 0.422, 0.126, 0.108],
      [-2.495, 0.190, 0.412, 0.092, 0.088],
    ];
    push("carbon", loftRings(casing.map(s => makeSuperSection(...s)), true, true, true));
    for (const sign of [-1, 1]) {
      for (const x of [WHEEL_REAR_X - 0.18, WHEEL_REAR_X + 0.18]) {
        for (const y of [0.19, 0.412]) {
          rod("susp", x, y, sign * 0.09, x, y, sign * 0.178, 0.032, 1.5, 0.82);
          rod("metal", x, y, sign * 0.17, x, y, sign * 0.185, 0.016);
        }
      }
      // 半轴万向节防尘套
      for (let k = 0; k < 4; k++) {
        const z = sign * (0.18 + k * 0.019);
        rod("susp", WHEEL_REAR_X, 0.35, z, WHEEL_REAR_X, 0.35, z + sign * 0.017, 0.044 - k * 0.004);
      }
    }

    // 薄壁排气管：外筒、卷边、暗色内壁和退入管内的底面。
    const exhaust = (x, y, z, r) => {
      const segments = r > 0.03 ? 28 : 12;
      // 排气热变色沿筒身分布，管口和焊缝保留金属本色。
      const temper = [0x887779, 0x9da3bc, 0xd7b489, 0x968270, 0x706b66].map(c => new THREE.Color(c));
      const outer = new THREE.CylinderGeometry(r, r * 1.13, 0.205, segments, temper.length - 1, true);
      const tint = new THREE.BufferAttribute(new Uint8Array(outer.attributes.position.count * 3), 3, true);
      for (let i = 0; i < tint.count; i++) {
        const c = temper[Math.floor(i / (segments + 1))];
        tint.setXYZ(i, c.r, c.g, c.b);
      }
      outer.setAttribute("color", tint);
      push("metal", outer, x + 0.1025, y, z, 0, 0, Math.PI / 2);
      const inner = new THREE.LatheGeometry([
        new THREE.Vector2(r * 0.93, 0), new THREE.Vector2(r * 0.75, -0.09),
      ], segments);
      push("susp", inner, x, y, z, 0, 0, Math.PI / 2);
      push("susp", new THREE.CircleGeometry(r * 0.76, segments), x + 0.089, y, z, 0, -Math.PI / 2);
      push("metal", new THREE.TorusGeometry(r * 0.965, r * 0.055, 5, segments), x, y, z, 0, Math.PI / 2);
    };
    exhaust(-2.66, EXHAUST_Y, 0, 0.054);
    for (const sign of [-1, 1]) {
      exhaust(-2.614, 0.351, sign * 0.073, 0.017);
      box("susp", 0.18, 0.022, 0.02, -2.48, 0.339, sign * 0.067);
    }
    for (const x of [-2.605, -2.53]) {
      push("metal", new THREE.TorusGeometry(0.056 + (x + 2.605) * 0.034, 0.0025, 5, 28), x, EXHAUST_Y, 0, 0, Math.PI / 2);
    }
  }

  /* ---- 3. 3D 下切侧箱（RB20/SF-24 高唇口 + 深下切腰线 + 下洗斜坡 + 可乐瓶收腰 + 散热百叶窗） ---- */
  for (const sgn of [1, -1]) {
    const spStations = [
      // [x, zInner, zOuterTop, zOuterMid, zOuterBot, yBot, yMid, yTop]
      [1.08, 0.22, 0.58, 0.62, 0.44, 0.24, 0.38, 0.495],
      [0.78, 0.22, 0.62, 0.67, 0.45, 0.18, 0.35, 0.505],
      [0.25, 0.21, 0.60, 0.65, 0.48, 0.16, 0.33, 0.480],
      [-0.35, 0.19, 0.53, 0.59, 0.46, 0.155, 0.30, 0.435],
      [-0.95, 0.16, 0.42, 0.48, 0.39, 0.155, 0.27, 0.375],
      [-1.48, 0.12, 0.29, 0.34, 0.28, 0.16, 0.24, 0.320],
      [-1.88, 0.09, 0.18, 0.21, 0.18, 0.17, 0.22, 0.280],
    ];

    const spRings = spStations.map(([x, zi, zt, zm, zb, yb, ym, yt]) => {
      const ring = [
        [x, yt - 0.018, sgn * zi],
        [x, yt + 0.009, sgn * (zi + (zt - zi) * 0.30)],
        [x, yt + 0.014, sgn * (zi + (zt - zi) * 0.66)],
        [x, yt + 0.004, sgn * (zi + (zt - zi) * 0.91)],
        [x, yt - 0.012, sgn * zt],
        [x, yt - (yt - ym) * 0.24, sgn * ((zt + zm) * 0.5)],
        [x, ym + (yt - ym) * 0.45, sgn * (zm * 0.98)],
        [x, ym, sgn * zm],
        [x, yb + (ym - yb) * 0.35, sgn * ((zm + zb) * 0.52)],
        [x, yb, sgn * zb],
        [x, yb, sgn * zi],
      ];
      return sgn > 0 ? ring : ring.slice().reverse();
    });
    push("livery", loftRings(spRings, true, true, true));

    // 侧箱侧面涂装色块（还原 2D 涂装的 side 撞色侧板与腰线）
    // 沿侧箱肩线拉出双色包边，随进气口向后收束。
    for (let k = 1; k < spStations.length; k++) {
      const [x, , z, , , , , y] = spStations[k];
      const [px, , pz, , , , , py] = spStations[k - 1];
      rod("accent", px, py - 0.012, sgn * pz, x, y - 0.012, sgn * z, 0.005);
    }
    const sideAccentRings = spStations.slice(0, 5).map(([x, , zt, zm, zb, yb, ym, yt]) => {
      const ring = [
        [x, yt - 0.022, sgn * (zt + 0.004)],
        [x, ym, sgn * (zm + 0.005)],
        [x, yb + 0.045, sgn * ((zm + zb) * 0.52 + 0.004)],
        [x, ym + 0.02, sgn * (zm - 0.02)],
      ];
      return sgn > 0 ? ring : ring.slice().reverse();
    });
    push("dark", loftRings(sideAccentRings, true, true, true));

    // 下切区碳纤维面板和随截面变化的窄腰线。
    const undercut = spStations.slice(1).map(([x, , , zm, zb, yb, ym]) => {
      const mid = (zm + zb) * 0.52;
      return [
        [x, ym, sgn * (zm + 0.008)],
        [x, yb + (ym - yb) * 0.35, sgn * (mid + 0.008)],
        [x, yb, sgn * (zb + 0.006)],
        [x, yb + 0.025, sgn * (zb - 0.03)],
      ];
    });
    push("carbon", loftRings(undercut, true, true, true));
    for (let k = 1; k < undercut.length; k++) {
      rod("metal", ...undercut[k - 1][0], ...undercut[k][0], 0.005);
    }
    // 侧箱进气口的下缘向外侧抬起，过渡到下切的腰线。
    const intake = (x, scale) => [
      [0.272, 0.472], [0.313, 0.481], [0.536, 0.483], [0.564, 0.476],
      [0.574, 0.459], [0.569, 0.424], [0.549, 0.404], [0.334, 0.348],
      [0.289, 0.351], [0.27, 0.377],
    ].map(([z, y]) => [x, 0.422 + scale * (y - 0.422), sgn * (0.423 + scale * (z - 0.423))]);
    push("livery", loftRings([
      intake(1.067, 1.15), intake(1.117, 1.06), intake(1.125, 1),
      intake(1.121, 0.94), intake(1.084, 0.9),
    ]));
    push("carbon", loftRings([intake(1.074, 1), intake(1.086, 1.03)], true, false, true));

    // 侧箱前上唇延伸风刀（Overbite Inlet Lip）
    push("carbon", loftRings([
      makeSuperSection(1.04, 0.494, 0.521, 0.174, 0.172),
      makeSuperSection(1.13, 0.489, 0.514, 0.184, 0.180),
      makeSuperSection(1.19, 0.488, 0.499, 0.163, 0.157),
    ], true, true, true), 0, 0, sgn * 0.42);

    // 侧箱前外侧竖直涡流发生器（SIS 侧面防撞翼/迎风刀）
    const vane = new THREE.Shape();
    vane.moveTo(0.929, 0.135);
    vane.lineTo(1.154, 0.135);
    vane.quadraticCurveTo(1.138, 0.314, 1.065, 0.354);
    vane.lineTo(0.991, 0.353);
    vane.closePath();
    side("carbon", vane, 0.009, 0.002, sgn * 0.618);
    box("accent", 0.116, 0.009, 0.05, 1.031, 0.353, sgn * 0.608, 0, -sgn * 0.14, 0);

    // 顺侧箱的坡度和收腰布置散热片，后缘略高，开口朝向车尾。
    const ventSection = (x, lift) => {
      const t = (0.25 - x) / 0.60;
      const height = 0.480 - t * 0.045 + lift;
      const inner = 0.327 - t * 0.034, outer = 0.47 - t * 0.065;
      return [
        [x, height + 0.009, sgn * inner],
        [x - 0.035, height + 0.010, sgn * outer],
        [x - 0.035, height - 0.002, sgn * outer],
        [x, height - 0.002, sgn * inner],
      ];
    };
    for (let k = 0; k < 9; k++) {
      const x = 0.33 - k * 0.097;
      push("carbon", loftRings([ventSection(x, 0.001), ventSection(x - 0.059, 0.016)], true, true, true));
    }
  }

  /* ---- 4. 文丘里地面效应底板（Venturi Floor）+ 导流栅 + 卷边刀锋翼 + 立体多通道扩散器 ---- */
  {
    const floorShape = new THREE.Shape();
    floorShape.moveTo(1.78, -0.18);
    floorShape.lineTo(1.32, -0.24);
    floorShape.lineTo(1.12, -0.66);
    floorShape.lineTo(-1.35, -0.68);
    floorShape.quadraticCurveTo(-1.88, -0.64, -2.05, -0.48);
    floorShape.lineTo(-2.05, 0.48);
    floorShape.quadraticCurveTo(-1.88, 0.64, -1.35, 0.68);
    floorShape.lineTo(1.12, 0.66);
    floorShape.lineTo(1.32, 0.24);
    floorShape.lineTo(1.78, 0.18);
    floorShape.quadraticCurveTo(1.92, 0.00, 1.78, -0.18);
    plan("carbon", floorShape, 0.032, 0.008, 0.142);

    // 前分流器茶盘（T-Tray / Bib）+ 金属防拉杆
    box("carbon", 0.48, 0.020, 0.34, 1.65, 0.108, 0, 0, 0, -0.03);
    rod("metal", 1.78, 0.115, 0, 1.68, 0.21, 0, 0.007);

    // 底板外缘卷边刀锋翼（Floor Edge Wing）+ 金属拉杆 + 边缘拉花色带
    for (const sgn of [1, -1]) {
      box("carbon", 1.85, 0.022, 0.055, -0.10, 0.135, sgn * 0.705, sgn * 0.24, 0, 0);
      box("accent", 1.65, 0.012, 0.022, -0.08, 0.144, sgn * 0.728, sgn * 0.24, 0, 0);
      for (let f = 0; f < 3; f++) {
        const fz = sgn * (0.34 + f * 0.11);
        box("carbon", 0.36, 0.055, 0.012, 1.08 - f * 0.04, 0.135, fz, 0, -sgn * (0.12 + f * 0.06), 0);
      }
      rod("metal", -0.55, 0.22, sgn * 0.46, -0.55, 0.14, sgn * 0.69, 0.005);
      rod("metal", -1.15, 0.20, sgn * 0.40, -1.15, 0.14, sgn * 0.68, 0.005);
    }

    // 3D 弧形膨胀扩散器顶盖（Rear Diffuser）+ 6 道竖直涡流隔板
    const diffRings = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      const dx = -1.65 - t * 0.80;
      const dy = 0.132 + Math.pow(t, 1.35) * 0.165;
      const dw = 0.52 - t * 0.04;
      diffRings.push([
        [dx, dy, -dw],
        [dx, dy + 0.022, -dw * 0.96],
        [dx, dy + 0.026, 0],
        [dx, dy + 0.022, dw * 0.96],
        [dx, dy, dw],
        [dx, dy - 0.014, dw],
        [dx, dy - 0.010, 0],
        [dx, dy - 0.014, -dw],
      ]);
    }
    push("carbon", loftRings(diffRings, true, true, true));

    for (const z of [-0.46, -0.30, -0.14, 0.14, 0.30, 0.46]) {
      box("carbon", 0.68, 0.125, 0.014, -2.08, 0.195, z, 0, 0, -0.24);
    }
  }

  /* ---- 5. 座舱内构（下沉式座舱浴盆 + 防撞头枕护颈 + 车手肩部与双手 + 流线型 Halo + 双臂后视镜） ---- */
  {
    box("carbon", 0.93, 0.08, 0.46, 0.53, 0.39, 0);
    // 座舱肩线从防滚架脚向前收窄。彩色外壳和深色护颈共用上缘，后端托住 Halo。
    const shoulders = [
      // X、上沿高度、内宽的一半、外宽的一半
      [-0.41, 0.519, 0.072, 0.139], [-0.19, 0.613, 0.104, 0.218],
      [-0.05, 0.687, 0.118, 0.258],
      [0.07, 0.726, 0.148, 0.272], [0.17, 0.726, 0.15, 0.274],
      [0.265, 0.71, 0.152, 0.269], [0.415, 0.682, 0.158, 0.265],
      [0.55, 0.657, 0.17, 0.26], [0.74, 0.637, 0.18, 0.252],
      [0.89, 0.626, 0.184, 0.24], [1.015, 0.616, 0.139, 0.217],
      [1.12, 0.569, 0.103, 0.19], [1.265, 0.488, 0.093, 0.153],
    ];
    for (const s of [-1, 1]) {
      const shell = [], cushion = [];
      for (const [x, y, inner, outer] of shoulders) {
        const seam = outer - 0.029;
        shell.push([
          [x, 0.43, s * inner], [x, 0.426, s * (outer + 0.018)],
          [x, y - 0.061, s * outer], [x, y - 0.022, s * (outer - 0.007)],
          [x, y - 0.009, s * (outer - 0.015)], [x, y, s * seam],
          [x, y - 0.022, s * (inner + 0.01)],
        ]);
        cushion.push([
          [x, y - 0.035, s * seam], [x, y, s * seam], [x, y + 0.004, s * (seam - 0.008)],
          [x, y + 0.004, s * (inner + 0.012)], [x, y - 0.004, s * inner],
          [x, y - 0.095, s * inner], [x, y - 0.105, s * (inner + 0.012)],
        ]);
      }
      push("livery", loftRings(shell, true, true, true));
      push("carbon", loftRings(cushion, true, true, true));
    }
    push("susp", new RoundedBoxGeometry(0.146, 0.31, 0.346, 3, 0.048), 0.129, 0.63, 0, 0, 0, 0.08);
    // 肩部、颈托和上臂沉入围垫下方，前臂单独跟随手腕。
    push("susp", loftRings([
      makeSuperSection(0.26, 0.398, 0.56, 0.14, 0.14),
      makeSuperSection(0.365, 0.38, 0.61, 0.156, 0.161),
      makeSuperSection(0.475, 0.366, 0.574, 0.16, 0.148),
      makeSuperSection(0.594, 0.355, 0.518, 0.136, 0.115),
      makeSuperSection(0.77, 0.353, 0.449, 0.119, 0.092),
    ], true, true, true));
    push("susp", new THREE.CylinderGeometry(0.085, 0.104, 0.109, 18), 0.373, 0.589, 0);
    for (const s of [-1, 1]) {
      rod("dark", 0.45, 0.509, s * 0.115, 0.68, 0.462, s * 0.133, 0.054);
      // 安全带顺肩颈和胸口下垂。
      const strap = new THREE.CatmullRomCurve3([
        [0.315, 0.549, 0.114], [0.364, 0.596, 0.099], [0.48, 0.566, 0.07],
        [0.59, 0.51, 0.055], [0.702, 0.435, 0.034],
      ].map(([x, y, z]) => new THREE.Vector3(x, y, s * z)));
      push("dark", loftRings(strap.getPoints(9).map(({ x, y, z }) => [
        [x, y - 0.017, z - 0.024], [x, y, z - 0.024], [x, y, z + 0.024], [x, y - 0.017, z + 0.024],
      ]), true, true, true));
    }
    // 方向盘背后的仪表隔板。
    push("carbon", new RoundedBoxGeometry(0.081, 0.223, 0.35, 3, 0.035), 1.032, 0.501, 0);
    const rim = new THREE.CatmullRomCurve3([
      [0.764, 0.621, -0.204], [0.896, 0.62, -0.182], [0.965, 0.625, -0.14],
      [0.991, 0.632, 0], [0.965, 0.625, 0.14], [0.896, 0.62, 0.182], [0.764, 0.621, 0.204],
    ].map(p => new THREE.Vector3(...p)));
    push("carbon", new THREE.TubeGeometry(rim, 40, 0.012, 10));
    push("livery", new THREE.TubeGeometry(rim, 40, 0.0025, 6), 0, 0.011, 0);

    // 各机位共用同一套实体 Halo，无需切换时隐藏支柱或重建材质。
    const { arch, trim, stay } = haloSections();
    push("carbon", loftRings(arch, true, true, true));
    push("livery", new THREE.TubeGeometry(new THREE.CatmullRomCurve3(trim), 88, 0.0028, 6));
    push("carbon", loftRings(stay, true, true, true));
    const [fx, fy] = HALO_FRONT, [rx, ry, rz] = HALO_REAR;
    for (const s of [-1, 1]) {
      push("carbon", new RoundedBoxGeometry(0.11, 0.028, 0.078, 2, 0.012), rx, ry - 0.004, s * rz);
      for (const dx of [-0.036, 0.036]) {
        push("metal", new THREE.CylinderGeometry(0.005, 0.006, 0.003, 8), rx + dx, ry + 0.01, s * (rz - 0.013));
      }
      rod("metal", fx, fy, s * 0.011, fx, fy, s * 0.016, 0.005);
    }

    // 镜面、镜框和镜壳使用同一个局部坐标系，支架在镜框内侧与底部承托。
    for (const { side: s, pose } of mirrorMounts) {
      const shell = new RoundedBoxGeometry(0.092, mirrorHeight + 0.023, mirrorWidth + 0.03, 2, 0.029);
      const frame = new RoundedBoxGeometry(0.038, mirrorHeight + 0.016, mirrorWidth + 0.018, 2, 0.012);
      const glass = new RoundedBoxGeometry(0.008, mirrorHeight + 0.002, mirrorWidth + 0.002, 2, 0.004);
      push("livery", shell.translate(0.06, 0.002, 0).applyMatrix4(pose));
      push("carbon", frame.translate(0.025, 0, 0).applyMatrix4(pose));
      push("glass", glass.translate(0.005, 0, 0).applyMatrix4(pose));
      const inside = new THREE.Vector3(0.046, -0.027, -0.079 * s).applyMatrix4(pose);
      const base = new THREE.Vector3(0.059, -0.023, 0.04 * s).applyMatrix4(pose);
      rod("carbon", 0.987, 0.513, s * 0.214, ...inside.toArray(), 0.009, 1.55, 0.58);
      rod("carbon", 0.768, 0.443, s * 0.49, ...base.toArray(), 0.01, 1.52, 0.55);
    }
  }

  /* ---- 6. 四层三维后掠鸥翼前翼（Swept Gull-Wing Front Wing）+ 外洗曲面端板 + 鹅颈鼻柱 ---- */
  {
    // 1) 主翼（Mainplane）
    push("carbon", buildSweptAirfoil(v => {
      const av = Math.abs(v);
      const gull = 0.022 * Math.sin(av * Math.PI * 0.85);
      const sweep = -0.14 * Math.pow(av, 1.45);
      return {
        x: 2.60 + sweep,
        y: 0.112 + gull,
        z: v * 0.90,
        chord: 0.26 * (1 - 0.18 * av),
        thick: 0.11,
        angle: -0.05,
        camber: 0.06,
      };
    }, 30, 14));

    // 2) 第二层翼片（Flap 2）
    push("carbon", buildSweptAirfoil(v => {
      const av = Math.abs(v);
      const gull = 0.024 * Math.sin(av * Math.PI * 0.85);
      const sweep = -0.15 * Math.pow(av, 1.45);
      return {
        x: 2.47 + sweep,
        y: 0.152 + gull,
        z: v * 0.90,
        chord: 0.20 * (1 - 0.15 * av),
        thick: 0.10,
        angle: -0.14,
        camber: 0.08,
      };
    }, 28, 12));

    // 3) 第三层翼片（Flap 3）
    push("livery", buildSweptAirfoil(v => {
      const av = Math.abs(v);
      const gull = 0.022 * Math.sin(av * Math.PI * 0.85);
      const sweep = -0.12 * Math.pow(av, 1.45);
      return {
        x: 2.36 + sweep,
        y: 0.198 + gull,
        z: v * 0.90,
        chord: 0.17 * (1 - 0.15 * av),
        thick: 0.10,
        angle: -0.23,
        camber: 0.09,
      };
    }, 28, 12));

    // 4) 第四层可调主翼片（Upper Flap，中央留出鼻锥通道）
    for (const sgn of [-1, 1]) {
      push("carbon", buildSweptAirfoil(u => {
        const av = 0.16 + (u + 1) * 0.5 * 0.74;
        const gull = 0.018 * Math.sin(av * Math.PI * 0.85);
        const sweep = -0.062 * Math.pow(av, 1.45);
        return {
          x: 2.26 + sweep,
          y: 0.246 + gull,
          z: sgn * av,
          chord: 0.145 * (1 - 0.18 * av),
          thick: 0.095,
          angle: -0.32,
          camber: 0.10,
        };
      }, 14, 12));
    }

    // 翼片调节支码、鼻锥挂柱、3D 外洗曲面端板与风刀
    for (const sgn of [1, -1]) {
      for (const zPos of [0.32, 0.58, 0.78]) {
        box("metal", 0.06, 0.035, 0.008, 2.35 - zPos * 0.08, 0.21, sgn * zPos, 0, 0, -0.22);
      }
      box("livery", 0.16, 0.12, 0.022, 2.48, 0.185, sgn * 0.085, 0, 0, 0.18);

      const epShape = new THREE.Shape();
      epShape.moveTo(2.153, 0.105);
      epShape.lineTo(2.546, 0.105);
      epShape.quadraticCurveTo(2.624, 0.107, 2.592, 0.161);
      epShape.bezierCurveTo(2.532, 0.259, 2.438, 0.301, 2.268, 0.324);
      epShape.lineTo(2.158, 0.333);
      epShape.quadraticCurveTo(2.127, 0.332, 2.132, 0.296);
      epShape.closePath();
      side("carbon", epShape, 0.012, 0.003, sgn * 0.905);

      push("accent", buildSweptAirfoil(v => ({
        x: 2.365 - 0.022 * v, y: 0.228 + 0.005 * v, z: sgn * (0.932 + 0.03 * v),
        chord: 0.202 - 0.023 * v, thick: 0.049, angle: -0.31, camber: 0.028,
      }), 4, 8));
      box("carbon", 0.415, 0.012, 0.068, 2.362, 0.104, sgn * 0.923);
    }
  }

  /* ---- 7. 勺形尾翼（Spoon Rear Wing）+ DRS 上翼片 + 过顶式鹅颈吊柱 + 双层梁翼 + 吸能盒 ---- */
  {
    // 1) 勺形下凹尾翼主翼
    push("carbon", buildSweptAirfoil(v => {
      const av = Math.abs(v);
      const spoon = 0.030 * av * av;
      const sweep = -0.04 * av * av;
      return {
        x: -2.42 + sweep,
        y: 0.722 + spoon,
        z: v * 0.595,
        chord: 0.335 * (1 - 0.10 * av),
        thick: 0.13,
        angle: -0.27,
        camber: 0.11,
      };
    }, 24, 14));

    // 2) 可调翼片独立映射涂装，后缘压条和铰点沿翼片定位。
    for (const sign of [-1, 1]) {
      const strip = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(-2.614, 0.977, 0),
        new THREE.Vector3(-2.614, 0.977, sign * 0.297),
        new THREE.Vector3(-2.614, 0.995, sign * 0.595),
      );
      push("livery", new THREE.TubeGeometry(strip, 10, 0.0065, 6));
      rod("metal", -2.565, 0.897, sign * 0.57, -2.565, 0.897, sign * 0.62, 0.014);
    }
    // 3) 中央 DRS 作动器整流罩 + 过顶式鹅颈刀锋支架（侧视流线轮廓挤出，精准贴合车尾与主翼上表面）
    box("carbon", 0.14, 0.058, 0.042, -2.46, 0.835, 0, 0, 0, -0.18);
    {
      const neckShape = new THREE.Shape();
      neckShape.moveTo(-1.98, 0.40);
      neckShape.quadraticCurveTo(-2.14, 0.65, -2.26, 0.815);
      neckShape.quadraticCurveTo(-2.36, 0.835, -2.45, 0.775);
      neckShape.lineTo(-2.45, 0.745);
      neckShape.quadraticCurveTo(-2.34, 0.775, -2.28, 0.735);
      neckShape.quadraticCurveTo(-2.18, 0.56, -2.10, 0.37);
      neckShape.closePath();
      for (const sgn of [-1, 1]) {
        side("carbon", neckShape, 0.014, 0.003, sgn * 0.065);
      }
    }

    // 4) 尾翼弧形端板 + 外侧导流条（严格收纳在端板轮廓内，不探出后缘）
    const rwShape = new THREE.Shape();
    rwShape.moveTo(-2.18, 0.44);
    rwShape.bezierCurveTo(-2.16, 0.81, -2.26, 0.94, -2.47, 0.978);
    rwShape.quadraticCurveTo(-2.57, 1.00, -2.62, 0.998);
    rwShape.quadraticCurveTo(-2.733, 0.975, -2.733, 0.895);
    rwShape.lineTo(-2.733, 0.696);
    rwShape.bezierCurveTo(-2.55, 0.668, -2.59, 0.55, -2.52, 0.44);
    rwShape.closePath();
    const flash = new THREE.Shape();
    flash.moveTo(-2.212, 0.725);
    flash.quadraticCurveTo(-2.25, 0.916, -2.475, 0.960);
    flash.lineTo(-2.641, 0.980);
    flash.quadraticCurveTo(-2.411, 0.918, -2.212, 0.725);
    for (const sgn of [1, -1]) {
      side("carbon", rwShape, 0.015, 0.004, sgn * 0.602);
      side("dark", flash, 0.002, 0, sgn * 0.614);
      rod("accent", -2.236, 0.718, sgn * 0.614, -2.527, 0.902, sgn * 0.614, 0.005);
      for (let k = 0; k < 3; k++) {
        box("susp", 0.20, 0.012, 0.009, -2.355 - k * 0.02, 0.597 - k * 0.048, sgn * 0.614, 0, 0, -0.22);
      }
    }

    // 5) 双层梁翼（Dual-Element Beam Wing）
    push("carbon", buildSweptAirfoil(v => ({
      x: -2.38, y: 0.465 + v * v * 0.016, z: v * 0.596, chord: 0.18, thick: 0.10, angle: -0.25, camber: 0.08,
    }), 16, 10));
    push("carbon", buildSweptAirfoil(v => ({
      x: -2.48, y: 0.530 + v * v * 0.028, z: v * 0.596, chord: 0.15, thick: 0.10, angle: -0.42, camber: 0.09,
    }), 16, 10));

    // 6) 尾部碳纤维防撞吸能盒 + FIA 中央尾灯与端板 LED 嵌入式碳纤维灯框
    box("carbon", 0.34, 0.155, 0.105, -2.46, 0.245, 0, 0, 0, -0.04);
    box("susp", 0.036, 0.161, 0.104, -2.625, 0.245, 0);
    const diode = (x, y, z, radius) => {
      push("lens", new THREE.CircleGeometry(radius, 10), x - 0.0025, y, z, 0, -Math.PI / 2);
      push("core", new THREE.CircleGeometry(radius * 0.52, 8), x - 0.003, y, z, 0, -Math.PI / 2);
    };
    for (let i = -1; i <= 1; i++) {
      for (let j = -2; j <= 2; j++) diode(-2.645, 0.245 + j * 0.028, i * 0.028, 0.0115);
    }
    for (const sgn of [-1, 1]) {
      box("susp", 0.024, 0.205, 0.024, -2.733, 0.795, sgn * 0.602);
      for (let j = -5; j <= 5; j++) diode(-2.747, 0.795 + j * 0.018, sgn * 0.602, 0.007);
    }
  }

  /* ---- 8. 翼型截面双叉臂悬挂（Aero Wishbones）+ 推拉杆 + 转向横拉杆 + 后传动半轴 ---- */
  const buildCornerSuspension = (zSgn, front) => {
    const r = WHEEL_R;
    const hubZ = (front ? WHEEL_FRONT_Z : WHEEL_REAR_Z) - (front ? 0.13 : 0.16);
    const ax = front ? WHEEL_FRONT_X : WHEEL_REAR_X;
    // 前叉臂内端嵌入鼻锥两侧，前端截面比前轴处更低、更窄。
    const ziUp = zSgn * (front ? 0.084 : 0.145);
    const ziLo = zSgn * (front ? 0.104 : 0.165);
    const upY = front ? 0.365 : 0.415;
    const loY = front ? 0.235 : 0.185;

    rod("susp", ax + 0.18, upY, ziUp, ax + 0.02, r + 0.085, zSgn * hubZ, 0.017, 1.85, 0.48);
    rod("susp", ax - 0.18, upY - 0.01, ziUp, ax - 0.02, r + 0.085, zSgn * hubZ, 0.017, 1.85, 0.48);
    rod("susp", ax + 0.17, loY, ziLo, ax + 0.02, r - 0.095, zSgn * hubZ, 0.018, 1.85, 0.48);
    rod("susp", ax - 0.19, loY, ziLo, ax - 0.02, r - 0.095, zSgn * hubZ, 0.018, 1.85, 0.48);

    if (front) {
      rod("susp", ax + 0.08, upY + 0.035, ziUp * 0.92, ax, r - 0.065, zSgn * (hubZ - 0.02), 0.013);
      rod("metal", ax + 0.09, loY + 0.08, ziLo, ax + 0.06, r - 0.02, zSgn * hubZ, 0.011);
    } else {
      rod("susp", ax - 0.12, loY + 0.02, ziLo * 0.90, ax, r + 0.07, zSgn * (hubZ - 0.02), 0.013);
      rod("metal", ax - 0.03, r - 0.01, zSgn * 0.13, ax, r, zSgn * hubZ, 0.022);
    }
  };
  buildCornerSuspension(1, true);
  buildCornerSuspension(-1, true);
  buildCornerSuspension(1, false);
  buildCornerSuspension(-1, false);

  /* ---- 9. 鼻锥曲面车号贴片（精确贴合 3D 放样鼻锥上表面） ---- */
  const numberGeo = (() => {
    const g = new THREE.PlaneGeometry(0.205, 0.39, 14, 8);
    g.rotateZ(Math.PI / 2);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + 1.95;
      const z = pos.getZ(i);
      const st = sampleMonocoqueAt(x);
      const yTop = st[2], wTop = Math.max(0.08, st[4]);
      const zn = Math.min(0.95, Math.abs(z) / wTop);
      const drop = (1 - Math.sqrt(1 - zn * zn)) * 0.045;
      pos.setY(i, yTop - drop + 0.005);
      pos.setX(i, x);
    }
    g.computeVertexNormals();
    return g;
  })();

  // 所有金属件共享材质，非排气部件不染色。
  for (const g of B.metal) {
    if (!g.hasAttribute("color")) {
      const white = new Uint8Array(g.attributes.position.count * 3).fill(255);
      g.setAttribute("color", new THREE.BufferAttribute(white, 3, true));
    }
  }

  // 合并后按每个三角形的主平面投影，圆角顶点不能各自切换投影方向。
  const carbonGeo = mergeBucket(B.carbon);
  const { position, normal } = carbonGeo.attributes;
  const weaveUV = new THREE.BufferAttribute(new Float32Array(position.count * 2), 2);
  for (let i = 0; i < position.count; i += 3) {
    const nx = Math.abs(normal.getX(i) + normal.getX(i + 1) + normal.getX(i + 2));
    const ny = Math.abs(normal.getY(i) + normal.getY(i + 1) + normal.getY(i + 2));
    const nz = Math.abs(normal.getZ(i) + normal.getZ(i + 1) + normal.getZ(i + 2));
    for (let j = i; j < i + 3; j++) {
      const u = nx > ny && nx > nz ? position.getY(j) : position.getX(j);
      const v = nz > ny && nz >= nx ? position.getY(j) : position.getZ(j);
      weaveUV.setXY(j, u, v);
    }
  }
  carbonGeo.setAttribute("uv", weaveUV);
  f1GeoCache = {
    livery: shadeBody(mergeBucket(B.livery)),
    dark: mergeBucket(B.dark),
    accent: mergeBucket(B.accent),
    carbon: carbonGeo,
    susp: mergeBucket(B.susp),
    metal: mergeBucket(B.metal),
    glass: mergeBucket(B.glass),
    lens: mergeBucket(B.lens),
    core: mergeBucket(B.core),
    flap: rearFlapGeometry(),
    number: numberGeo,
  };
  return f1GeoCache;
}

/* ================= 程序化高精贴图 ================= */

// 18 寸倍耐力 P-ZERO 轮胎侧壁：512×512 高清橡胶环纹 + 彩色配方环 + 弧形品牌字
function tireSidewallTexture(compoundColor = "#e1251b") {
  const S = 512;
  const cv = document.createElement("canvas");
  cv.width = S; cv.height = S;
  const c = cv.getContext("2d");
  const cx = S / 2;

  const rg = c.createRadialGradient(cx, cx, S * 0.24, cx, cx, S * 0.50);
  rg.addColorStop(0, "#090a0d");
  rg.addColorStop(0.55, "#15171c");
  rg.addColorStop(0.88, "#101216");
  rg.addColorStop(1, "#0a0b0e");
  c.fillStyle = rg;
  c.fillRect(0, 0, S, S);

  c.strokeStyle = "rgba(255,255,255,0.03)";
  c.lineWidth = 1.5;
  for (let r = S * 0.29; r < S * 0.47; r += 4) {
    c.beginPath(); c.arc(cx, cx, r, 0, Math.PI * 2); c.stroke();
  }

  for (const radius of [0.317, 0.449]) {
    c.strokeStyle = "#292a2c";
    c.lineWidth = 2;
    c.beginPath(); c.arc(cx, cx, S * radius, 0, Math.PI * 2); c.stroke();
  }

  c.strokeStyle = compoundColor;
  c.lineWidth = 7;
  for (let seg = 0; seg < 2; seg++) {
    const baseA = seg * Math.PI;
    c.beginPath();
    c.arc(cx, cx, S * 0.392, baseA + 0.58, baseA + Math.PI - 0.58);
    c.stroke();
  }

  const drawArcText = (str, radius, startAngle, spanAngle, font, color) => {
    c.save();
    c.font = font;
    c.fillStyle = color;
    c.textAlign = "center";
    c.textBaseline = "middle";
    const n = str.length;
    for (let i = 0; i < n; i++) {
      const a = startAngle + ((i + 0.5) / n) * spanAngle;
      c.save();
      c.translate(cx + Math.cos(a) * radius, cx + Math.sin(a) * radius);
      c.rotate(a + Math.PI / 2);
      c.fillText(str[i], 0, 0);
      c.restore();
    }
    c.restore();
  };
  drawArcText("P ZERO", S * 0.392, -0.50, 1, "italic 900 32px Arial, sans-serif", compoundColor);
  drawArcText("PIRELLI", S * 0.392, Math.PI - 0.50, 1, "900 31px Arial, sans-serif", compoundColor);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// 光头胎的纵向擦痕随轮胎滚动。分别控制橡胶颜色和粗糙度，胎肩保留更多橡胶颗粒。
function tireTreadTexture() {
  const width = 1024, height = 256;
  const cv = document.createElement("canvas");
  cv.width = width; cv.height = height;
  const c = cv.getContext("2d");
  const pixels = c.createImageData(width, height);
  let seed = 1729;
  const noise = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296 - 0.5;
  };
  const grain = Float32Array.from({ length: height }, () => noise());
  const roughness = new Uint8Array(width * height * 4);
  for (let x = 0; x < width; x++) {
    const a = x * Math.PI * 2 / width;
    const drift = Math.sin(3 * a) * 0.55 + Math.sin(11 * a) * 0.2;
    for (let y = 0; y < height; y++) {
      const shoulder = THREE.MathUtils.smoothstep(Math.abs((y + 0.5) / height - 0.5), 0.32, 0.50);
      const t = y + drift;
      const streak = grain[y] * 9 + Math.sin(t * 0.37) * 2 + Math.cos(t * 0.14 + a) * 1.8;
      const wear = streak + noise() * (17 + 21 * shoulder);
      const value = 31 - 12 * shoulder + wear;
      const i = (y * width + x) * 4;
      pixels.data[i] = value;
      pixels.data[i + 1] = value;
      pixels.data[i + 2] = value + 1;
      pixels.data[i + 3] = 255;
      // Three 的 roughnessMap 读取绿色通道。
      roughness[i + 1] = Math.min(250, 157 + 43 * shoulder + wear * 2.4);
    }
  }
  c.putImageData(pixels, 0, 0);
  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace;
  const roughnessMap = new THREE.DataTexture(roughness, width, height);
  roughnessMap.flipY = true;
  roughnessMap.generateMipmaps = true;
  roughnessMap.minFilter = THREE.LinearMipmapLinearFilter;
  roughnessMap.magFilter = THREE.LinearFilter;
  roughnessMap.needsUpdate = true;
  for (const tex of [map, roughnessMap]) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.anisotropy = 4;
  }
  return { map, roughnessMap };
}

// 2×2 斜纹碳纤维，每束宽约 2 mm，远处由 mipmap 平滑过渡到石墨灰。
function carbonWeaveTexture() {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 64;
  const c = cv.getContext("2d");
  for (let j = 0; j < 16; j++) {
    for (let i = 0; i < 16; i++) {
      const warp = ((i - j) & 3) < 2;
      c.fillStyle = warp ? "#1b1e22" : "#101216";
      c.fillRect(i * 4, j * 4, 4, 4);
      c.fillStyle = "rgba(0,0,0,0.25)";
      c.fillRect(i * 4, j * 4, warp ? 1 : 4, warp ? 4 : 1);
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(30, 30);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const teamNames = {
  ferrari: "FERRARI", redbull: "RED BULL", aston: "ASTON MARTIN", mercedes: "MERCEDES", cyber: "AI MOTOR",
};
const flapTextures = new Map();
function flapTexture(livery) {
  const label = teamNames[livery] || "GRAND PRIX";
  if (flapTextures.has(label)) return flapTextures.get(label);
  const cv = document.createElement("canvas");
  cv.width = 1024; cv.height = 192;
  const c = cv.getContext("2d");
  c.fillStyle = "#16191d";
  c.fillRect(0, 0, cv.width, cv.height);
  c.fillStyle = "#f5f5f2";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.font = "900 148px Arial, sans-serif";
  const tracking = label.length > 9 ? 9 : 21;
  const width = c.measureText(label).width + tracking * (label.length - 1);
  c.translate(512, 104);
  c.scale(830 / width, 1);
  let x = -width / 2;
  for (const ch of label) {
    const w = c.measureText(ch).width;
    c.fillText(ch, x + w / 2, 0);
    x += tracking + w;
  }
  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  flapTextures.set(label, map);
  return map;
}

// 车底遮蔽按实车坐标烘焙，给外侧胎肩留出完整的柔边，不在平面边界截断。
const shadowLength = 6.4, shadowWidth = 3.2;
function formulaShadowTexture() {
  const cv = document.createElement("canvas");
  cv.width = 256; cv.height = 128;
  const c = cv.getContext("2d");
  c.translate(cv.width / 2, cv.height / 2);
  c.scale(cv.width / shadowLength, cv.height / shadowWidth);
  const patch = (x, z, rx, rz, opacity) => {
    c.save();
    c.translate(x, z);
    c.scale(rx, rz);
    c.globalAlpha = opacity;
    const fade = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    fade.addColorStop(0, "#040508");
    fade.addColorStop(0.48, "#040508cc");
    fade.addColorStop(1, "#04050800");
    c.fillStyle = fade;
    c.fillRect(-1, -1, 2, 2);
    c.restore();
  };
  patch(-0.28, 0, 2.42, 1.04, 0.9);
  patch(-1.97, 0, 1.17, 1.03, 0.74);
  patch(1.65, 0, 1.26, 0.73, 0.60);
  patch(2.37, 0, 0.65, 1.21, 0.59);
  for (const sign of [-1, 1]) {
    for (const [x, z, width] of [
      [WHEEL_FRONT_X, WHEEL_FRONT_Z, WHEEL_FRONT_W],
      [WHEEL_REAR_X, WHEEL_REAR_Z, WHEEL_REAR_W],
    ]) {
      patch(x, z * sign, 0.60, width * 0.5 + 0.27, 0.72);
      patch(x, z * sign, 0.255, width * 0.72, 0.98);
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const F1_TEX = {
  sidewall: tireSidewallTexture("#e1251b"),
  tread: tireTreadTexture(),
  carbonWeave: carbonWeaveTexture(),
  contactShadow: formulaShadowTexture(),
  contactShadowGeo: new THREE.PlaneGeometry(shadowLength, shadowWidth).rotateX(-Math.PI / 2),
};

// 创建一辆 F1 的 3D 视觉体（形状跨车共享，材质逐车独立）
export function create(car) {
  // 解析车队涂装配色表（兼容 car.customLivery、CAR_LIVERIES[car.livery] 与纯色 car.color）
  const preset = (car && car.livery && CAR_LIVERIES[car.livery]) ? CAR_LIVERIES[car.livery] : null;
  const liv = car && car.customLivery ? { ...(preset || {}), ...car.customLivery } : preset;

  const baseColor = new THREE.Color(car.color || (liv && (liv.color || (liv.grad && liv.grad[1]))) || "#e02424");
  const darkColor = (liv && liv.side)
    ? new THREE.Color(liv.side)
    : baseColor.clone().multiplyScalar(0.42);
  const accentColor = (liv && liv.wing)
    ? new THREE.Color(liv.wing)
    : baseColor.clone().offsetHSL(0.08, 0.15, 0.22);
  const helmetColor = (liv && liv.helmet)
    ? new THREE.Color(liv.helmet)
    : baseColor.clone().offsetHSL(0.45, 0.18, 0.12);
  const numColorStr = (liv && liv.numColor) || "#f5f6f8";

  // 保持原涂装色相，压低高亮 UI 色中的白色分量，为日光和清漆反射留出余量。
  const pigment = (color, level) => {
    const white = Math.min(color.r, color.g, color.b);
    const chroma = Math.max(color.r, color.g, color.b) - white;
    return color.addScalar(-white * chroma * 0.88).multiplyScalar(level);
  };
  const livery = new THREE.MeshPhysicalMaterial({
    color: pigment(baseColor, 0.51), vertexColors: true, metalness: 0.38, roughness: 0.28,
    clearcoat: 0.24, clearcoatRoughness: 0.12, specularIntensity: 0.40,
  });
  const liveryDark = new THREE.MeshPhysicalMaterial({
    color: pigment(darkColor, 0.38), metalness: 0.45, roughness: 0.28,
    clearcoat: 0.30, clearcoatRoughness: 0.15, specularIntensity: 0.5,
  });
  const accentMat = new THREE.MeshPhysicalMaterial({
    color: accentColor.multiplyScalar(0.64), metalness: 0.32, roughness: 0.25,
    clearcoat: 0.65, clearcoatRoughness: 0.15,
  });
  const carbon = new THREE.MeshStandardMaterial({
    map: F1_TEX.carbonWeave, metalness: 0.32, roughness: 0.40,
  });
  const suspMat = new THREE.MeshStandardMaterial({
    color: 0x202227, metalness: 0.50, roughness: 0.31,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0xaaa398, vertexColors: true, metalness: 0.86, roughness: 0.30,
  });
  const flapMat = new THREE.MeshStandardMaterial({
    map: flapTexture(car.livery), metalness: 0.12, roughness: 0.42,
  });
  const brakeMat = new THREE.MeshStandardMaterial({
    color: 0x48080c, emissive: 0x380306, emissiveIntensity: 0.38, metalness: 0.18, roughness: 0.22,
  });
  const brakeCoreMat = new THREE.MeshBasicMaterial({
    color: 0xffb86c,
    transparent: true,
    opacity: 0.28,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  brakeCoreMat.userData.baseAlpha = 0.28;
  const discMat = new THREE.MeshStandardMaterial({
    color: 0x3b4048, emissive: 0x000000, metalness: 0.78, roughness: 0.34,
  });

  const geo = f1PartGeometry();
  const root = new THREE.Group();
  // 簧上车体独立成组：支持高速加减速俯仰（Pitch）与过弯微侧倾（Roll）物理姿态
  const chassis = new THREE.Group();
  root.add(chassis);

  const bodyMesh = (g, mat, parent = chassis) => {
    const m = new THREE.Mesh(g, mat);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  bodyMesh(geo.livery, livery);
  bodyMesh(geo.dark, liveryDark);
  bodyMesh(geo.accent, accentMat);
  bodyMesh(geo.carbon, carbon);
  bodyMesh(geo.susp, suspMat);
  bodyMesh(geo.metal, metalMat);
  bodyMesh(geo.flap, flapMat);

  // 车手头盔 + 镀膜护目镜（放入可随转向微偏头的 headGroup）
  const helmetMat = new THREE.MeshPhysicalMaterial({
    color: helmetColor, metalness: 0.25, roughness: 0.22, clearcoat: 0.9, clearcoatRoughness: 0.1,
  });
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: 0x101520, emissive: 0x113763, emissiveIntensity: 0.24,
    metalness: 0.95, roughness: 0.06, clearcoat: 1.0,
  });
  const headGroup = new THREE.Group();
  headGroup.position.set(...HELMET);
  bodyMesh(G.helmet, helmetMat, headGroup);
  bodyMesh(G.visor, visorMat, headGroup);
  const helmetTrim = bodyMesh(G.helmetTrim, suspMat, headGroup);
  chassis.add(headGroup);

  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x91aabb, metalness: 0.9, roughness: 0.09,
  });
  bodyMesh(geo.glass, glassMat);

  const steerWheelGroup = new THREE.Group();
  steerWheelGroup.position.set(0.897, 0.545, 0);
  steerWheelGroup.rotation.order = "ZXY";
  steerWheelGroup.rotation.z = -0.42;
  bodyMesh(G.steerWheel.frame, carbon, steerWheelGroup);
  const gloveMat = createGloveMaterial(livery.color);
  bodyMesh(G.gloves, gloveMat, steerWheelGroup);
  const sleeves = [bodyMesh(G.sleeve, gloveMat), bodyMesh(G.sleeve, gloveMat)];
  poseSleeves(sleeves, steerWheelGroup);
  const steerScreenMat = new THREE.MeshBasicMaterial({ map: driverDisplay, toneMapped: false });
  const screen = new THREE.Mesh(G.steerWheel.face, steerScreenMat);
  // 细小硬件仅在车手视角渲染，随屏幕一起预编译、切换和隐藏。
  const controlMat = new THREE.MeshStandardMaterial({
    map: controlPrintMap, vertexColors: true, roughness: 0.48, metalness: 0.2,
  });
  screen.add(new THREE.Mesh(G.steerWheel.controls, controlMat));
  screen.visible = false;
  steerWheelGroup.add(screen);
  chassis.add(steerWheelGroup);

  // 整车灯珠合并为透镜和灯芯两个网格，沿用制动力、幽灵透明度和光晕动画。
  chassis.add(new THREE.Mesh(geo.lens, brakeMat), new THREE.Mesh(geo.core, brakeCoreMat));
  const brakeGlowObj = createBrakeGlow(chassis, [
    { pos: new THREE.Vector3(-2.655, 0.245, 0), size: 0.29, coreSize: 0.10, aspectX: 0.85, aspectY: 1.4 },
    ...[-1, 1].map(sign => ({
      pos: new THREE.Vector3(-2.754, 0.795, sign * 0.602),
      size: 0.20, coreSize: 0.07, aspectX: 0.46, aspectY: 2.35,
    })),
  ], {
    color: 0xff1606,
    coreColor: 0xff6034,
    lightPower: 0.54,
    lightDistance: 2.5,
    groundRoot: root,
    poolLength: 1.35,
    idleGlow: 0,
  });

  // 中央排气管降挡回火蓝橙尾焰（重刹降挡瞬态爆燃闪烁）
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0xff8822,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  flameMat.userData.baseAlpha = 0;
  const exhaustFlame = new THREE.Mesh(G.flame, flameMat);
  exhaustFlame.position.set(-2.655, EXHAUST_Y, 0);
  exhaustFlame.visible = false;
  chassis.add(exhaustFlame);

  // 车底地面效应接触暗影（Contact AO Shadow：锚定四轮接地斑与文丘里底板暗区）
  const aoMat = new THREE.MeshBasicMaterial({
    map: F1_TEX.contactShadow,
    transparent: true,
    opacity: 0.98,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  aoMat.userData.baseAlpha = 0.98;
  const aoShadow = new THREE.Mesh(F1_TEX.contactShadowGeo, aoMat);
  aoShadow.position.y = 0.005;
  aoShadow.renderOrder = 1;
  root.add(aoShadow);

  // 鼻锥车号贴片 + 鲨鱼鳍两侧车号贴片
  const number = car.number ?? liv?.num ?? 1;
  const numMat = new THREE.MeshStandardMaterial({
    map: numberTexture(number, numColorStr),
    roughness: 0.44,
    alphaTest: 0.35,
    side: THREE.FrontSide,
  });
  chassis.add(new THREE.Mesh(geo.number, numMat));
  // 侧鳍使用深色副涂装，浅色车身的暗色车号在此换成白字。
  const finMat = new THREE.Color(numColorStr).getHSL({}).l < 0.45
    ? new THREE.MeshStandardMaterial({ map: numberTexture(number), roughness: 0.44, alphaTest: 0.35 })
    : numMat;
  for (const sgn of [1, -1]) {
    const finPlate = new THREE.Mesh(G.finNumber, finMat);
    finPlate.position.set(-1.12, 0.608, sgn * 0.009);
    if (sgn < 0) finPlate.rotation.y = Math.PI;
    chassis.add(finPlate);
  }

  // 四轮总成：steer 组（前轮转向 + 刹车鼓/发光刹车盘/前轮眉翼）→ spin 组（圆肩轮胎 + 18寸轮毂导流罩 + 锁止螺母）
  const tread = F1_TEX.tread, sidewall = F1_TEX.sidewall;
  const wheels = { steer: [], spin: [] };
  const fineParts = [helmetTrim, steerWheelGroup, ...sleeves];
  const wheelDetails = [];
  const tireMat = new THREE.MeshStandardMaterial(tread);
  const wallMat = new THREE.MeshStandardMaterial({ map: sidewall, roughness: 0.66 });
  tireMat.onBeforeCompile = wallMat.onBeforeCompile = tireContactShading;
  const coverMat = new THREE.MeshStandardMaterial({ color: 0x222328, metalness: 0.65, roughness: 0.37 });
  const nutMat = new THREE.MeshStandardMaterial({ color: 0x928675, metalness: 0.85, roughness: 0.28 });

  const allMats = [
    livery, liveryDark, accentMat, carbon, suspMat, metalMat, flapMat,
    brakeMat, brakeCoreMat, discMat, helmetMat, visorMat, steerScreenMat, numMat,
    tireMat, wallMat, coverMat, nutMat, aoMat, glassMat, gloveMat, controlMat,
  ];
  if (finMat !== numMat) allMats.push(finMat);

  const mkWheel = (x, z, front) => {
    const w = front ? WHEEL_FRONT_W : WHEEL_REAR_W;
    const tireGeo = front ? G.tireF : G.tireR;
    const coverGeo = front ? G.coverF : G.coverR;
    const uprightGeo = front
      ? (z >= 0 ? G.uprightFP : G.uprightFN)
      : (z >= 0 ? G.uprightRP : G.uprightRN);

    const steer = new THREE.Group();
    steer.position.set(x, WHEEL_R, z);

    // 转向节静态组件（刹车鼓、发光刹车盘、卡钳、前轮眉导流翼）：无负向缩放，确保法线全部朝外
    const upright = new THREE.Group();
    const uCarbon = new THREE.Mesh(uprightGeo.carbon, carbon);
    uCarbon.castShadow = true;
    const uDisc = new THREE.Mesh(uprightGeo.disc, discMat);
    const uCal = new THREE.Mesh(uprightGeo.caliper, accentMat);
    upright.add(uCarbon, uDisc, uCal);
    steer.add(upright);

    // 旋转车轮组件
    const spin = new THREE.Group();
    const tire = new THREE.Mesh(tireGeo, [tireMat, wallMat]);
    tire.rotation.x = Math.PI / 2;
    tire.castShadow = true;
    tire.receiveShadow = true;

    // 外侧 18 寸轮毂导流罩 + 车队色装饰环 + 中央锁止螺母
    const outSign = z >= 0 ? 1 : -1;
    const coverOut = new THREE.Mesh(coverGeo, coverMat);
    if (outSign < 0) coverOut.rotation.y = Math.PI;

    const ringOut = new THREE.Mesh(G.rimRing, accentMat);
    ringOut.position.z = outSign * (w * 0.5 + 0.003);
    if (outSign < 0) ringOut.rotation.y = Math.PI;

    const nutOut = new THREE.Mesh(G.wheelNut, nutMat);
    nutOut.position.z = outSign * (w * 0.5 - 0.019);
    if (outSign < 0) nutOut.rotation.y = Math.PI;

    spin.add(tire, coverOut, ringOut, nutOut);
    fineParts.push(ringOut, nutOut, uDisc, uCal);
    wheelDetails.push(
      { mesh: tire, near: tireGeo, far: front ? G.distantTireF : G.distantTireR },
      { mesh: coverOut, near: coverGeo, far: front ? G.distantCoverF : G.distantCoverR },
    );
    steer.add(spin);
    root.add(steer);

    wheels.steer.push({ group: steer, front });
    wheels.spin.push(spin);
  };
  mkWheel(WHEEL_FRONT_X, WHEEL_FRONT_Z, true);
  mkWheel(WHEEL_FRONT_X, -WHEEL_FRONT_Z, true);
  mkWheel(WHEEL_REAR_X, WHEEL_REAR_Z, false);
  mkWheel(WHEEL_REAR_X, -WHEEL_REAR_Z, false);

  root.userData = {
    wheels,
    fineParts, wheelDetails, distant: false,
    wheelR: WHEEL_R,
    brakeMat,
    brakeCoreMat,
    brakeGlowObj,
    brakeGlow: 0,
    discMat,
    brakeHeat: 0,
    exhaustFlame,
    flameMat,
    aoShadow,
    kerbLift: 0,
    chassis,
    headGroup,
    screen,
    steerWheelGroup,
    sleeves,
    f1Roll: 0,
    f1Pitch: 0,
    allMats,
    spinAngle: 0,
    lastAlpha: null,
  };
  return root;
}

// 只隐藏会穿过眼点的头盔。对手和车外视角不需要刷新方向盘仪表。
export function setDriverView(root, car, blend, distant = false) {
  const u = root.userData;
  if (distant !== u.distant) {
    u.distant = distant;
    for (const part of u.fineParts) part.visible = !distant;
    for (const { mesh, near, far } of u.wheelDetails) mesh.geometry = distant ? far : near;
  }
  u.headGroup.visible = blend < 0.62;
  u.screen.visible = blend > 0.55 && root.visible;
  if (u.screen.visible) updateDriverDisplay(car);
}

// 车型专属每帧动画：刹车盘热辐射 / 排气回火尾焰 / 底盘气动姿态 / 车手与方向盘
export function sync(root, car, ctx) {
  const u = root.userData;
  const dt = ctx.dt ?? 0.016;
  const { spd, kerbKick = 0, ghostA, braking } = ctx;
  // F1 碳陶刹车盘热辐射发光（重刹时升温发亮橙红光，松刹后随气流冷却）
  if (u.discMat) {
    // 相对热量由制动力与车速的乘积累积，随气流冷却。
    const load = ctx.brakeLoad * spd / 48;
    const cooling = 0.23 + spd * 0.006;
    const rate = load + cooling;
    u.brakeHeat += (load / rate - u.brakeHeat) * -Math.expm1(-dt * rate);
    u.discMat.emissive.setRGB(u.brakeHeat * 1.0, u.brakeHeat * 0.22, u.brakeHeat * 0.02);
    u.discMat.emissiveIntensity = u.brakeHeat * 2.4;
  }

  // 排气管高速重刹降挡回火尾焰（Overrun backfire pop）
  if (u.exhaustFlame && u.flameMat) {
    const popActive = braking && spd > 28 && ghostA > 0.5 && Math.sin((car.trackS || 0) * 2.9 + spd * 1.7) > 0.45;
    u.exhaustFlame.visible = popActive;
    if (popActive) {
      const flick = 0.65 + Math.random() * 0.35;
      u.flameMat.opacity = flick * 0.85;
      u.flameMat.color.setRGB(1.0, 0.42 + Math.random() * 0.38, 0.08 + Math.random() * 0.25);
      u.exhaustFlame.scale.set(0.8 + Math.random() * 0.6, 0.85 + Math.random() * 0.3, 0.85 + Math.random() * 0.3);
    }
  }

  // F1 高刚度地面效应底盘动态（高速气动下压力压缩 Aero Squat + 制动俯冲 Dive + 过弯微倾 Roll + 路肩震颤反馈）
  if (u.chassis) {
    const latG = Math.max(0, car.gLat || 0);
    const kerbRollJolt = kerbKick * 0.006;
    const rollTarget = -Math.sign(car.steer || 0) * Math.min(0.028, latG * 0.012) + kerbRollJolt;
    // 高速气动下压力前倾 + 重刹俯冲 / 加速抬头
    const aeroRake = -Math.min(0.005, (spd / 95) * (spd / 95) * 0.005);
    const pitchTarget = Math.max(-0.020, Math.min(0.014, (car.accel || 0) * 0.0012 + aeroRake));
    const k = Math.min(1, dt * 16);
    u.f1Roll += (rollTarget - u.f1Roll) * k;
    u.f1Pitch += (pitchTarget - u.f1Pitch) * k;
    u.chassis.rotation.x = u.f1Roll;
    u.chassis.rotation.z = u.f1Pitch;
    if (ctx.impact) {
      const { x, y } = ctx.impact;
      const ca = Math.cos(car.angle), sa = Math.sin(car.angle);
      u.chassis.rotation.x += (y * ca - x * sa) * 0.028;
      u.chassis.rotation.z -= (x * ca + y * sa) * 0.017;
    }
    // 大直道极速（如上海 1.17km 大直道 300+km/h）文丘里底板吸地压缩（最高下沉 6.5mm）
    const aeroSquat = Math.min(0.0065, (spd / 90) * (spd / 90) * 0.0065);
    u.chassis.position.y = -aeroSquat - Math.abs(u.f1Roll) * 0.06;

    const steerKick = kerbKick * 0.045;
    u.steerWheelGroup.rotation.x = THREE.MathUtils.clamp(u.steerVis * 9, -1.35, 1.35) + steerKick;
    poseSleeves(u.sleeves, u.steerWheelGroup);
    if (u.headGroup) {
      u.headGroup.rotation.y = -(car.steer || 0) * 0.42;
      u.headGroup.rotation.x = (car.steer || 0) * 0.12 + kerbRollJolt * 1.8;
    }
  }
}

/* 释放一辆车的独立材质（共享几何、贴图与模板不释放） */
export function dispose(root) {
  (root.userData.allMats || []).forEach(m => m && m.dispose());
  root.userData.flameMat.dispose();
  disposeBrakeGlow(root.userData.brakeGlowObj);
  root.userData.brakeGlowObj = null;
}
