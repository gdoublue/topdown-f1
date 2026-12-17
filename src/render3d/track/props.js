import { DEFAULT_KERB_COLORS, KERB_WIDTH, EDGE_LINE_WIDTH } from "../../track/surface.js";
import { pitLocal, pitSection, pitOpening } from "../../track/pitLane.js";
import { kerbGeometry } from "./kerbs.js";
import { astraPlan, sample as sampleLine } from "../../game/astraLine.js";
import { plannedDecel } from "../../car/braking.js";
// 赛道通用景物构建器：沥青/边线/路牙/起终点线/地面/树木/看台/龙门架/维修区/广告牌/桥墩/云。
// 全部从 geometry.js 权威数据构建；赛道间差异通过 options（树密度/云数/广告牌配色等）
// 与各赛道 decorate 钩子（track/tracks/<id>.js）注入。
import * as THREE from "three";
import {
  pts, N, nor, tan, hw, currentTrack, cumDist, curvS, isLinear, roadElev, roadAt, grade as roadGrade, bridges, indexAtDistance, LAP_LENGTH, pitLane
} from "../../track/geometry.js";
import {
  hash01, sampleIndices, ribbonGeometry, ASPHALT_TILE, WEAR_SPAN, WEAR_REPEAT,
  asphaltTextures, grassTexture, checkerTexture, kerbTextures, edgePaintTexture, maxAniso, makeGroundSampler
} from "./shared.js";
import { layoutTrees } from "./treeLayout.js";

let groundAt = null;   // 每次 buildTrackScene 重建；buildXXX 里取地面高度用
let _nearGridY = null; // 近处 256×256 精细草地网格顶点高度缓存（供车辆/镜头精确三角形插值）
let _nearCx = 0, _nearCz = 0, _nearSpan = 1, _nearSeg = 256;

// 地坪、车轮和胎印按各自需要查询表面。草肩在铺装层以下，最后投影。
const pavement = new Map(), road = new Map(), paint = new Map(), kerb = new Map(), verge = new Map();
const CELL = 4;
const cellKey = (x, z) => Math.floor(x / CELL) + 65536 * Math.floor(z / CELL);
export let surfaceVersion = 0;

export function prepareGroundSampler() {
  pavement.clear();
  road.clear();
  paint.clear();
  kerb.clear();
  verge.clear();
  _nearGridY = null;
  surfaceVersion++;
  groundAt = makeGroundSampler();
  return groundAt;
}

export function registerPavement(geometry) {
  indexSurface(pavement, geometry);
}

export function registerSkidSurface(geometry) {
  indexSurface(road, geometry);
}

function indexSurface(grid, geometry) {
  const p = geometry.attributes.position.array, indices = geometry.index.array;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
    const x = p[a], z = p[a + 2];
    const dx = p[b] - x, dz = p[b + 2] - z, ex = p[c] - x, ez = p[c + 2] - z;
    const det = dx * ez - dz * ex;
    if (Math.abs(det) < 1e-6) continue;
    const face = { p, a, b, c };
    const left = Math.floor(Math.min(x, p[b], p[c]) / CELL) * CELL;
    const top = Math.floor(Math.min(z, p[b + 2], p[c + 2]) / CELL) * CELL;
    for (let u = left; u <= Math.max(x, p[b], p[c]); u += CELL) {
      for (let v = top; v <= Math.max(z, p[b + 2], p[c + 2]); v += CELL) {
        const key = cellKey(u, v);
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(face);
      }
    }
  }
}

function surfaceHeight(x, z, grass, grid = pavement) {
  const faces = grid.get(cellKey(x, z));
  if (!faces) return grass;
  let height = grass;
  for (const { p, a, b, c } of faces) {
    const dx = p[b] - p[a], dz = p[b + 2] - p[a + 2];
    const ex = p[c] - p[a], ez = p[c + 2] - p[a + 2], det = dx * ez - dz * ex;
    const u = x - p[a], v = z - p[a + 2];
    const s = (u * ez - v * ex) / det, t = (dx * v - dz * u) / det;
    if (s >= 0 && t >= 0 && s + t <= 1) {
      height = Math.max(height, (1 - s - t) * p[a + 1] + s * p[b + 1] + t * p[c + 1]);
    }
  }
  return height;
}

// 与胎印共用路肩三角形。没有路肩、或立交另一层的面不参与本轮接地。
export function kerbLiftAt(x, z, roadY) {
  const surface = roadY + 0.05;
  const rise = surfaceHeight(x, z, surface, kerb) - surface;
  return rise < 0.12 ? rise : 0;
}

// 仅在碰撞碎屑附近查询，落到横坡、路肩或缓冲区时继承实际落点的高度。
export function contactFloor(x, z) {
  return surfaceHeight(x, z, surfaceHeight(x, z, sampleGroundMeshY(x, z), road), kerb);
}

// 从最上层的标线开始，同一个面可能横跨多格，只需裁剪一次。
export function visitSkidSurfaces(x0, z0, x1, z1, visit) {
  const seen = new Set();
  for (const grid of [paint, kerb, road, pavement, verge]) {
    for (let x = Math.floor(x0 / CELL) * CELL; x <= x1; x += CELL) {
      for (let z = Math.floor(z0 / CELL) * CELL; z <= z1; z += CELL) {
        const faces = grid.get(cellKey(x, z));
        if (!faces) continue;
        for (const face of faces) {
          const { p, a, b, c } = face;
          if (x0 > Math.max(p[a], p[b], p[c]) || x1 < Math.min(p[a], p[b], p[c]) ||
              z0 > Math.max(p[a + 2], p[b + 2], p[c + 2]) || z1 < Math.min(p[a + 2], p[b + 2], p[c + 2])) continue;
          if (seen.has(face)) continue;
          seen.add(face);
          if (visit(p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2], p[c], p[c + 1], p[c + 2])) return;
        }
      }
    }
  }
}

// 草地是规则网格，直接按行列取三角形，避免再索引整张地形。
export function visitGrassSurfaces(x0, z0, x1, z1, visit) {
  if (!_nearGridY) return;
  const step = _nearSpan / _nearSeg, row = _nearSeg + 1;
  const left = _nearCx - _nearSpan / 2, top = _nearCz - _nearSpan / 2;
  for (let i = Math.max(0, Math.floor((x0 - left) / step)); i < _nearSeg && left + i * step <= x1; i++) {
    for (let j = Math.max(0, Math.floor((z0 - top) / step)); j < _nearSeg && top + j * step <= z1; j++) {
      const x = left + i * step, z = top + j * step, k = j * row + i;
      const y = _nearGridY;
      visit(x, y[k], z, x, y[k + row], z + step, x + step, y[k + 1], z);
      visit(x, y[k + row], z + step, x + step, y[k + row + 1], z + step, x + step, y[k + 1], z);
    }
  }
}

/* 精确采样 3D 草地三角形网格在世界坐标 (x, z) 处的实际渲染高度：
   与 THREE.PlaneGeometry(near, near, SEG, SEG) 的三角剖分（fx + fz <= 1 左上三角 / > 1 右下三角）
   100% 同构，确保赛车冲出赛道进入草坪时轮胎严格贴合草地网格表面，绝不陷入草坪以下。 */
export function sampleGroundMeshY(x, z) {
  if (_nearGridY) {
    const u = ((x - _nearCx) / _nearSpan + 0.5) * _nearSeg;
    const v = ((z - _nearCz) / _nearSpan + 0.5) * _nearSeg;
    if (u >= 0 && u < _nearSeg && v >= 0 && v < _nearSeg) {
      const ix = u | 0, iz = v | 0;
      const fx = u - ix, fz = v - iz;
      const row = _nearSeg + 1;
      const base = iz * row + ix;
      const y00 = _nearGridY[base];
      const y10 = _nearGridY[base + 1];
      const y01 = _nearGridY[base + row];
      const y11 = _nearGridY[base + row + 1];
      const grass = fx + fz <= 1
        ? y00 + fx * (y10 - y00) + fz * (y01 - y00)
        : y11 + (1 - fx) * (y01 - y11) + (1 - fz) * (y10 - y11);
      return surfaceHeight(x, z, surfaceHeight(x, z, grass, verge));
    }
  }
  return groundAt ? groundAt(x, z) : 0;
}

// 放坡场地的维修区有独立地坪。仅削去高于地坪的草地，保留赛道侧的路肩和横坡。
// 与 sampleGroundMeshY 使用同一组顶点，避免地面采样仍返回开挖前的高度。
export function cutPitFoundation(ground, pit) {
  const patch = ground.children[0], geo = patch.geometry;
  const pos = geo.attributes.position;
  const cell = _nearSpan/_nearSeg;
  for (let i=0; i<pos.count; i++) {
    const {u,v} = pitLocal(pit,pos.getX(i)+patch.position.x,pos.getZ(i)+patch.position.z);
    if (u<pit.start-cell || u>pit.end+cell || v<0 || v>pit.front+15+cell) continue;
    const row = pitSection(pit,u);
    if (Math.abs(u)>pit.deck+cell && v>row.outer+cell) continue;
    const height = Math.min(row.edgeY,row.height)-0.16;
    if (pos.getY(i) <= height) continue;
    pos.setY(i,height);
    _nearGridY[i] = height;
  }
  geo.computeVertexNormals();
}

export function buildGround() {
  let minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9;
  for (const p of pts) {
    minx = Math.min(minx, p.x); maxx = Math.max(maxx, p.x);
    miny = Math.min(miny, p.y); maxy = Math.max(maxy, p.y);
  }
  const cx = (minx + maxx) / 2, cz = (miny + maxy) / 2;
  const span = Math.max(maxx - minx, maxy - miny);
  /* 起伏地面只在赛道范围（外扩 130m，覆盖裙边/树木）用精细网格铺，远景用稀疏网格
     继续跟随 DEM 地形（斯帕 102m 落差时不能再退回 0 平面，否则近处山坡会断成悬崖）。
     同样顶点数下近处单元小一倍 —— ~13m 的大三角形会跨过带横坡的路面，
     从外侧高点斜切到内侧低点，看上去就是草地盖住了弯道内侧。 */
  const near = span + 260;
  const SEG = 256;
  _nearCx = cx; _nearCz = cz; _nearSpan = near; _nearSeg = SEG;
  _nearGridY = new Float32Array((SEG + 1) * (SEG + 1));

  const farSize = span + 6800;
  const strip = (farSize - near) / 2;   // 远景四条带，与精细网格拼成整块草地（不重叠）
  const tex = grassTexture();           // 同一张草皮：UV 按世界尺寸 9m 一格
  const mat = new THREE.MeshLambertMaterial({ map: tex });
  const group = new THREE.Group();
  const addPatch = (w, d, x, z, segX, segY, isNear = false) => {
    const g = new THREE.PlaneGeometry(w, d, segX, segY);
    g.rotateX(-Math.PI / 2);            // 先平铺到 xz 平面，再按世界坐标抬升
    const pos = g.attributes.position;
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (pos.getX(i) + x) / 24, (pos.getZ(i) + z) / 24);  // 世界坐标 UV → 拼缝处纹路连续
    }
    for (let i = 0; i < pos.count; i++) {
      const wy = groundAt(pos.getX(i) + x, pos.getZ(i) + z);
      pos.setY(i, wy);
      if (isNear) _nearGridY[i] = wy;
    }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.position.set(x, 0, z);
    m.receiveShadow = true;
    group.add(m);
  };
  addPatch(near, near, cx, cz, SEG, SEG, true);
  addPatch(farSize, strip, cx, cz - (near + strip) / 2, 40, 12);
  addPatch(farSize, strip, cx, cz + (near + strip) / 2, 40, 12);
  addPatch(strip, near, cx - (near + strip) / 2, cz, 12, 40);
  addPatch(strip, near, cx + (near + strip) / 2, cz, 12, 40);
  if (currentTrack.kerbs) group.add(buildVerge(mat));
  return group;
}

// 底层地形为防穿模向下留了 35 cm。靠赛道的一圈草肩沿横坡托住路缘，
// 再用数米宽的斜面接回实际草地网格，避免从弯道内侧看见路面悬空。
function buildVerge(material) {
  const positions = [], uv = [], indices = [];
  const shelf = currentTrack.edgeProfile ? 2 : KERB_WIDTH;
  for (const side of [-1, 1]) {
    const start = positions.length / 3;
    for (let i = 0; i < N; i++) {
      const opening = side === pitLane?.side && pitOpening(pitLane, cumDist[i]);
      for (const [j, distance] of [0, shelf, 5.8].entries()) {
        const off = side * (hw[i] + distance);
        const x = pts[i].x + off * nor[i].x, z = pts[i].y + off * nor[i].y;
        const y = j === 2 ? sampleGroundMeshY(x, z) - 0.015 : roadElev(i, off) + 0.032;
        positions.push(x, y, z);
        uv.push(x / 24, z / 24);
        if (!j || opening) continue;
        const a = start + i * 3 + j, b = start + ((i + 1) % N) * 3 + j;
        if (side > 0) indices.push(a - 1, a, b, a - 1, b, b - 1);
        else indices.push(a - 1, b, a, a - 1, b - 1, b);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  indexSurface(verge, geo);
  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  return mesh;
}

// 与 AI 共用赛车线。两组 UV 独立，闭环各取整圈数，起终点没有接缝。
export function asphaltGeometry() {
  const positions = [], colors = [], uv = [], wearUV = [], indices = [];
  const perf = {}; // 用同一辆默认赛车规划速度、估算各段的制动积胶。
  const plan = astraPlan({ x: pts[0].x, y: pts[0].y, perf });
  const repeats = meters => isLinear ? 1 / meters : Math.max(1, Math.round(LAP_LENGTH / meters)) / LAP_LENGTH;
  const paving = repeats(ASPHALT_TILE), rubber = repeats(WEAR_REPEAT);
  const columns = isLinear ? 12 : 20;
  for (const [row, i] of sampleIndices().entries()) {
    const s = row === N ? LAP_LENGTH : cumDist[i];
    const line = sampleLine(plan, s);
    let braking = 0;
    for (const ds of [-16, -8, 0, 8, 16]) {
      const point = ds === 0 ? line : sampleLine(plan, s + ds);
      braking += THREE.MathUtils.clamp(-point.accel / plannedDecel(perf, point.limit), 0, 1) / 5;
    }
    const load = 0.018 + 0.21 * Math.tanh(92 * Math.abs(line.k)) + 0.19 * braking;
    for (let k = 0; k <= columns; k++) {
      const u = k / columns, offset = hw[i] * (1 - 2 * u);
      positions.push(pts[i].x + nor[i].x * offset, roadElev(i, offset) + 0.05, pts[i].y + nor[i].y * offset);
      uv.push(-offset / ASPHALT_TILE, s * paving);
      const d = offset - line.lat;
      wearUV.push(isLinear ? 0 : 0.5 + d / WEAR_SPAN, s * rubber);
      const dust = Math.exp(-0.85 * (hw[i] - Math.abs(offset)));
      const tint = 1 + (hash01(i, k) - 0.5) * 0.065 - load * Math.exp(-0.20 * d * d);
      colors.push(tint + 0.19 * dust, tint + 0.16 * dust, tint + 0.12 * dust);
      if (!row || !k) continue;
      const b = row * (columns + 1) + k, a = b - columns - 1;
      indices.push(a - 1, b - 1, b, a - 1, b, a);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute("uv1", new THREE.Float32BufferAttribute(wearUV, 2));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeTangents();
  return geo;
}

export function buildAsphalt() {
  const geo = asphaltGeometry();
  registerSkidSurface(geo);
  const tex = asphaltTextures();
  const mat = new THREE.MeshStandardMaterial({
    map: tex.map,
    vertexColors: true,
    normalMap: tex.normalMap,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughnessMap: tex.roughnessMap,
    roughness: 1.0,
    metalness: 0,
  });
  // 复用粗糙度纹理中的红通道，积胶同时改变底色和受光，不另叠半透明面。
  mat.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <roughnessmap_fragment>", `
      #include <roughnessmap_fragment>
      #ifdef USE_ROUGHNESSMAP
        diffuseColor.rgb *= texelRoughness.r;
      #endif
    `);
  };

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

/* ================= 白色边线（沥青内侧，连续） ================= */
export function buildEdgeLines() {
  const list = sampleIndices();
  const group = new THREE.Group();
  // 白线外缘与路缘石相接，略高于沥青抑制深度冲突。
  const mat = new THREE.MeshStandardMaterial({
    color: 0xd6d6ce,
    map: edgePaintTexture(),
    roughness: 0.80,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  for (const side of [1, -1]) {
    const geo = ribbonGeometry(
      list,
      i => side * hw[i],
      i => side * (hw[i] - EDGE_LINE_WIDTH),
      0.052,
      null,
      5.12
    );
    indexSurface(paint, geo);
    const line = new THREE.Mesh(geo, mat);
    line.receiveShadow = true;     // 树影/看台影落在路面上时，白线也要跟着变暗
    group.add(line);
  }
  return group;
}

/* ================= 分段路缘石 ================= */
export function buildKerbs() {
  const geo = kerbGeometry();
  if (!geo.index.count) return new THREE.Group();
  indexSurface(kerb, geo);
  const tex = kerbTextures(currentTrack.kerbColors ?? DEFAULT_KERB_COLORS);
  const mat = new THREE.MeshStandardMaterial({
    map: tex.map, vertexColors: true, bumpMap: tex.bumpMap, bumpScale: 0.006, roughness: 0.74,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

/* ================= 起终点方格线 + FIA F1 标准发车格白框 =================
   严格跟随赛道在起终点处的真实高程（如上海赛道起点高程 +2.38m）、纵向坡度与横坡，
   修复旧版固定 y=0.1 导致起跑线在上海等带高程赛道埋入地下不可见的问题。 */
export function buildStartLine() {
  const group = new THREE.Group();
  const makeLine = (sampleIdx, tint) => {
    const w = hw[sampleIdx] + 0.2;
    const p = pts[sampleIdx], nn = nor[sampleIdx], tt = tan[sampleIdx];
    const tx = tt.x, ty = tt.y;   // 沿赛道权威前进方向（+tan，消除旧反向切线导致的翘曲台阶）
    const cx = p.x, cz = p.y;
    const L = 2.4;
    const gSlope = (roadGrade && roadGrade[sampleIdx]) || 0;
    const cornerDefs = [
      { lat: w, along: L / 2, u: 0, v: 1 },
      { lat: -w, along: L / 2, u: 1, v: 1 },
      { lat: -w, along: -L / 2, u: 1, v: 0 },
      { lat: w, along: -L / 2, u: 0, v: 0 },
    ];
    const posArr = new Float32Array(12);
    const uvArr = new Float32Array(8);
    cornerDefs.forEach((c, i) => {
      posArr[i * 3] = cx + nn.x * c.lat + tx * c.along;
      posArr[i * 3 + 1] = roadElev(sampleIdx, c.lat) + gSlope * c.along + 0.053;
      posArr[i * 3 + 2] = cz + nn.y * c.lat + ty * c.along;
      uvArr[i * 2] = c.u;
      uvArr[i * 2 + 1] = c.v;
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(posArr, 3));
    g.setAttribute("uv", new THREE.BufferAttribute(uvArr, 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      map: checkerTexture("#111318", tint),
      roughness: 0.78,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -1.5,
      polygonOffsetUnits: -1.5,
    });
    indexSurface(paint, g);
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    group.add(m);
  };
  makeLine(0, "#f2f3f5");
  if (isLinear) makeLine(N - 1, "#ffd166");   // 直线竞速终点线（黄白格）

  // 环形赛道绘制 10 个交错 FIA F1 发车格（与 physics.js 中 POLE_OFFSET_M=12, GRID_INTERVAL_M=8, lateral=±1.7 完全对齐）
  if (!isLinear && LAP_LENGTH > 200) {
    const gridPosArr = [];
    const gridColArr = [];
    const gridIdxArr = [];
    const white = [0.92, 0.94, 0.96];
    const yellow = [0.96, 0.78, 0.18];
    let vCount = 0;

    const pushBoxQuad = (sCenter, latCenter, a0, a1, l0, l1, col) => {
      const sA = (sCenter + a0 + LAP_LENGTH) % LAP_LENGTH;
      const sB = (sCenter + a1 + LAP_LENGTH) % LAP_LENGTH;
      const profA = roadAt(sA), profB = roadAt(sB);
      const iA = profA.i, iB = profB.i;
      const pA = pts[iA], nA = nor[iA], tA = tan[iA];
      const pB = pts[iB], nB = nor[iB], tB = tan[iB];
      const dSA = sA - cumDist[iA], dSB = sB - cumDist[iB];
      const cxA = pA.x + tA.x * dSA, czA = pA.y + tA.y * dSA;
      const cxB = pB.x + tB.x * dSB, czB = pB.y + tB.y * dSB;
      const latL = latCenter + l0, latR = latCenter + l1;
      const yAL = profA.y + profA.bank * latL + 0.055;
      const yAR = profA.y + profA.bank * latR + 0.055;
      const yBL = profB.y + profB.bank * latL + 0.055;
      const yBR = profB.y + profB.bank * latR + 0.055;

      gridPosArr.push(
        cxA + nA.x * latL, yAL, czA + nA.y * latL,
        cxA + nA.x * latR, yAR, czA + nA.y * latR,
        cxB + nB.x * latR, yBR, czB + nB.y * latR,
        cxB + nB.x * latL, yBL, czB + nB.y * latL
      );
      for (let k = 0; k < 4; k++) gridColArr.push(col[0], col[1], col[2]);
      gridIdxArr.push(vCount, vCount + 1, vCount + 2, vCount, vCount + 2, vCount + 3);
      vCount += 4;
    };

    for (let g = 0; g < 10; g++) {
      const sSlot = (LAP_LENGTH - (12 + g * 8) + LAP_LENGTH) % LAP_LENGTH;
      const lat = g % 2 === 0 ? 1.7 : -1.7;
      const bw = 1.18, frontX = 2.95, sideLen = 2.6, lineW = 0.14;
      // 前沿白框横线 + 左右侧翼线（U 型发车框）
      pushBoxQuad(sSlot, lat, frontX - lineW, frontX, -bw, bw, white);
      pushBoxQuad(sSlot, lat, frontX - sideLen, frontX, -bw, -bw + lineW, white);
      pushBoxQuad(sSlot, lat, frontX - sideLen, frontX, bw - lineW, bw, white);
      // 前轮对位黄线（FIA 真实发车格前轮停车参考线）
      pushBoxQuad(sSlot, lat, 1.70, 1.82, -bw - 0.22, -bw + 0.35, yellow);
      pushBoxQuad(sSlot, lat, 1.70, 1.82, bw - 0.35, bw + 0.22, yellow);
    }

    const gGeo = new THREE.BufferGeometry();
    gGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(gridPosArr), 3));
    gGeo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(gridColArr), 3));
    gGeo.setIndex(gridIdxArr);
    gGeo.computeVertexNormals();
    const gMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.80,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    indexSurface(paint, gGeo);
    const gridMesh = new THREE.Mesh(gGeo, gMat);
    gridMesh.receiveShadow = true;
    group.add(gridMesh);
  }

  return group;
}

/* ================= 树木（InstancedMesh，严格避开路面） ================= */
export function buildTrees(opts = {}) {
  const { spots } = layoutTrees(opts);
  const count = spots.length;
  const foliage = new THREE.InstancedMesh(
    new THREE.ConeGeometry(1, 1, 7),
    new THREE.MeshLambertMaterial({ color: 0xffffff }),
    count
  );
  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.22, 0.3, 1, 6),
    new THREE.MeshLambertMaterial({ color: 0x6b4a2e }),
    count
  );
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const greens = [new THREE.Color(0x2f6b33), new THREE.Color(0x3f7d3a), new THREE.Color(0x28582e)];
  for (let k = 0; k < count; k++) {
    const [x, z, r] = spots[k];
    const gY = groundAt ? groundAt(x, z) : 0;   // 贴合起伏地形（路堤过渡区）
    const h = 4.5 + r * 4.5, w = 1.7 + r * 1.3, trunkH = h * 0.22;
    q.setFromAxisAngle(up, r * Math.PI * 2);
    m.compose(new THREE.Vector3(x, gY + trunkH + h / 2, z), q, s.set(w, h, w));
    foliage.setMatrixAt(k, m);
    foliage.setColorAt(k, greens[Math.floor(r * 3) % 3]);
    m.compose(new THREE.Vector3(x, gY + trunkH / 2, z), q, s.set(1, trunkH, 1));
    trunks.setMatrixAt(k, m);
  }
  foliage.castShadow = true;
  trunks.castShadow = true;
  const g = new THREE.Group();
  g.add(foliage, trunks);
  return g;
}

/* ================= 看台（分层退台式，远离赛道，低饱和配色） ================= */
export function buildGrandstands() {
  const group = new THREE.Group();
  const seatColors = [0x5a6c86, 0x8a5a5a, 0x8a7a4a];
  const roofColor = 0xc9ced6;
  // 起点直道只在 PIT 对面一侧布置（另一侧是维修区），另外两处各放一座
  const places = isLinear ? [{ idx: Math.floor(N * 0.35), side: -1 }] : [
    { idx: 2, side: -1 },
    { idx: Math.floor(N * 0.18), side: -1 },
    { idx: Math.floor(N * 0.72), side: 1 },
  ];
  places.forEach(({ idx, side }, k) => {
    const p = pts[idx], n = nor[idx];
    const off = hw[idx] + 24;
    const x = p.x + n.x * side * off;
    const z = p.y + n.y * side * off;
    const len = 40 + hash01(idx, side) * 16;
    const stand = new THREE.Group();
    // 三层退台：低→高逐层后退（朝赛道方向看是阶梯座席）
    const tierMat = new THREE.MeshLambertMaterial({ color: seatColors[k % seatColors.length] });
    for (let t = 0; t < 3; t++) {
      const tier = new THREE.Mesh(new THREE.BoxGeometry(len, 2.6, 5), tierMat);
      tier.position.set(0, 1.3 + t * 2.6, -side * t * 2.6);
      tier.castShadow = true;
      tier.receiveShadow = true;
      stand.add(tier);
    }
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(len + 2, 0.4, 8),
      new THREE.MeshLambertMaterial({ color: roofColor })
    );
    roof.position.set(0, 9.4, -side * 3.4);
    roof.castShadow = true;
    stand.add(roof);
    // 背面支撑墙
    const back = new THREE.Mesh(
      new THREE.BoxGeometry(len, 8.8, 0.6),
      new THREE.MeshLambertMaterial({ color: 0x6b7280 })
    );
    back.position.set(0, 4.4, -side * 7.4);
    stand.add(back);
    stand.position.set(x, groundAt ? groundAt(x, z) : 0, z);
    // 长边沿赛道方向：局部 +x → tan 方向
    const txv = -n.y, tyv = n.x;
    stand.rotation.y = -Math.atan2(tyv, txv);
    group.add(stand);
  });
  return group;
}

/* ================= 起跑发车龙门架（5 组 FIA 红灯 + 横跨桁架） =================
   整体高度对齐起点路面 roadElev(0, 0)，立柱向下延伸 1.2m 扎入路肩，
   修复在上海赛道（起点路面 +2.38m）等带高程赛道中龙门架下沉 2.38m 的问题。 */
export function buildGantry() {
  const group = new THREE.Group();
  const p = pts[0], n0 = nor[0];
  const wSpan = hw[0] + 2.4;
  const dark = new THREE.MeshStandardMaterial({ color: 0x252830, metalness: 0.55, roughness: 0.45 });
  const beam = new THREE.Mesh(new THREE.BoxGeometry(wSpan * 2 + 0.8, 0.9, 0.7), dark);
  beam.position.y = 7.1;
  beam.castShadow = true;
  group.add(beam);
  for (const side of [1, -1]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.52, 8.4, 0.52), dark);
    pillar.position.set(side * wSpan, 3.2, 0);
    pillar.castShadow = true;
    group.add(pillar);
  }
  // 5 组发车灯（横排，每组一个发光盒）
  gantryLampMats = [];
  const lens = document.createElement("canvas");
  lens.width = lens.height = 96;
  const ctx = lens.getContext("2d");
  const falloff = ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
  falloff.addColorStop(0, "rgba(255,155,100,0.9)");
  falloff.addColorStop(0.32, "rgba(255,45,15,0.68)");
  falloff.addColorStop(0.48, "rgba(255,12,5,0.28)");
  falloff.addColorStop(1, "rgba(255,0,0,0)");
  ctx.fillStyle = falloff;
  ctx.fillRect(0, 0, 96, 96);
  const glow = new THREE.CanvasTexture(lens);
  glow.colorSpace = THREE.SRGBColorSpace;
  const housing = new THREE.MeshStandardMaterial({ color: 0x101114, roughness: 0.7 });
  for (let k = 0; k < 5; k++) {
    const lampMat = new THREE.MeshStandardMaterial({ color: 0x1a0b0b, emissive: 0x110505, roughness: 0.35 });
    const halo = new THREE.MeshBasicMaterial({
      map: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    });
    lampMat.userData.halo = halo;
    gantryLampMats.push(lampMat);
    for (const y of [6.24, 6.7]) {
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.12, 20), lampMat);
      lamp.rotation.x = Math.PI / 2;
      lamp.position.set((k - 2) * 0.95, y, 0.36);
      group.add(lamp);
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 1.06), halo);
      plane.position.set(lamp.position.x, y, 0.425);
      group.add(plane);
    }
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.46, 1.18, 0.42), housing);
    h.position.set((k - 2) * 0.95, 6.55, -0.05);
    group.add(h);
  }
  group.position.set(p.x, roadElev(0, 0), p.y);
  group.rotation.y = Math.atan2(-n0.y, n0.x);   // 局部 +x 对准赛道横向
  return group;
}

/* ================= 维修墙 + PIT 房（起点大直道外侧） ================= */
export function buildPit() {
  const group = new THREE.Group();
  const i0 = 0, i1 = Math.min(14, N - 1);
  const p0 = pts[i0], p1 = pts[i1];
  const cx = (p0.x + p1.x) / 2, cz = (p0.y + p1.y) / 2;
  const len = Math.hypot(p1.x - p0.x, p1.y - p0.y) + 26;
  const ni = Math.floor((i0 + i1) / 2);
  const wallOff = hw[ni] + 4.2;
  const wallC = {
    x: cx + nor[ni].x * wallOff,
    z: cz + nor[ni].y * wallOff,
  };
  const wall = new THREE.Mesh(
    new THREE.BoxGeometry(len, 1.05, 0.35),
    new THREE.MeshStandardMaterial({ color: 0xd7dade, roughness: 0.85 })
  );
  // 真实高程赛道起点直道可能带坡度，维修区整体贴合当地路面高度（不再是固定 y=0）
  const baseY = roadElev(ni, hw[ni] + 4.2);
  wall.position.set(wallC.x, baseY + 0.55, wallC.z);
  wall.rotation.y = -Math.atan2(tan[ni].y, tan[ni].x);
  wall.castShadow = true;
  group.add(wall);

  const pitOff = hw[ni] + 16;
  const pit = new THREE.Mesh(
    new THREE.BoxGeometry(len * 0.72, 8.5, 13),
    new THREE.MeshStandardMaterial({ color: 0x8f97a3, roughness: 0.8 })
  );
  pit.position.set(cx + nor[ni].x * pitOff, baseY + 4.25, cz + nor[ni].y * pitOff);
  pit.rotation.y = -Math.atan2(tan[ni].y, tan[ni].x);
  pit.castShadow = true;
  const pitRoof = new THREE.Mesh(
    new THREE.BoxGeometry(len * 0.72 + 3, 0.6, 16),
    new THREE.MeshStandardMaterial({ color: 0x3a3f47, roughness: 0.7 })
  );
  pitRoof.position.set(pit.position.x, baseY + 8.9, pit.position.z);
  pitRoof.rotation.y = pit.rotation.y;
  group.add(pit, pitRoof);
  return group;
}

/* ================= 直道广告板（曲率小处两侧布设） ================= */
export function buildBoards(opts = {}) {
  const group = new THREE.Group();
  const colors = opts.boardPalette ?? [0xd0342c, 0xf2f3f5, 0x2f6db3, 0xf0b429, 0x1d9d74];
  let k = 0;
  for (let i = 0; i < N; i += 3) {
    if (Math.abs(curvS[i]) > 1 / 320 || (i % 42 !== 0)) continue;
    const side = k % 2 === 0 ? 1 : -1;
    const off = hw[i] + 4.6;
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(11, 0.95, 0.18),
      new THREE.MeshStandardMaterial({ color: colors[k % colors.length], roughness: 0.75 })
    );
    board.position.set(
      pts[i].x + nor[i].x * side * off,
      (groundAt ? groundAt(pts[i].x + nor[i].x * side * off, pts[i].y + nor[i].y * side * off) : 0) + 0.5,
      pts[i].y + nor[i].y * side * off
    );
    board.rotation.y = -Math.atan2(tan[i].y, tan[i].x);
    board.castShadow = true;
    group.add(board);
    k++;
    if (k > 40) break;
  }
  return group;
}

/* ================= 立交桥墩（geometry.bridges 桥位下方） ================= */
export function buildBridgePiers() {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.85, metalness: 0.05 });
  for (const b of bridges) {
    const i = indexAtDistance(b.s);
    const top = roadElev(i, 0) - 0.45;
    if (top < 1.2) continue;              // 地面衔接区不立柱
    for (const side of [1, -1]) {
      const off = side * hw[i] * 0.55;
      const gY = groundAt ? groundAt(pts[i].x + nor[i].x * off, pts[i].y + nor[i].y * off) : 0;
      const hgt = top - gY;
      if (hgt < 1) continue;
      const pier = new THREE.Mesh(new THREE.BoxGeometry(1.5, hgt, 2.4), mat);
      pier.position.set(pts[i].x + nor[i].x * off, gY + hgt / 2, pts[i].y + nor[i].y * off);
      pier.castShadow = true;
      group.add(pier);
    }
  }
  return group;
}

/* ================= 云层 =================
   旧版白色球体假白云已完全移除，由真实物理程序化大气天穹呈现。 */
export function buildClouds(opts = {}) {
  return new THREE.Group();
}

/* ================= 赛道整组重建（换赛道时调用） ================= */
export let gantryLampMats = [];

export function setGantryLights(lit) {
  const n = Math.max(0, Math.min(5, lit | 0));
  for (let k = 0; k < gantryLampMats.length; k++) {
    const mat = gantryLampMats[k];
    mat.emissive.setHex(k < n ? 0xff1806 : 0x110505);
    mat.emissiveIntensity = k < n ? 4 : 0.4;
    mat.userData.halo.visible = k < n;
  }
}


/* ================= 赛道外侧金属三波波形防撞护栏（FIA Armco Barrier） =================
   在弯道外侧铺设具有银白金属反光、立柱与红色反光片的三波护栏，赋予赛道极为逼真的工业感与安全防护质感。 */
export function buildGuardrails() {
  const group = new THREE.Group();
  const railMat = new THREE.MeshStandardMaterial({
    color: 0xc8cdd5,
    metalness: 0.78,
    roughness: 0.28,
  });
  const postMat = new THREE.MeshStandardMaterial({
    color: 0x474c54,
    metalness: 0.60,
    roughness: 0.45,
  });

  // 沿赛道寻找需要防护的弯道路段（半径 < 140m 的弯道外侧）
  const segList = [];
  for (let i = 0; i < N; i++) {
    // 弯道外侧或者桥梁引桥区
    if (Math.abs(curvS[i]) > 1 / 140) {
      segList.push(i);
    }
  }
  if (segList.length === 0) return group;

  // 聚合成连续的护栏段
  const clusters = [];
  let curCluster = [segList[0]];
  for (let idx = 1; idx < segList.length; idx++) {
    const prev = segList[idx - 1];
    const curr = segList[idx];
    if (curr === prev + 1 || (!isLinear && prev === N - 1 && curr === 0)) {
      curCluster.push(curr);
    } else {
      if (curCluster.length >= 6) clusters.push(curCluster);
      curCluster = [curr];
    }
  }
  if (curCluster.length >= 6) clusters.push(curCluster);

  const postGeo = new THREE.BoxGeometry(0.12, 1.15, 0.14);

  clusters.forEach((indices) => {
    // 护栏建在曲率外侧
    const iMid = indices[Math.floor(indices.length / 2)];
    const side = curvS[iMid] > 0 ? -1 : 1;
    const off = i => side * (hw[i] + 1.6);
    const offInner = i => side * (hw[i] + 1.48);

    // 护栏双波面条带
    const railGeo = ribbonGeometry(indices, off, offInner, 0.58, () => [0.92, 0.94, 0.96], 12);
    const railMesh = new THREE.Mesh(railGeo, railMat);
    railMesh.castShadow = true;
    railMesh.receiveShadow = true;
    group.add(railMesh);

    // 每隔 3~4 个采样点立一根金属柱
    for (let k = 0; k < indices.length; k += 3) {
      const i = indices[k];
      const p = pts[i], n = nor[i];
      const o = off(i);
      const px = p.x + n.x * o;
      const pz = p.y + n.y * o;
      const gy = groundAt ? groundAt(px, pz) : (roadElev(i, o) - 0.2);
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(px, gy + 0.55, pz);
      post.rotation.y = -Math.atan2(tan[i].y, tan[i].x);
      post.castShadow = true;
      group.add(post);
    }
  });

  return group;
}
