// 3D 特效：刹车痕（GPU 顶点池，平铺路面）、草地尘土/锁胎白烟（点精灵）与 F1 底板钛合金摩擦火花（速度拉伸光轨）
// 数据源复用 2D 的 fx.skids / fx.dust 数组（轮胎印的触发与高度由 physics / netrace 写入）
import * as THREE from "three";
import { skids, dust, addDust } from "../game/effects.js";
import { sampleGroundMeshY } from "./track/props.js";

const MAX_SKIDS = 9000;   // 与 effects.js 的池子上限一致
const MAX_DUST = 240;
const MAX_SPARKS = 320;   // F1 底板钛合金火花粒子上限

/* ================= 刹车痕：连续无缝丝带网格（多胎型花纹 + 沥青颗粒穿透 + 热融渐变 + ABS颤振） ================= */
const skidGeo = new THREE.BufferGeometry();
{
  const pos = new Float32Array(MAX_SKIDS * 4 * 3);
  const alpha = new Float32Array(MAX_SKIDS * 4);
  const side = new Float32Array(MAX_SKIDS * 4);
  const along = new Float32Array(MAX_SKIDS * 4);
  const meta = new Float32Array(MAX_SKIDS * 4 * 3); // x: style, y: chatter, z: heat
  const idx = new Uint32Array(MAX_SKIDS * 6);
  for (let i = 0; i < MAX_SKIDS; i++) {
    const b = i * 4, j = i * 6;
    // 两个三角形都必须朝上（+y）：顶点序 a+nA(0), b+nB(1), b-nB(2), a-nA(3)
    idx[j] = b; idx[j + 1] = b + 1; idx[j + 2] = b + 2;
    idx[j + 3] = b; idx[j + 4] = b + 2; idx[j + 5] = b + 3;
    // 横向坐标（±1 = 左右胎肩边缘）
    side[b] = 1; side[b + 1] = 1; side[b + 2] = -1; side[b + 3] = -1;
    along[b] = 0; along[b + 1] = 1; along[b + 2] = 1; along[b + 3] = 0;
  }
  skidGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  skidGeo.setAttribute("aAlpha", new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
  skidGeo.setAttribute("aSide", new THREE.BufferAttribute(side, 1));
  skidGeo.setAttribute("aAlong", new THREE.BufferAttribute(along, 1).setUsage(THREE.DynamicDrawUsage));
  skidGeo.setAttribute("aMeta", new THREE.BufferAttribute(meta, 3).setUsage(THREE.DynamicDrawUsage));
  skidGeo.setIndex(new THREE.BufferAttribute(idx, 1));
  skidGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);   // 永不剔除
}
const skidMat = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  // 深度偏好：向相机方向微推，杜绝与沥青/路肩共面闪烁
  polygonOffset: true,
  polygonOffsetFactor: -4,
  polygonOffsetUnits: -4,
  vertexShader: `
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
      vA = aAlpha;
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
      vec3 col;
      if (style > 2.5) {
        // 3: 草地/泥土车辙（深棕泥土 + 被翻开的草皮边缘）
        float rutProfile = 0.78 + 0.22 * smoothstep(0.2, 0.85, absS);
        float clods = 0.76 + 0.24 * nFine;
        tread = rutProfile * clods;
        col = mix(vec3(0.115, 0.088, 0.052), vec3(0.062, 0.048, 0.028), clamp(vA * 1.15 + nMacro * 0.25, 0.0, 1.0));
      } else {
        if (style < 0.5) {
          // 0: F1 宽光头胎：重刹/弯中胎肩双峰承压（|vSide|≈0.62 处最浓），胎冠细腻纵向橡胶拉丝
          float shoulderPeak = 0.84 + 0.22 * exp(-pow((absS - 0.62) / 0.25, 2.0));
          float centerRib = 0.94 + 0.06 * cos(vSide * 6.0) * (1.0 - smoothstep(0.12, 0.45, fwSide));
          tread = shoulderPeak * centerRib * (0.91 + 0.12 * nStreak);
        } else if (style < 1.5) {
          // 1: 高性能街车/超跑电车（SU8 / U9）：四道纵向排水沟槽（带 fwidth 抗锯齿，远景平滑融合）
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
        tread *= aggBreak;

        // 热融色温分级：轻度冷搓呈灰炭色，重刹炽热核心呈深焦黑，胎肩羽化边缘带极细微暗暖棕橡胶底色
        vec3 coldScrub = vec3(0.088, 0.092, 0.102);
        vec3 hotRubber = vec3(0.015, 0.016, 0.020);
        vec3 warmEdge  = vec3(0.048, 0.040, 0.034);
        col = mix(coldScrub, hotRubber, clamp(heat * 0.85 + vA * 0.35, 0.0, 1.0));
        col = mix(warmEdge, col, smoothstep(0.05, 0.38, across));
      }

      float a = vA * edgeFeather * tread;
      if (a < 0.004) discard;
      gl_FragColor = vec4(col, min(0.92, a));
    }`,
});
const skidMesh = new THREE.Mesh(skidGeo, skidMat);
skidMesh.frustumCulled = false;
skidMesh.renderOrder = 2;

const _sp = skidGeo.getAttribute("position");
const _sa = skidGeo.getAttribute("aAlpha");
const _sal = skidGeo.getAttribute("aAlong");
const _sm = skidGeo.getAttribute("aMeta");

// 分段稳定 ID：同条连续轮胎印共享同一个 chainId，处于完全相同的高度层
let _skidSeq = 0;
function skidChainLayer(s) {
  if (s.chainId != null) return s.chainId;
  if (s._v3id == null) s._v3id = _skidSeq++;
  return s._v3id;
}

function intensityToAlpha(inten, life) {
  const v = Math.max(0, Math.min(1, inten || 0));
  if (v <= 0.002) return 0;
  // 非线性留存衰减：前 70% 生命周期保持清晰锐利，尾段自然柔和淡出
  const l = Math.max(0, Math.min(1, life));
  const lifeFade = l < 0.35 ? (l / 0.35) * (l / 0.35) * (3 - 2 * (l / 0.35)) : (0.85 + 0.15 * ((l - 0.35) / 0.65));
  return Math.min(0.90, Math.pow(v, 0.76) * 0.92) * lifeFade;
}

function updateSkids() {
  const n = Math.min(skids.length, MAX_SKIDS);
  const p = _sp.array, a = _sa.array, al = _sal.array, m = _sm.array;
  for (let i = 0; i < n; i++) {
    const s = skids[i];
    const hw = Math.max(0.05, (s.width || 0.38) * 0.5) * 1.08;
    let nxA = s.nxA, nyA = s.nyA, nxB = s.nxB, nyB = s.nyB;
    if (nxA == null || nxB == null) {
      const dx = s.b.x - s.a.x, dz = s.b.y - s.a.y;
      const len = Math.hypot(dx, dz);
      const nx = len > 1e-4 ? (-dz / len) * hw : hw;
      const nz = len > 1e-4 ? (dx / len) * hw : 0;
      nxA = nxB = nx;
      nyA = nyB = nz;
    }
    // 同一条连续轮胎痕共享同一高度偏移，相邻段严格共面且共享顶点，绝不重叠出深色横杠
    const yOff = 0.056 + (skidChainLayer(s) % 4) * 0.0008;
    const ya = (s.ya != null ? s.ya : s.y || 0) + yOff;
    const yb = (s.yb != null ? s.yb : s.ya || 0) + yOff;
    const iA = s.intensityA != null ? s.intensityA : (s.intensity || 0.5);
    const iB = s.intensity != null ? s.intensity : 0.5;
    const alphaA = intensityToAlpha(iA, s.life);
    const alphaB = intensityToAlpha(iB, s.life);
    const alongA = s.alongA || 0;
    const alongB = s.alongB != null ? s.alongB : alongA + 1;
    const st = s.style || 0;
    const ch = s.chatter != null ? s.chatter : 0.15;
    const ht = s.heat != null ? s.heat : iB;

    const b = i * 12, ba = i * 4;
    // 顶点 0, 3 为段首 (s.a ± nA)，顶点 1, 2 为段尾 (s.b ± nB)
    p[b]     = s.a.x + nxA; p[b + 1]  = ya; p[b + 2]  = s.a.y + nyA;
    p[b + 3] = s.b.x + nxB; p[b + 4]  = yb; p[b + 5]  = s.b.y + nyB;
    p[b + 6] = s.b.x - nxB; p[b + 7]  = yb; p[b + 8]  = s.b.y - nyB;
    p[b + 9] = s.a.x - nxA; p[b + 10] = ya; p[b + 11] = s.a.y - nyA;
    a[ba] = alphaA; a[ba + 1] = alphaB; a[ba + 2] = alphaB; a[ba + 3] = alphaA;
    al[ba] = alongA; al[ba + 1] = alongB; al[ba + 2] = alongB; al[ba + 3] = alongA;
    m[b]     = st; m[b + 1]  = ch; m[b + 2]  = ht;
    m[b + 3] = st; m[b + 4]  = ch; m[b + 5]  = ht;
    m[b + 6] = st; m[b + 7]  = ch; m[b + 8]  = ht;
    m[b + 9] = st; m[b + 10] = ch; m[b + 11] = ht;
  }
  skidGeo.setDrawRange(0, n * 6);
  if (n > 0) {
    _sp.needsUpdate = true;
    _sa.needsUpdate = true;
    _sal.needsUpdate = true;
    _sm.needsUpdate = true;
  }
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
    a[i] = (d.isSmoke ? 0.36 : 0.5) * Math.max(0, d.life / d.max);
    sz[i] = d.r * (d.isSmoke ? 2.1 : 2.4);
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

function spawnSpark(x, y, z, vx, vy, vz, groundY) {
  if (sparks.length >= MAX_SPARKS) return;
  const maxLife = 0.14 + Math.random() * 0.20;
  sparks.push({
    x, y, z,
    vx, vy, vz,
    groundY,
    life: maxLife,
    max: maxLife,
  });
}

function stepAndEmitCarEffects(cars, dt) {
  if (!cars || !dt || dt <= 0) return;
  const stepDt = Math.min(dt, 0.05);

  for (let c = 0; c < cars.length; c++) {
    const car = cars[c];
    if (!car || car.retired || car.finished || car.ghostHidden) continue;
    const spd = Math.abs(car.speed || 0);
    if (spd < 2.0) continue;

    const roadY = (car.roadY || 0) + 0.052;
    const ca = Math.cos(car.angle || 0), sa = Math.sin(car.angle || 0);
    const nx = -sa, nz = ca;

    // 1. 精准单轮锁胎 / 极限侧滑 / 起步烧胎青白烟（严格从正在抱死或打滑的那颗车轮冒出）
    if (car.surf !== 2 && car.wSkid && car.wheelPos) {
      const wheelKeys = ["fl", "fr", "rl", "rr"];
      for (let wi = 0; wi < 4; wi++) {
        const k = wheelKeys[wi];
        const ws = car.wSkid[k] || 0;
        const isRear = wi >= 2;
        const minSpd = (isRear && !car.braking) ? 2.5 : 14;
        if (ws > 0.34 && spd > minSpd) {
          const emitProb = stepDt * (16 + ws * 26) * (car.braking ? 1.15 : 0.72);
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
      const side = Math.random() > 0.5 ? 0.77 : -0.77;
      const wx = car.x + ca * 1.65 + nx * side;
      const wz = car.y + sa * 1.65 + nz * side;
      addDust(
        wx, wz,
        car.speed * ca * 0.25 + (Math.random() - 0.5) * 3.5,
        car.speed * sa * 0.25 + (Math.random() - 0.5) * 3.5,
        car.roadY || 0,
        true
      );
    }

    if (spd < 18) continue;

    // 2. F1 赛车底板钛合金滑块摩擦火花（越野车与街车底盘高、无钛合金底板，跳过）
    const isF1 = car.livery !== "offroad" && car.livery !== "su7ultra" && car.livery !== "yangwang";
    if (!isF1) continue;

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
    const halfW = 0.024;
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

export function initEffects3D(scene) {
  scene.add(skidMesh);
  scene.add(dustPoints);
  scene.add(sparkMesh);
}

export function updateEffects3D(cars, dt) {
  stepAndEmitCarEffects(cars, dt);
  updateSkids();
  updateDust();
  updateSparks(dt);
}
