// 赛道 3D 渲染共享件：几何工厂（ribbon/quad）、程序化贴图、确定噪声、采样带。
// 被 track/props.js 与各赛道个性化模块（track/tracks/<id>.js）共用；
// 赛道权威数据一律 import 自 src/track/geometry.js（与物理判定同源）。
import * as THREE from "three";
import { BANK_EXTENSION } from "../../track/surface.js";
import {
  pts, N, nor, tan, hw, cumDist, curvS, isLinear, roadElev, bridges, indexAtDistance,
  LAP_LENGTH, h as roadH, bank as roadBank, grade as roadGrade, terrainAt
} from "../../track/geometry.js";

export let maxAniso = 4;
export function setMaxAnisotropy(v) { maxAniso = Math.max(1, v | 0); }

export function hash01(a, b) {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/* ================= 条带几何 =================
   在采样点 i 处取横向偏移 oA(i)、oB(i) 的两列顶点，逐段连成四边形条带。
   绕序自动校正：段的前进方向恒为 +tan，因此当面朝上时必须 oA > oB，
   否则翻转三角剖分（左右侧条带共用同一构建器）。
   UV：u 横向 0→1，v 沿赛道里程每 vRepeat 米（默认 8m）重复一次（配合沥青纹理）。 */
export function ribbonGeometry(idxList, oA, oB, y, colorAt, vRepeat = 8) {
  const segs = idxList.length - 1;
  const pos = new Float32Array(segs * 4 * 3);
  const col = new Float32Array(segs * 4 * 3);
  const uv = new Float32Array(segs * 4 * 2);
  const idx = new Uint32Array(segs * 6);
  let vp = 0, up = 0, ip = 0;
  const pushVert = (i, off, u, distOverride = null) => {
    const p = pts[i], n = nor[i];
    pos[vp] = p.x + n.x * off;
    pos[vp + 1] = y + roadElev(i, off);   // 纵向起伏 + banking 横坡（弯道外侧更高）
    pos[vp + 2] = p.y + n.y * off;
    const c = colorAt ? colorAt(i, u) : [1, 1, 1];
    col[vp] = c[0]; col[vp + 1] = c[1]; col[vp + 2] = c[2];
    uv[up] = u;
    const curDist = distOverride != null ? distOverride : (cumDist[i] ?? 0);
    uv[up + 1] = curDist / vRepeat;
    vp += 3; up += 2;
  };
  for (let s = 0; s < segs; s++) {
    const i0 = idxList[s], i1 = idxList[s + 1];
    const base = s * 4;
    // 跨起点线闭合段 (N-1 -> 0) 使用累积总里程 cumDist[N]，消除 UV 倒流 Mipmap 阴影暗带
    const dist1 = (!isLinear && i0 === N - 1 && i1 === 0 && cumDist && cumDist.length > N)
      ? cumDist[N]
      : (cumDist[i1] ?? 0);
    pushVert(i0, oA(i0), 0);
    pushVert(i0, oB(i0), 1);
    pushVert(i1, oA(i1), 0, dist1);
    pushVert(i1, oB(i1), 1, dist1);
    const flip = oB(i0) > oA(i0);
    if (!flip) {
      idx[ip++] = base; idx[ip++] = base + 2; idx[ip++] = base + 3;
      idx[ip++] = base; idx[ip++] = base + 3; idx[ip++] = base + 1;
    } else {
      idx[ip++] = base; idx[ip++] = base + 3; idx[ip++] = base + 2;
      idx[ip++] = base; idx[ip++] = base + 1; idx[ip++] = base + 3;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  return g;
}

export function quadSegmentsGeometry(segPairs, oA, oB, y, colorAt, vRepeat = 8) {
  const n = segPairs.length;
  const pos = new Float32Array(n * 4 * 3);
  const col = new Float32Array(n * 4 * 3);
  const uv = new Float32Array(n * 4 * 2);
  const idx = new Uint32Array(n * 6);
  let vp = 0, up = 0, ip = 0;
  const pushVert = (i, off, u, distOverride = null) => {
    const p = pts[i], nn = nor[i];
    pos[vp] = p.x + nn.x * off;
    pos[vp + 1] = y + roadElev(i, off);   // 纵向起伏 + banking 横坡（弯道外侧更高）
    pos[vp + 2] = p.y + nn.y * off;
    const c = colorAt ? colorAt(i, u) : [1, 1, 1];
    col[vp] = c[0]; col[vp + 1] = c[1]; col[vp + 2] = c[2];
    uv[up] = u;
    const curDist = distOverride != null ? distOverride : (cumDist[i] ?? 0);
    uv[up + 1] = curDist / vRepeat;
    vp += 3; up += 2;
  };
  for (let s = 0; s < n; s++) {
    const [i0, i1] = segPairs[s];
    const base = s * 4;
    const dist1 = (!isLinear && i0 === N - 1 && i1 === 0 && cumDist && cumDist.length > N)
      ? cumDist[N]
      : (cumDist[i1] ?? 0);
    pushVert(i0, oA(i0), 0);
    pushVert(i0, oB(i0), 1);
    pushVert(i1, oA(i1), 0, dist1);
    pushVert(i1, oB(i1), 1, dist1);
    const flip = oB(i0) > oA(i0);
    if (!flip) {
      idx[ip++] = base; idx[ip++] = base + 2; idx[ip++] = base + 3;
      idx[ip++] = base; idx[ip++] = base + 3; idx[ip++] = base + 1;
    } else {
      idx[ip++] = base; idx[ip++] = base + 3; idx[ip++] = base + 2;
      idx[ip++] = base; idx[ip++] = base + 1; idx[ip++] = base + 3;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  return g;
}

// 采样下标序列：闭环首尾相接，直线不回绕
export function sampleIndices() {
  const list = [];
  const last = isLinear ? N - 1 : N;
  for (let i = 0; i <= last; i++) list.push(isLinear ? i : i % N);
  return list;
}

/* 可平铺值噪声：size×size 随机格点 + 平滑双线性插值，边界回绕 → 贴图无缝。
   沥青用它做"多尺度"细节：一层噪声只负责一个尺度，合成后才像真实路面。 */
function latticeNoise(size, seed) {
  const a = new Float32Array(size * size);
  let s = seed >>> 0;
  for (let i = 0; i < a.length; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    a[i] = s / 4294967296;
  }
  return (x, y) => {
    const fx = x * size, fy = y * size;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = fx - x0, ty = fy - y0;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const i0 = ((x0 % size) + size) % size, i1 = (i0 + 1) % size;
    const j0 = ((y0 % size) + size) % size, j1 = (j0 + 1) % size;
    const v00 = a[j0 * size + i0], v10 = a[j0 * size + i1];
    const v01 = a[j1 * size + i0], v11 = a[j1 * size + i1];
    return (v00 + (v10 - v00) * sx) * (1 - sy) + (v01 + (v11 - v01) * sx) * sy;
  };
}

// 骨料按米平铺，积胶和胎屑另用赛车线坐标。保留 mipmap 避免远处颗粒闪烁。
export const ASPHALT_TILE = 4.5;
export const WEAR_SPAN = 12;
export const WEAR_REPEAT = 46;

function roadTexture(bytes, w, h, wrapS = THREE.RepeatWrapping) {
  const tex = new THREE.DataTexture(bytes, w, h);
  tex.wrapS = wrapS;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

// 同一次采样取得积胶的反照率系数 (R) 和磨光程度 (G，Three.js 粗糙度通道)。
function rubberTexture() {
  const w = 512, h = 1024, data = new Uint8Array(w * h * 4);
  const noise = latticeNoise(32, 0xc721e);
  for (let y = 0; y < h; y++) {
    const v = y / h, angle = v * 2 * Math.PI;
    const wander = 0.17 * Math.sin(angle) + 0.08 * Math.cos(3 * angle);
    for (let x = 0; x < w; x++) {
      const u = x / w, off = (u - 0.5) * WEAR_SPAN;
      const d = Math.abs(off - wander);
      // 多车走线叠成不规则的宽磨耗区，只有实际发生滑移时才由胎印系统绘制轮迹。
      const streak = noise(7 * u + wander, v) * 0.42 + noise(1.8 * u, v) * 0.58;
      const polish = 0.14 * streak * Math.exp(-0.21 * d * d);
      // 细小碎胶集中在常用走线两侧，最外侧留白，防止夹取贴图边缘产生长线。
      const scatter = Math.exp(-0.75 * (d - 3.5) ** 2) * noise(1.5 * u, v);
      const fleck = hash01(x, y) < 0.054 * scatter && Math.abs(off) < 5.6;
      const p = (y * w + x) * 4;
      data[p] = fleck ? 68 : 255 * (1 - polish);
      data[p + 1] = fleck ? 236 : 223 - polish * 38;
      data[p + 3] = 255;
    }
  }
  const tex = roadTexture(data, w, h, THREE.ClampToEdgeWrapping);
  tex.channel = 1;
  return tex;
}

let _cachedAsphaltTex = null;
export function asphaltTextures() {
  if (_cachedAsphaltTex) return _cachedAsphaltTex;
  const S = 512;
  const color = new Uint8Array(S * S * 4), normal = new Uint8Array(S * S * 4);
  const height = new Float32Array(S * S);
  const patch = latticeNoise(7, 0x9e3779b9);
  const coarse = latticeNoise(54, 0x85ebca6b);
  const fine = latticeNoise(197, 0xc2b2ae35);
  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S, i = y * S + x;
      const grain = hash01(x, y) - 0.5;
      const stone = fine(u, v) - 0.5, bed = coarse(u, v) - 0.5;
      const tone = 64 + 4 * (patch(u, v) - 0.5) + bed * 8 + stone * 18 + grain * 34;
      color[i * 4] = tone;
      color[i * 4 + 1] = tone + 1;
      color[i * 4 + 2] = tone + 2;
      color[i * 4 + 3] = 255;
      height[i] = 0.19 * bed + 0.50 * stone + 0.12 * grain;
    }
  }
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = height[y * S + (x + 1) % S] - height[y * S + (x + S - 1) % S];
      const dy = height[((y + 1) % S) * S + x] - height[((y + S - 1) % S) * S + x];
      const scale = 127.5 / Math.hypot(dx, dy, 1);
      const p = (y * S + x) * 4;
      normal[p] = Math.round(127.5 - dx * scale);
      normal[p + 1] = Math.round(127.5 - dy * scale);
      normal[p + 2] = Math.round(127.5 + scale);
      normal[p + 3] = 255;
    }
  }
  const map = roadTexture(color, S, S);
  map.colorSpace = THREE.SRGBColorSpace;
  _cachedAsphaltTex = { map, normalMap: roadTexture(normal, S, S), roughnessMap: rubberTexture() };
  return _cachedAsphaltTex;
}

/* ================= 高写实草地纹理（无缝多尺度有机草坪，彻底消除高频修剪条纹摩尔纹） ================= */
export function grassTextures() {
  const S = 512;
  const colCv = document.createElement("canvas");
  colCv.width = S; colCv.height = S;
  const cc = colCv.getContext("2d");
  const colImg = cc.createImageData(S, S);
  const cd = colImg.data;

  const roughCv = document.createElement("canvas");
  roughCv.width = S; roughCv.height = S;
  const rc = roughCv.getContext("2d");
  const roughImg = rc.createImageData(S, S);
  const rd = roughImg.data;

  const nLow = latticeNoise(4, 0x1b873593);
  const nMid = latticeNoise(14, 0x85ebca6b);
  const nFine = latticeNoise(48, 0xc2b2ae35);

  for (let y = 0; y < S; y++) {
    const v = y / S;
    // 极柔和的宽幅单周期草坪明暗起伏（替代旧版 8 条硬切细条纹，彻底杜绝远景摩尔纹）
    const softMow = Math.sin(v * Math.PI * 2) * 0.032;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const low = nLow(u, v) - 0.5;
      const mid = nMid(u, v) - 0.5;
      const fine = nFine(u, v) - 0.5;
      const shade = low * 0.24 + mid * 0.16 + fine * 0.10 + softMow;
      const dry = Math.max(0, low * 0.8 + mid * 0.4); // 微量自然枯黄草斑

      const p = (y * S + x) * 4;
      cd[p] = Math.min(255, Math.max(0, 76 + shade * 48 + dry * 28));
      cd[p + 1] = Math.min(255, Math.max(0, 95 + shade * 62 + dry * 12));
      cd[p + 2] = Math.min(255, Math.max(0, 46 + shade * 38));
      cd[p + 3] = 255;

      const rByte = Math.min(255, Math.max(175, Math.floor((0.86 - shade * 0.18) * 255)));
      rd[p] = rByte; rd[p + 1] = rByte; rd[p + 2] = rByte; rd[p + 3] = 255;
    }
  }

  cc.putImageData(colImg, 0, 0);
  rc.putImageData(roughImg, 0, 0);

  const map = new THREE.CanvasTexture(colCv);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAniso;

  const roughnessMap = new THREE.CanvasTexture(roughCv);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.minFilter = THREE.LinearMipmapLinearFilter;
  roughnessMap.anisotropy = maxAniso;

  return { map, roughnessMap };
}

export function grassTexture() {
  return grassTextures().map;
}

/* 地形高度采样：DEM 基底 + 赛道走廊。
   距中心线 ≤ hw+7 内恒为路面 -0.35（草肩，完整覆盖路缘），再用 40m smoothstep
   过渡到真实地形基面（无 DEM 的赛道基面为 0）。
   实测斯帕有 102m 落差：只有让草地跟随真实地势，才不会在 Les Combes/Paul Frère
   之间出现 40m 高的路堤悬崖。近邻路段按弧长分簇、只跟随最近的一条，
   避免不同高程的并行路段互相抬升把桥洞/路面填死。
   坡度上限 1.5:1 随距离放宽，保证陡峭切坡也不会从外侧斜切盖住沥青。 */
export function makeGroundSampler() {
  const CELL = 60, STRIDE = 2;
  const grid = new Map();
  for (let i = 0; i < N; i += STRIDE) {
    const k = Math.floor(pts[i].x / CELL) + "_" + Math.floor(pts[i].y / CELL);
    let a = grid.get(k);
    if (!a) { a = []; grid.set(k, a); }
    a.push(i);
  }
  const inBridgeZone = (i) => {
    for (let b = 0; b < bridges.length; b++) {
      let ds = Math.abs(cumDist[i] - bridges[b].s);
      if (!isLinear) ds = Math.min(ds, LAP_LENGTH - ds);
      if (ds < 145) return true;      // 桥面隆起台地区（W=190 的主体段）
    }
    return false;
  };
  // 同一条路段的判定按「沿赛道弧长差」而非 2D 距离：立交处上下层几乎重合，
  // 2D 距离会把桥面与桥洞样本并进同一簇，导致桥洞被填成桥面高度的草墙。
  const alongGap = (a, b) => {
    let d = Math.abs(cumDist[a] - cumDist[b]);
    if (!isLinear) d = Math.min(d, LAP_LENGTH - d);
    return d;
  };
  const FALL = 40;   // 草肩外 → 地形基面的过渡宽度（米）
  return (x, z) => {
    const base = terrainAt ? terrainAt(x, z) : 0;   // 真实地势（无 DEM 时为 0 平面）
    const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL);
    const cand = [];
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const cell = grid.get((gx + ox) + "_" + (gz + oz));
        if (!cell) continue;
        for (let c = 0; c < cell.length; c++) {
          const i = cell[c];
          const dx = pts[i].x - x, dz = pts[i].y - z;
          const d2 = dx * dx + dz * dz;
          if (d2 < 3600) cand.push([d2, i]);   // 半径 60m 内
        }
      }
    }
    if (cand.length === 0) return base;
    cand.sort((a, b) => a[0] - b[0]);
    // 按路段分簇（样点弧长相差 <120m 归为同一路段）；桥面分支在有地面分支可依时剔除，
    // 保证立交桥洞下方地面跟随下层道路而不是隆起填死涵洞。
    const clusters = [];
    for (const [d2, i] of cand) {
      let placed = false;
      for (const cl of clusters) {
        for (const j of cl.pts) {
          if (alongGap(i, j) < 120) { cl.pts.push(i); placed = true; break; }
        }
        if (placed) break;
      }
      if (!placed) clusters.push({ pts: [i], bridge: inBridgeZone(i) });
    }
    let live = clusters.filter(cl => !(cl.bridge && clusters.length > 1));
    if (live.length === 0) live = clusters.slice(0, 1);
    // 跟随最近路段（pts[0] 是该簇最近样点）：并行路段高程差很大时以近者为准，
    // 避免远侧高地把低处路面周围的草地整体抬高。
    let i = live[0].pts[0], d = Infinity, dx = 0, dz = 0;
    for (const cl of live) {
      const k = cl.pts[0];
      const ex = x - pts[k].x, ez = z - pts[k].y;
      const e = Math.sqrt(ex * ex + ez * ez);
      if (e < d) { d = e; i = k; dx = ex; dz = ez; }
    }
    const dLat = dx * nor[i].x + dz * nor[i].y;
    // 网格每 2 个采样点取 1 个，最近样点可能沿赛道偏出 10~20m；
    // 用纵向坡度把基准高度校正回目标位置，否则陡坡/立交引道上草地会高出路面。
    const dLong = dx * tan[i].x + dz * tan[i].y;
    const inner = hw[i] + BANK_EXTENSION;
    const baseY = roadH[i] + roadGrade[i] * Math.max(-40, Math.min(40, dLong));
    const roadY = baseY + roadBank[i] * Math.max(-inner, Math.min(inner, dLat));
    // 平地草肩到 hw+7：比沥青/路缘外沿再宽 4.5m 以上，网格三角形怎么跨都低于路面。
    const shoulder = hw[i] + 7;
    const t = Math.max(0, Math.min(1, (d - shoulder) / FALL));
    const fall = t * t * (3 - 2 * t);
    const y = (roadY - 0.35) * (1 - fall) + base * fall;
    const cap = roadY - 0.35 + Math.max(0, d - shoulder) * 1.5;
    return Math.min(y, cap);
  };
}

export function checkerTexture(c1, c2) {
  const cv = document.createElement("canvas");
  cv.width = 160; cv.height = 32;
  const c = cv.getContext("2d");
  for (let y = 0; y < 2; y++) {
    for (let x = 0; x < 10; x++) {
      c.fillStyle = (x + y) % 2 ? c1 : c2;
      c.fillRect(x * 16, y * 16, 16, 16);
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  return tex;
}

// 白漆透出颗粒，边界留出少量缺口。整条线仍是连续的可投影几何面。
export function edgePaintTexture() {
  const w = 32, h = 1024, bytes = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dust = hash01(x, y);
      const edge = Math.min(x, w - 1 - x);
      const worn = edge < 1.15 * hash01(0, y >> 1) || dust < 0.028;
      const p = (y * w + x) * 4;
      bytes[p] = bytes[p + 1] = bytes[p + 2] = (worn ? 84 : 189) + 58 * dust;
      bytes[p + 3] = 255;
    }
  }
  return roadTexture(bytes, w, h, THREE.ClampToEdgeWrapping);
}

// 路缘石的起伏由网格提供。贴图只表达混凝土、接缝、磨损与限界漆。
// 左右半幅复用同一组色块，后半幅在靠白线一侧加浅蓝窄条。
export function kerbTextures(palette) {
  const W = 512, H = 256 * palette.length;
  const col = new Uint8Array(W * H * 4), bump = new Uint8Array(W * H * 4);
  const grain = latticeNoise(64, 0x18e6b9);
  for (let y = 0; y < H; y++) {
    const base = palette[Math.floor(y / 256)];
    const seam = Math.min(y % 256, 255 - y % 256);
    for (let x = 0; x < W; x++) {
      const u = (x % 256) / 256, v = y / H;
      const dust = hash01(x, y) - 0.5;
      const blue = x >= 256 && u < 0.085 + dust * 0.004;
      const chip = grain(u, v);
      const joint = !blue && seam < 1.4 + dust * 0.8;
      const worn = chip + dust * 0.36 > 1.0;
      const rgb = blue ? 0x299add : joint ? 0x545252 : worn ? 0x99958a : base;
      const tread = Math.exp(-17 * (u - 0.32) ** 2);
      const scuff = 0.45 * grain(u, v * 0.12) + 0.55 * hash01(x % 256, 263);
      const value = (1 - tread * scuff * 0.43) * (0.91 + chip * 0.13);
      const i = (y * W + x) * 4;
      for (let k = 0; k < 3; k++) {
        col[i + k] = Math.min(255, ((rgb >> (16 - 8 * k)) & 255) * value + dust * 21);
        bump[i + k] = joint ? 65 : 148 + dust * 29 + 16 * chip;
      }
      col[i + 3] = bump[i + 3] = 255;
    }
  }
  const map = roadTexture(col, W, H, THREE.ClampToEdgeWrapping);
  const bumpMap = roadTexture(bump, W, H, THREE.ClampToEdgeWrapping);
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, bumpMap };
}


/* ================= 国际大奖赛风格赞助商广告牌贴图 ================= */
let _cachedBoardTextures = null;
export function boardTextures() {
  if (_cachedBoardTextures) return _cachedBoardTextures;

  const W = 512, H = 64;
  const themes = [
    // 0: 经典 Rolex 绿金奢华风
    (c) => {
      c.fillStyle = "#0a3a22"; c.fillRect(0, 0, W, H);
      c.fillStyle = "#d4af37"; c.fillRect(0, 0, W, 4); c.fillRect(0, H - 4, W, 4);
      c.fillStyle = "#f6c342";
      // 中间金色冠状线条与金字横带
      c.fillRect(W * 0.42, 14, W * 0.16, 6);
      c.fillRect(W * 0.40, 26, W * 0.20, 16);
      c.fillStyle = "#0a3a22";
      c.font = "bold 13px sans-serif";
      c.textAlign = "center";
      c.fillText("PRECISION", W * 0.5, 39);
      // 两侧金黄色速度斜纹
      c.fillStyle = "rgba(212, 175, 55, 0.45)";
      for (let i = 24; i < 140; i += 22) {
        c.beginPath(); c.moveTo(i, 12); c.lineTo(i + 14, 12); c.lineTo(i + 4, H - 12); c.lineTo(i - 10, H - 12); c.fill();
      }
      for (let i = W - 140; i < W - 20; i += 22) {
        c.beginPath(); c.moveTo(i, 12); c.lineTo(i + 14, 12); c.lineTo(i + 4, H - 12); c.lineTo(i - 10, H - 12); c.fill();
      }
    },
    // 1: Pirelli 竞速红黄风
    (c) => {
      c.fillStyle = "#ffd100"; c.fillRect(0, 0, W, H);
      c.fillStyle = "#d01919"; c.fillRect(0, 0, W, 5); c.fillRect(0, H - 5, W, 5);
      c.fillStyle = "#d01919"; c.fillRect(W * 0.32, 12, W * 0.36, 40);
      c.fillStyle = "#ffffff";
      c.font = "italic 900 22px sans-serif";
      c.textAlign = "center";
      c.fillText("RACING GRIP", W * 0.5, 40);
      // 黑色斜纹旗格装饰
      c.fillStyle = "#111111";
      for (let i = 18; i < 120; i += 20) {
        c.beginPath(); c.moveTo(i, 10); c.lineTo(i + 12, 10); c.lineTo(i + 2, H - 10); c.lineTo(i - 10, H - 10); c.fill();
      }
      for (let i = W - 120; i < W - 15; i += 20) {
        c.beginPath(); c.moveTo(i, 10); c.lineTo(i + 12, 10); c.lineTo(i + 2, H - 10); c.lineTo(i - 10, H - 10); c.fill();
      }
    },
    // 2: DHL 动感物流黄红风
    (c) => {
      c.fillStyle = "#ffcc00"; c.fillRect(0, 0, W, H);
      c.fillStyle = "#d40511";
      c.fillRect(0, 0, W, 4); c.fillRect(0, H - 4, W, 4);
      c.beginPath();
      c.moveTo(W * 0.30, 8); c.lineTo(W * 0.70, 8); c.lineTo(W * 0.65, H - 8); c.lineTo(W * 0.25, H - 8);
      c.fill();
      c.fillStyle = "#ffffff";
      c.font = "italic 900 24px sans-serif";
      c.textAlign = "center";
      c.fillText("SPEED EXPRESS", W * 0.48, 41);
    },
    // 3: 航空科技深蓝白羽风
    (c) => {
      c.fillStyle = "#0c2c62"; c.fillRect(0, 0, W, H);
      c.fillStyle = "#00a4e4"; c.fillRect(0, 0, W, 4); c.fillRect(0, H - 4, W, 4);
      c.fillStyle = "#ffffff";
      c.font = "bold 20px sans-serif";
      c.textAlign = "center";
      c.fillText("AERO MOTORS", W * 0.5, 39);
      c.fillStyle = "#00a4e4";
      c.fillRect(W * 0.41, 46, W * 0.18, 4);
      // 科技流线波纹
      c.strokeStyle = "rgba(0, 164, 228, 0.6)";
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(20, 32); c.lineTo(130, 32); c.lineTo(150, 16);
      c.moveTo(W - 20, 32); c.lineTo(W - 130, 32); c.lineTo(W - 150, 48);
      c.stroke();
    },
    // 4: 碳黑红白竞技煞车风
    (c) => {
      c.fillStyle = "#181a1f"; c.fillRect(0, 0, W, H);
      c.fillStyle = "#e52424"; c.fillRect(0, 0, W, 4); c.fillRect(0, H - 4, W, 4);
      c.fillStyle = "#e52424"; c.fillRect(W * 0.36, 12, W * 0.28, 40);
      c.fillStyle = "#ffffff";
      c.font = "900 21px sans-serif";
      c.textAlign = "center";
      c.fillText("BRAKE TECH", W * 0.5, 39);
      // 黑白终点方格纹
      for (let x = 20; x < 120; x += 16) {
        for (let y = 14; y < H - 14; y += 18) {
          c.fillStyle = (x + y) % 32 === 0 ? "#ffffff" : "#e52424";
          c.fillRect(x, y, 14, 16);
        }
      }
      for (let x = W - 120; x < W - 20; x += 16) {
        for (let y = 14; y < H - 14; y += 18) {
          c.fillStyle = (x + y) % 32 === 0 ? "#ffffff" : "#e52424";
          c.fillRect(x, y, 14, 16);
        }
      }
    }
  ];

  _cachedBoardTextures = themes.map((draw) => {
    const cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d");
    draw(ctx);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    return tex;
  });

  return _cachedBoardTextures;
}

/* ================= 看台密集座椅矩阵纹理 ================= */
let _cachedSeatTextures = new Map();
export function grandstandSeatTexture(baseHex = "#5a6c86") {
  if (_cachedSeatTextures.has(baseHex)) return _cachedSeatTextures.get(baseHex);
  const W = 256, H = 128;
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const c = cv.getContext("2d");

  // 底色阶梯
  c.fillStyle = "#7b838f";
  c.fillRect(0, 0, W, H);

  // 密集排布的看台座椅（16 列 × 8 排）
  const cols = 16, rows = 8;
  const seatW = W / cols - 3;
  const seatH = H / rows - 4;

  const colorVariants = [baseHex, "#c73232", "#3b6fb6", "#f2b824"];
  const theme = colorVariants[Math.abs(baseHex.split("").reduce((a, b) => a + b.charCodeAt(0), 0)) % colorVariants.length];

  for (let r = 0; r < rows; r++) {
    for (let cl = 0; cl < cols; cl++) {
      if (cl === 7 || cl === 8) {
        // 中间走道楼梯（深灰带黄色走道边缘）
        c.fillStyle = "#505660";
        c.fillRect(cl * (W / cols), r * (H / rows), W / cols, H / rows);
        c.fillStyle = "rgba(255, 210, 0, 0.4)";
        c.fillRect(cl * (W / cols), r * (H / rows) + H / rows - 2, W / cols, 2);
        continue;
      }
      const x = cl * (W / cols) + 1.5;
      const y = r * (H / rows) + 2;

      // 座椅阴影
      c.fillStyle = "#2c3038";
      c.fillRect(x + 1, y + 1, seatW, seatH);

      // 座椅主体靠背
      c.fillStyle = theme;
      c.fillRect(x, y, seatW, seatH * 0.75);

      // 座椅坐垫高光
      c.fillStyle = "rgba(255, 255, 255, 0.25)";
      c.fillRect(x, y + seatH * 0.5, seatW, seatH * 0.25);
    }
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  _cachedSeatTextures.set(baseHex, tex);
  return tex;
}
