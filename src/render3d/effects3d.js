// 3D 特效：贴地刹车痕、草地尘土/锁胎白烟与 F1 底板钛合金摩擦火花。
import * as THREE from "three";
import { skids, ruts, skidClock, dust, addDust } from "../game/effects.js";
import { canRollOnWheels } from "../car/crash.js";
import { KART } from "../car/handling.js";
import { contactFloor, sampleGroundMeshY, surfaceVersion } from "./track/props.js";
import { impacts, impactVersion } from "../game/impacts.js";
import { projectSkid } from "./skidProjection.js";
import { createKartSkidFlames } from "./kartSkid.js";

const MAX_DUST = 240;
const MAX_SPARKS = 320;   // F1 底板钛合金火花粒子上限

/* ================= 刹车痕：多胎型花纹 + 沥青颗粒穿透 + 热融渐变 + ABS 颤振 ================= */
const skidMat = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  // 直接降低路面反射亮度，保留原有的沥青明暗、阴影和路肩底色。
  blending: THREE.MultiplyBlending,
  premultipliedAlpha: true,
  // 顶点与路面共面，只在深度测试时偏移，不再抬高几何体。
  polygonOffset: true,
  polygonOffsetFactor: -1.75,
  polygonOffsetUnits: -2,
  uniforms: { uClock: { value: 0 } },
  vertexShader: `
    uniform float uClock;
    attribute float aExpiry;
    attribute float aAlpha;
    attribute float aSide;
    attribute float aAlong;
    attribute vec3 aMeta;
    varying float vA;
    varying float vSide;
    varying float vAlong;
    varying vec3 vMeta;
    varying vec2 vWorldXZ;
    void main() {
      float life = aMeta.x > 2.5 ? 1.0 : clamp(aExpiry - uClock, 0.0, 1.0);
      vA = aAlpha * smoothstep(0.0, 0.35, life) * mix(0.85, 1.0, life);
      vSide = aSide;
      vAlong = aAlong;
      vMeta = aMeta;
      vWorldXZ = position.xz;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    varying float vA;
    varying float vSide;
    varying float vAlong;
    varying vec3 vMeta;
    varying vec2 vWorldXZ;

    float hash21(vec2 p) {
      p = fract(p * vec2(127.1, 311.7));
      p += dot(p, p + 34.345);
      return fract(p.x * p.y);
    }

    // 连续平滑值噪声：彻底替代块状 floor() 像素格，还原真实沥青骨料颗粒与橡胶拉丝质感
    float vnoise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
        mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }

    void main() {
      float absS = abs(vSide);
      float across = 1.0 - absS;
      float style = vMeta.x;
      float chatter = vMeta.y;
      float heat = clamp(vMeta.z, 0.0, 1.0);

      // 屏幕空间导数抗锯齿（fwidth）：当高频纹理接近像素采样极限时平滑淡出，彻底杜绝远景与掠射角摩尔纹
      float fwAlong = fwidth(vAlong);
      float fwSide  = fwidth(vSide);
      float fwXZ    = max(fwidth(vWorldXZ.x), fwidth(vWorldXZ.y));
      float alongDetail = 1.0 - smoothstep(0.08, 0.32, fwAlong);
      float fineDetail  = 1.0 - smoothstep(0.018, 0.085, fwXZ);
      float grooveAA    = max(0.045, fwSide * 1.45);

      // 双尺度连续世界空间噪声：宏观压力不均 + 微观沥青石子骨料透底（按视距自动滤除高频）
      float nMacro = vnoise(vWorldXZ * 3.8);
      float nFine = mix(0.5, vnoise(vWorldXZ * 22.0), fineDetail);
      float nStreak = mix(0.5, vnoise(vec2(vAlong * 1.6, vSide * 7.0)), alongDetail);

      // 边缘柔和羽化 + 轻微有机毛边（消除硬切丝带边缘）
      float edgeNoise = (nMacro - 0.5) * 0.08 * fineDetail;
      float edgeFeather = smoothstep(0.0, max(0.24, fwSide * 1.2), across + edgeNoise);

      // 胎型接地压力与花纹分布
      float tread = 1.0;
      vec3 tint;  // 乘到已受光的路面颜色上
      if (style > 2.5) {
        // 3: 草地/泥土车辙（深棕泥土 + 被翻开的草皮边缘）
        float torn = (nMacro - 0.5) * 0.46 + (nFine - 0.5) * 0.28;
        edgeFeather = smoothstep(0.02, max(0.29, fwSide), across + torn);
        float soil = smoothstep(0.34, 0.82, heat + 0.5 * torn - absS * 0.17);
        tread = mix(0.68, 1.16, nFine) * (0.78 + 0.22 * nStreak);
        tint = mix(vec3(0.65, 0.66, 0.38), vec3(0.56, 0.16, 0.065), soil);
      } else {
        if (style < 0.5) {
          // 0: F1 宽光头胎：重刹/弯中胎肩双峰承压（|vSide|≈0.62 处最浓），胎冠细腻纵向橡胶拉丝
          float shoulderDist = (absS - 0.62) / 0.25;
          float shoulderPeak = 0.84 + 0.22 * exp(-shoulderDist * shoulderDist);
          float centerRib = 0.94 + 0.06 * cos(vSide * 6.0) * (1.0 - smoothstep(0.12, 0.45, fwSide));
          tread = shoulderPeak * centerRib * (0.91 + 0.12 * nStreak);
        } else if (style < 1.5) {
          // 1: 高性能街车/超跑电车（SU7 / U9）：四道纵向排水沟槽（带 fwidth 抗锯齿，远景平滑融合）
          float g1 = smoothstep(0.024, 0.024 + grooveAA, abs(absS - 0.21));
          float g2 = smoothstep(0.024, 0.024 + grooveAA, abs(absS - 0.56));
          float grooveVis = 1.0 - smoothstep(0.14, 0.42, fwSide);
          float grooves = mix(1.0, mix(0.32, 1.0, g1 * g2), grooveVis);
          float shoulder = 0.88 + 0.14 * smoothstep(0.45, 0.78, absS);
          tread = grooves * shoulder * (0.91 + 0.10 * nStreak);
        } else {
          // 2: 越野大花纹胎：粗犷横向块状胎齿交替印迹（带 fwidth 衰减，远景无条纹走样）
          float lugPhase = sin(vAlong * 9.5 + (vSide > 0.0 ? 0.0 : 1.45));
          float lugs = mix(0.84, 0.64 + 0.36 * smoothstep(-0.25, 0.45, lugPhase), alongDetail);
          float centerGap = mix(1.0, mix(0.48, 1.0, smoothstep(0.04, 0.04 + grooveAA, absS)), 1.0 - smoothstep(0.14, 0.42, fwSide));
          tread = lugs * centerGap;
        }

        // 制动颤振 / ABS 脉动：仅在近中景清晰呈现，远景自动平滑，杜绝周期条纹摩尔纹
        float pulse = 1.0 - chatter * 0.22 * alongDetail * (0.5 + 0.5 * sin(vAlong * 11.5 + vSide * 1.1));
        tread *= pulse;

        // 沥青骨料颗粒穿透：轻搓时仅挂在沥青石子顶面（显颗粒感），炽热锁胎时融胶填满缝隙变实
        float aggBreak = mix(0.72 + 0.28 * nFine, 0.92 + 0.08 * nFine, heat);
        tread *= aggBreak * (1.0 + (nMacro - 0.5) * 0.18 * alongDetail);

        // 热融色温分级：轻度冷搓呈灰炭色，重刹炽热核心呈深焦黑，胎肩羽化边缘带极细微暗暖棕橡胶底色
        vec3 coldScrub = vec3(0.30, 0.31, 0.35);
        vec3 hotRubber = vec3(0.09, 0.095, 0.11);
        vec3 warmEdge  = vec3(0.17, 0.14, 0.12);
        tint = mix(coldScrub, hotRubber, clamp(heat * 0.85 + vA * 0.35, 0.0, 1.0));
        tint = mix(warmEdge, tint, smoothstep(0.05, 0.38, across));
      }

      float a = min(0.85, vA * edgeFeather * tread);
      if (a < 0.004) discard;
      gl_FragColor = vec4(tint * a, a);
    }`,
});
const STRIDE = 10;
const skidLayer = createMarkLayer(skids);
const rutLayer = createMarkLayer(ruts);
const kartFlames = createKartSkidFlames();

function createMarkLayer(marks) {
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), skidMat);
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;

  // 一段可能被裁成多个三角形。跟随 marks 的先进先出顺序追加，过期时只移动绘制起点。
  // offsets 和 end 以浮点数为单位，使用绝对位置，压紧缓冲区时只需更新 base。
  const pending = [];
  let buffer = null, base = 0, end = 0;
  let offsets = new WeakMap(), version = -1;

  function allocateSkidBuffer(count) {
    const data = new THREE.InterleavedBuffer(new Float32Array(count), STRIDE);
    data.setUsage(THREE.DynamicDrawUsage);
    const geo = new THREE.BufferGeometry();
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
    const attr = (name, size, offset) => geo.setAttribute(name, new THREE.InterleavedBufferAttribute(data, size, offset));
    attr("position", 3, 0);
    attr("aSide", 1, 3);
    attr("aAlong", 1, 4);
    attr("aAlpha", 1, 5);
    attr("aMeta", 3, 6);
    attr("aExpiry", 1, 9);
    mesh.geometry.dispose();
    mesh.geometry = geo;
    return data;
  }

  function skidAlpha(intensity) {
    return Math.min(0.9, Math.pow(intensity, 0.76) * 0.92);
  }

  function update() {
    if (version !== surfaceVersion) {
      version = surfaceVersion;
      offsets = new WeakMap();
      base = end = 0;
    }
    mesh.visible = marks.length > 0;
    if (!mesh.visible) return;
    skidMat.uniforms.uClock.value = skidClock;
    const start = offsets.get(marks[0]) ?? end;
    let firstNew = marks.length;
    while (firstNew > 0 && !offsets.has(marks[firstNew - 1])) firstNew--;
    pending.length = 0;
    for (let i = firstNew; i < marks.length; i++) {
      const s = marks[i];
      offsets.set(s, end + pending.length);
      const alphaA = skidAlpha(s.intensityA), alphaB = skidAlpha(s.intensity);
      projectSkid(s, (x, y, z, side, t) => {
        pending.push(x, y, z, side, s.alongA + t * (s.alongB - s.alongA),
          alphaA + t * (alphaB - alphaA), s.style, s.chatter, s.heat, skidClock + s.life);
      });
    }

    const used = end - start;
    if (!buffer || end - base + pending.length > buffer.array.length) {
      // 尾部空间不足时回收队首。预留余量，满池持续落印时也无需每帧搬移。
      const capacity = buffer?.array.length ?? 0;
      const live = buffer?.array.subarray(start - base, end - base);
      if (!buffer || capacity < (used + pending.length) * 1.25) {
        buffer = allocateSkidBuffer(Math.max(4096 * STRIDE, (used + pending.length) * 2));
      }
      if (used) buffer.array.set(live);
      base = start;
      buffer.clearUpdateRanges();
      if (used) buffer.addUpdateRange(0, used);
    }
    if (pending.length) {
      buffer.array.set(pending, end - base);
      buffer.addUpdateRange(end - base, pending.length);
      buffer.needsUpdate = true;
      end += pending.length;
    }
    mesh.geometry.setDrawRange((start - base) / STRIDE, (end - start) / STRIDE);
  }

  function init(scene) {
    buffer ??= allocateSkidBuffer(4096 * STRIDE);
    mesh.geometry.setDrawRange(0, 0);
    scene.add(mesh);
  }
  return { init, update, mesh, get version() { return version; } };
}

/* ================= 尘土与锁胎白烟：点精灵（支持高程贴合与烟尘分色） ================= */
const dustGeo = new THREE.BufferGeometry();
{
  dustGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(MAX_DUST * 3), 3).setUsage(THREE.DynamicDrawUsage));
  dustGeo.setAttribute("aAlpha", new THREE.BufferAttribute(new Float32Array(MAX_DUST), 1).setUsage(THREE.DynamicDrawUsage));
  dustGeo.setAttribute("aSize", new THREE.BufferAttribute(new Float32Array(MAX_DUST), 1).setUsage(THREE.DynamicDrawUsage));
  dustGeo.setAttribute("aSmoke", new THREE.BufferAttribute(new Float32Array(MAX_DUST), 1).setUsage(THREE.DynamicDrawUsage));
  dustGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
}
const dustMat = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  uniforms: { uScale: { value: 600 } },
  vertexShader: `
    attribute float aAlpha;
    attribute float aSize;
    attribute float aSmoke;
    varying float vA;
    varying float vSmoke;
    uniform float uScale;
    void main() {
      vA = aAlpha;
      vSmoke = aSmoke;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_PointSize = aSize * uScale / max(1.0, -mv.z);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    varying float vA;
    varying float vSmoke;
    void main() {
      float d = length(gl_PointCoord - 0.5);
      if (d > 0.5) discard;
      float soft = 1.0 - smoothstep(0.18, 0.5, d);
      vec3 dustCol = vec3(0.55, 0.56, 0.42);
      vec3 smokeCol = vec3(0.86, 0.88, 0.92);
      vec3 col = mix(dustCol, smokeCol, vSmoke);
      gl_FragColor = vec4(col, vA * soft);
    }`,
});
const dustPoints = new THREE.Points(dustGeo, dustMat);
dustPoints.frustumCulled = false;
dustPoints.renderOrder = 3;

const _dp = dustGeo.getAttribute("position");
const _da = dustGeo.getAttribute("aAlpha");
const _ds = dustGeo.getAttribute("aSize");
const _dsm = dustGeo.getAttribute("aSmoke");

function updateDust() {
  const n = Math.min(dust.length, MAX_DUST);
  const p = _dp.array, a = _da.array, sz = _ds.array, sm = _dsm.array;
  for (let i = 0; i < n; i++) {
    const d = dust[i];
    const baseZ = d.isSmoke ? (d.z || 0) : Math.max(d.z || 0, sampleGroundMeshY(d.x, d.y));
    const age = d.max - d.life;
    p[i * 3] = d.x;
    p[i * 3 + 1] = baseZ + (d.isSmoke ? 0.22 + age * 1.35 : 0.40 + age * 2.1);
    p[i * 3 + 2] = d.y;
    a[i] = (d.isSmoke ? 0.36 : 0.29) * Math.max(0, d.life / d.max);
    sz[i] = d.r * (d.isSmoke ? 2.1 : 1.85);
    sm[i] = d.isSmoke ? 1.0 : 0.0;
  }
  dustGeo.setDrawRange(0, n);
  if (n > 0) {
    _dp.needsUpdate = true;
    _da.needsUpdate = true;
    _ds.needsUpdate = true;
    _dsm.needsUpdate = true;
  }
}

/* ================= F1 底板钛合金摩擦火花（3D 速度拉伸发光丝带 + 地面弹跳物理） =================
   真实 F1 在大直道高速下压力压缩（>245km/h）、重刹俯冲或压上锯齿路缘石时，
   车底 T-tray 与扩散器前缘的钛合金滑块（Titanium Skid Block）会擦出明亮的金橙色火花雨。 */
const sparks = [];
const sparkGeo = new THREE.BufferGeometry();
{
  const pos = new Float32Array(MAX_SPARKS * 4 * 3);
  const uv = new Float32Array(MAX_SPARKS * 4 * 2);
  const alpha = new Float32Array(MAX_SPARKS * 4);
  const idx = new Uint16Array(MAX_SPARKS * 6);
  for (let i = 0; i < MAX_SPARKS; i++) {
    const b = i * 4, j = i * 6;
    idx[j] = b; idx[j + 1] = b + 1; idx[j + 2] = b + 2;
    idx[j + 3] = b; idx[j + 4] = b + 2; idx[j + 5] = b + 3;
    // u: 0 = 火花明亮前端, 1 = 炽热拖尾末端; v: -1..+1 横向宽度
    uv[b * 2] = 0;     uv[b * 2 + 1] = -1;
    uv[(b + 1) * 2] = 0; uv[(b + 1) * 2 + 1] = 1;
    uv[(b + 2) * 2] = 1; uv[(b + 2) * 2 + 1] = 1;
    uv[(b + 3) * 2] = 1; uv[(b + 3) * 2 + 1] = -1;
  }
  sparkGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  sparkGeo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  sparkGeo.setAttribute("aAlpha", new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
  sparkGeo.setIndex(new THREE.BufferAttribute(idx, 1));
  sparkGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
}

const sparkMat = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  side: THREE.DoubleSide,
  vertexShader: `
    attribute float aAlpha;
    varying vec2 vUv;
    varying float vA;
    void main() {
      vUv = uv;
      vA = aAlpha;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    varying vec2 vUv;
    varying float vA;
    void main() {
      float core = 1.0 - abs(vUv.y);
      core = pow(max(0.0, core), 1.6);
      float trail = 1.0 - smoothstep(0.0, 1.0, vUv.x);
      // 钛合金火花色温：前端白炽金黄 -> 中段亮橙 -> 尾部深红橙
      vec3 headCol = vec3(1.0, 0.96, 0.80);
      vec3 midCol  = vec3(1.0, 0.56, 0.12);
      vec3 tailCol = vec3(0.95, 0.22, 0.02);
      vec3 col = mix(headCol, midCol, smoothstep(0.0, 0.45, vUv.x));
      col = mix(col, tailCol, smoothstep(0.45, 1.0, vUv.x));
      float a = vA * core * (0.25 + 0.75 * trail);
      if (a < 0.01) discard;
      gl_FragColor = vec4(col * 1.8, a);
    }`,
});
const sparkMesh = new THREE.Mesh(sparkGeo, sparkMat);
sparkMesh.frustumCulled = false;
sparkMesh.renderOrder = 4;

const _skp = sparkGeo.getAttribute("position");
const _ska = sparkGeo.getAttribute("aAlpha");

function spawnSpark(x, y, z, vx, vy, vz, groundY, contact = false) {
  if (sparks.length >= MAX_SPARKS) return;
  const maxLife = 0.14 + Math.random() * 0.20;
  sparks.push({
    x, y, z,
    vx, vy, vz,
    groundY, contact,
    life: maxLife,
    max: maxLife,
  });
}

function stepAndEmitCarEffects(cars, dt) {
  if (!cars || !dt || dt <= 0) return;
  const stepDt = Math.min(dt, 0.05);

  for (let c = 0; c < cars.length; c++) {
    const car = cars[c];
    if (!car || car.retired || car.finished || car.ghostHidden || !canRollOnWheels(car)) continue;
    const spd = Math.abs(car.speed || 0);
    if (spd < 2.0 && !car.wheelSlip) continue;

    const roadY = (car.roadY || 0) + 0.052;
    const ca = Math.cos(car.angle || 0), sa = Math.sin(car.angle || 0);
    const nx = -sa, nz = ca;

    // 1. 精准单轮锁胎 / 极限侧滑 / 起步烧胎青白烟（严格从正在抱死或打滑的那颗车轮冒出）
    if (car.wSkid && car.wheelPos) {
      const wheelKeys = ["fl", "fr", "rl", "rr"];
      for (let wi = 0; wi < 4; wi++) {
        const k = wheelKeys[wi];
        const ws = car.wSkid[k] || 0;
        if (car.wheelPos[k].grass) {
          emitTurf(car, car.wheelPos[k], ws, car.wheelSlip?.[k] || 0, stepDt);
          continue;
        }
        const isRear = wi >= 2;
        const minSpd = (isRear && !car.braking) ? 2.5 : 14;
        if (ws > 0.34 && spd > minSpd) {
          // 板车车宽较小，减少白烟，留出胎印外沿的火焰。
          const smoke = car.perf?.chassis === "kart" ? .18 : 1;
          const emitProb = stepDt * (16 + ws * 26) * (car.braking ? 1.15 : 0.72) * smoke;
          if (Math.random() < emitProb) {
            const wp = car.wheelPos[k];
            const driftLag = car.braking ? 0.22 : 0.14;
            addDust(
              wp.x, wp.y,
              car.speed * ca * driftLag + (Math.random() - 0.5) * 3.2,
              car.speed * sa * driftLag + (Math.random() - 0.5) * 3.2,
              wp.h != null ? wp.h : (car.roadY || 0),
              true
            );
          }
        }
      }
    } else if (car.braking && (car.skidI || 0) > 0.36 && spd > 24 && Math.random() < stepDt * 28) {
      const kart = car.perf?.chassis === "kart";
      const side = (Math.random() > 0.5 ? 1 : -1) * (kart ? KART.frontZ : .77);
      const axle = kart ? KART.frontX : 1.65;
      const wx = car.x + ca * axle + nx * side;
      const wz = car.y + sa * axle + nz * side;
      addDust(
        wx, wz,
        car.speed * ca * 0.25 + (Math.random() - 0.5) * 3.5,
        car.speed * sa * 0.25 + (Math.random() - 0.5) * 3.5,
        car.roadY || 0,
        true
      );
    }

    if (spd < 18 || car.surf === 2) continue;

    // 2. F1 赛车底板钛合金滑块摩擦火花（越野车与街车底盘高、无钛合金底板，跳过）
    if (car.perf?.chassis) continue;

    // 触发场景：
    //  a) 压上锯齿路缘石 (surf === 1) 且车速 > 25m/s (90km/h)
    //  b) 重刹俯冲 (braking) 且车速 > 42m/s (151km/h)，前底板 T-tray 触地
    //  c) 高 G 弯道侧倾压缩 (gLat > 3.1) 且车速 > 38m/s，外侧底板刀锋翼触地
    //  d) 大直道极速下压力触底 (spd > 68m/s ≈ 245km/h)，随路面微起伏间歇擦出火花
    const onKerb = car.surf === 1 && spd > 25;
    const diveScrape = car.braking && spd > 42 && (car.accel || 0) < -18;
    const cornerScrape = (car.gLat || 0) > 3.1 && spd > 38;
    const aeroBottoming = spd > 66 && Math.sin((car.trackS || 0) * 0.42 + c * 1.7) > 0.28;

    let intensity = 0;
    if (onKerb) intensity += 1.0;
    if (diveScrape) intensity += 0.85;
    if (cornerScrape) intensity += 0.65;
    if (aeroBottoming) intensity += 0.75 * Math.min(1, (spd - 64) / 22);

    if (intensity <= 0) continue;

    const emitCount = Math.min(5, Math.floor(intensity * stepDt * 95 + Math.random() * 1.4));
    for (let k = 0; k < emitCount; k++) {
      // 火花源点：前 T-tray (+0.85m, z=0) 或后扩散器底板前缘 (-1.75m, z=±0.28m)
      const fromFront = diveScrape || (Math.random() < 0.42);
      const localX = fromFront ? (0.75 + Math.random() * 0.25) : (-1.85 + Math.random() * 0.35);
      const turnSide = car.steer ? -Math.sign(car.steer) : (Math.random() > 0.5 ? 1 : -1);
      const localZ = fromFront
        ? (Math.random() - 0.5) * 0.16
        : (cornerScrape ? turnSide * (0.35 + Math.random() * 0.22) : (Math.random() - 0.5) * 0.52);

      const sx = car.x + ca * localX + nx * localZ;
      const sz = car.y + sa * localX + nz * localZ;
      const sy = roadY + 0.015 + Math.random() * 0.02;

      // 火花相对于地面向车尾高速喷射并被尾部扩散器乱流向上扬起
      const ejectBack = 14 + Math.random() * 18;
      const ejectLat = (Math.random() - 0.5) * 5.2 + localZ * 2.4;
      const vx = (car.speed - ejectBack) * ca + ejectLat * nx;
      const vz = (car.speed - ejectBack) * sa + ejectLat * nz;
      const vy = 1.4 + Math.random() * 2.8 + (onKerb ? 1.1 : 0);

      spawnSpark(sx, sy, sz, vx, vy, vz, roadY);
    }
  }
}

function updateSparks(dt) {
  const stepDt = Math.min(dt || 0.016, 0.05);
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i];
    s.life -= stepDt;
    if (s.life <= 0) {
      sparks.splice(i, 1);
      continue;
    }
    s.vy -= 19.6 * stepDt; // 重力下坠
    s.x += s.vx * stepDt;
    s.y += s.vy * stepDt;
    s.z += s.vz * stepDt;
    // 空气阻力衰减
    const drag = Math.max(0, 1 - stepDt * 2.2);
    s.vx *= drag;
    s.vz *= drag;
    if (s.contact) s.groundY = contactFloor(s.x, s.z);
    // 触碰沥青路面弹跳迸射
    if (s.y < s.groundY + 0.008) {
      s.y = s.groundY + 0.008;
      s.vy = Math.abs(s.vy) * (0.42 + Math.random() * 0.18);
      s.vx += (Math.random() - 0.5) * 2.2;
      s.vz += (Math.random() - 0.5) * 2.2;
    }
  }

  const n = Math.min(sparks.length, MAX_SPARKS);
  const p = _skp.array, a = _ska.array;
  for (let i = 0; i < n; i++) {
    const s = sparks[i];
    const vLen = Math.hypot(s.vx, s.vy, s.vz) || 1;
    // 光轨长度随相对速度拉伸（0.28m ~ 0.85m）
    const streakLen = Math.min(0.85, Math.max(0.26, vLen * 0.022));
    const dx = (s.vx / vLen) * streakLen;
    const dy = (s.vy / vLen) * streakLen;
    const dz = (s.vz / vLen) * streakLen;

    // 构造加宽的水平/垂直混合丝带法向，使任何视角下都能看清丝带宽度
    const halfW = s.contact ? 0.017 : 0.024;
    let rx = -s.vz / vLen, rz = s.vx / vLen;
    const rLen = Math.hypot(rx, rz) || 1;
    rx = (rx / rLen) * halfW;
    rz = (rz / rLen) * halfW;
    const ry = halfW * 0.65;

    const hx = s.x, hy = s.y, hz = s.z;
    const tx = s.x - dx, ty = Math.max(s.groundY + 0.005, s.y - dy), tz = s.z - dz;

    const b = i * 12, ba = i * 4;
    p[b]     = hx - rx; p[b + 1]  = hy - ry; p[b + 2]  = hz - rz;
    p[b + 3] = hx + rx; p[b + 4]  = hy + ry; p[b + 5]  = hz + rz;
    p[b + 6] = tx + rx; p[b + 7]  = ty + ry; p[b + 8]  = tz + rz;
    p[b + 9] = tx - rx; p[b + 10] = ty - ry; p[b + 11] = tz - rz;

    const alpha = Math.min(1, (s.life / s.max) * 1.25);
    a[ba] = alpha; a[ba + 1] = alpha; a[ba + 2] = alpha; a[ba + 3] = alpha;
  }

  sparkGeo.setDrawRange(0, n * 6);
  if (n > 0) {
    _skp.needsUpdate = true;
    _ska.needsUpdate = true;
  }
}

// 接触面抛出的碎片共用一次实例化绘制。轻触、持续摩擦不反复喷出车身碎片。
const pieces = [], transform = new THREE.Object3D(), tint = new THREE.Color();
const debris = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.5),
  new THREE.MeshStandardMaterial({ roughness: 0.59, metalness: 0.16, flatShading: true }), 96);
debris.name = "collision-debris";
debris.count = 0;
debris.frustumCulled = false;
debris.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
let lastVersion = -1, lastImpact = null;

// 草根和土块复用碰撞碎片的弹道与实例池，留出一半容量给车身撞击。
function emitTurf(car, wheel, intensity, slip, dt) {
  const speed = Math.abs(car.speed);
  if ((speed < 5 && slip < 1) || intensity < 0.25 || pieces.length >= 48) return;
  const count = Math.floor(dt * Math.min(32, speed * 0.53 + slip) * intensity + Math.random());
  const ca = Math.cos(car.angle), sa = Math.sin(car.angle);
  for (let i = 0; i < count; i++) {
    const along = slip > 1
      ? -slip * (0.12 + Math.random() * 0.28)
      : car.speed * (0.06 + Math.random() * 0.21) - Math.sign(car.speed) * 5;
    const side = (Math.random() - 0.5) * 7 * intensity;
    const earth = Math.random() < intensity * 0.7;
    pieces.push({
      x: wheel.x, y: contactFloor(wheel.x, wheel.y) + 0.06, z: wheel.y,
      vx: along * ca - side * sa, vz: along * sa + side * ca,
      vy: 0.7 + Math.random() * 4.8 * intensity,
      size: 0.06 + Math.random() * 0.15 * intensity, color: earth ? 0x553620 : 0x70903a,
      angle: Math.random() * 6.28, spin: Math.random() * 48 - 24, life: 0.55 + Math.random() * 0.62,
      thickness: earth ? 0.62 : 0.2,
    });
  }
}

function emitContact(h) {
  const { x, y: z, nx, ny, strike, rub, material } = h;
  const solid = material !== "car";
  const floor = contactFloor(x, z);
  const height = floor + (solid ? 0.29 : 0.38);
  // 主要在擦过钢梁和混凝土时迸火星。碳纤维碰撞以碎屑为主，软墙吸收冲击。
  const sparks = material === "rail" ? 21 * strike + 12 * rub
    : material === "concrete" ? 9 * strike + 7 * rub
    : material === "car" ? Math.max(0, strike - 0.54) * 12 : 0;
  for (let i = 0; i < Math.floor(sparks); i++) {
    const away = (solid ? -Math.random() : Math.random() - 0.5) * (2 + 8 * strike);
    const across = (Math.random() - 0.5) * (9 + 18 * strike);
    // 擦栏时一部分高温碎粒会越过轮胎，脱离墙面后向后散落。
    const carry = 0.25 + Math.random() * (0.66 + 0.45 * rub);
    const lift = 0.4 + Math.random() * (1.6 + 3.5 * strike + 3.2 * rub);
    spawnSpark(x, height, z, h.vx * carry + away * nx - across * ny,
      lift,
      h.vy * carry + away * ny + across * nx, floor, true);
  }
  if (strike < 0.34) return;
  const count = Math.floor((strike - 0.30) * (material === "padding" ? 12 : 32));
  for (let j = 0; j < count && pieces.length < debris.instanceMatrix.count; j++) {
    const across = (Math.random() - 0.5) * 23 * strike;
    const away = (solid ? -Math.random() : Math.random() - 0.5) * 10 * strike;
    const carry = 0.36 + Math.random() * 0.57;
    const car = h.b && j % 2 ? h.b : h.a;
    const paint = typeof car.color === "string" && /^(#|hsl|rgb)/.test(car.color) ? car.color : 0x838991;
    pieces.push({
      x, y: height, z, vx: h.vx * carry + away * nx - across * ny,
      vy: 1.2 + Math.random() * 5 * strike, vz: h.vy * carry + away * ny + across * nx,
      size: 0.065 + Math.random() * 0.22 * strike, color: j % 4 ? 0x25262a : paint,
      angle: Math.random() * 6.28, spin: (Math.random() - 0.5) * 55,
      life: 1.25 + Math.random() * 1.45,
    });
  }
  for (let j = 0; j < Math.floor(strike * 5); j++) {
    addDust(x, z, h.vx * 0.23 + Math.random() * 3 - 1.5, h.vy * 0.23 + Math.random() * 3 - 1.5, floor, true);
  }
}

function updateContacts(dt) {
  if (lastVersion !== impactVersion || skidLayer.version !== surfaceVersion) {
    sparks.length = pieces.length = 0;
    lastImpact = null;
    lastVersion = impactVersion;
  }
  if (impacts.length && impacts[0] !== lastImpact) {
    lastImpact = impacts[0];
    for (const hit of impacts) emitContact(hit);
  }
  const step = Math.min(0.05, Math.max(0, dt || 0));
  const drag = Math.exp(-step * 2.35);
  for (let i = pieces.length - 1; i >= 0; i--) {
    const p = pieces[i];
    p.life -= Math.max(0, dt || 0);
    if (p.life <= 0) { pieces.splice(i, 1); continue; }
    p.vy -= 9.81 * step;
    p.x += p.vx * step;
    p.y += p.vy * step;
    p.z += p.vz * step;
    p.vx *= drag;
    p.vz *= drag;
    p.angle += p.spin * step;
    const floor = contactFloor(p.x, p.z) + 0.012;
    if (p.y <= floor) {
      p.y = floor;
      p.vy = p.vy < -0.8 ? -p.vy * 0.29 : 0;
      p.vx *= 0.62;
      p.vz *= 0.62;
      p.spin *= 0.55;
    }
  }
  debris.count = pieces.length;
  debris.visible = pieces.length > 0;
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i], size = p.size * Math.min(1, p.life * 4);
    transform.position.set(p.x, p.y, p.z);
    transform.rotation.set(p.vy ? p.angle : 0, p.angle * 0.74, p.vy ? p.angle * 0.43 : 0);
    transform.scale.set(size, size * (p.thickness ?? 0.09), size * 0.44);
    transform.updateMatrix();
    debris.setMatrixAt(i, transform.matrix);
    debris.setColorAt(i, tint.set(p.color));
  }
  if (pieces.length) {
    debris.instanceMatrix.needsUpdate = true;
    debris.instanceColor.needsUpdate = true;
  }
}

export function initEffects3D(scene) {
  // 第一条起步胎印出现前准备好实际的顶点布局和缓冲，预编译时也使用这份几何。
  skidLayer.init(scene);
  rutLayer.init(scene);
  scene.add(kartFlames.mesh);
  scene.add(dustPoints);
  scene.add(sparkMesh);
  scene.add(debris);
}

export function updateEffects3D(cars, dt, warmup = false) {
  updateContacts(dt);
  stepAndEmitCarEffects(cars, dt);
  skidLayer.update();
  rutLayer.update();
  kartFlames.update();
  const skidMesh = skidLayer.mesh;
  if (warmup && !skidMesh.visible) {
    skidMesh.geometry.setDrawRange(0, 0);
    skidMesh.visible = true;
  }
  updateDust();
  updateSparks(dt);
}
