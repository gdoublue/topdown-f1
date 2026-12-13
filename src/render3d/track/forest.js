import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { canvas, plantGroves, randomStream, turf } from "./vegetation.js";
import { sampleGroundMeshY } from "./props.js";

// 云杉的枝层从梢到根逐步加宽，每根主枝再分出下垂的针叶小枝。
function needles() {
  const c = canvas(512), rand = randomStream(755);
  for (let row = 0; row < 46; row++) {
    const t = row / 46, y = 6 + t * 429;
    const radius = (0.04 + 0.96 * Math.pow(t, 0.9)) * 236;
    for (const side of [-1, 1]) {
      const len = radius * (0.33 + rand() * 0.66), light = rand();
      const drop = (rand() * 0.34 + 0.06) * len;
      for (let j = 0; j < len; j += 1.1) {
        const u = j / len, x = 256 + j * side;
        const top = y + drop * u + 9*rand() - u*u*10;
        const size = (10 + 15 * rand()) * (1 - u * 0.72);
        const k = (0.45 + 0.55 * u) * (0.38 + light + rand() * 0.65);
        c.strokeStyle = 'rgb(' + [16 + 46*k,35 + 52*k,28 + 34*k].join(',') + ')';
        c.lineWidth = 1.5 + rand() * 3;
        c.beginPath();
        c.moveTo(x, top - 4);
        c.lineTo(x + side * size * 0.76, top + size);
        c.stroke();
      }
    }
  }
  return c.canvas;
}

// 羽状叶沿弯曲主脉两侧展开，叶片之间保留透光的缝隙。
function frond() {
  const c = canvas(512), rand = randomStream(65);
  c.fillStyle = "#8f9542";
  c.fillRect(253, 0, 6, 512);
  for (let i = 0; i < 107; i++) {
    const u = i / 107, y = 500 - u * 484;
    for (const d of [-1, 1]) {
      const w = Math.sin(Math.PI * u) ** 0.63 * (165 + rand() * 86);
      c.fillStyle = ["#729442","#40612b","#557732","#7f933f"][Math.floor(rand() * 4)];
      c.beginPath();
      c.moveTo(256, y);
      c.quadraticCurveTo(256 + d * w * 0.7, y - 12, 256 + d * w, y - rand() * 43);
      c.lineTo(256, y + 9);
      c.fill();
    }
  }
  return c.canvas;
}

function species(palm) {
  const map = new T.CanvasTexture(palm ? frond() : needles());
  map.colorSpace = T.SRGBColorSpace;
  function model(count, segments) {
    const leaves = [];
    for (let j = 0; j < count; j++) {
      const g = new T.PlaneGeometry(1, 1, palm ? 2 : 1, segments);
      const { position: p, uv } = g.attributes;
      const colors = [];
      const tier = j / count;
      for (let i = 0; i < p.count; i++) {
        const t = uv.getY(i), x = p.getX(i);
        if (palm) {
          const y = 8 + (2.7 + tier * 3) * t - (5.3 - tier * 1.7) * t*t;
          p.setXYZ(i, x * 1.75, y - Math.abs(x)*0.58, t*(4.3 - tier * 1.55));
        } else {
          p.setXYZ(i, x * 8.2, 1 + 9.2*t, Math.sin(Math.PI*t) * (0.12 + tier*0.42));
        }
        const k = palm ? 0.64 + tier * 0.86 : 0.7 + t * 0.52;
        colors.push(k, k, k);
      }
      g.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
      leaves.push(g.rotateY(palm ? j * 2.4 : tier * Math.PI));
    }
    const wood = new T.CylinderGeometry(palm ? 0.105 : 0.025, 0.23, palm ? 8.55 : 8, 6, 1, true);
    wood.translate(0, palm ? 3.8 : 3.45, 0);
    if (palm) {
      const pos = wood.attributes.position;
      for (let i = 0; i < pos.count; i++) if (pos.getY(i) < 0) pos.setX(i, pos.getX(i) - 0.84);
    }
    return { wood, leaves: mergeGeometries(leaves) };
  }
  const near = palm ? model(13, 5) : model(4, 4);
  const mid = palm ? model(9, 3) : model(3, 2);
  return { map, shapes: [mid, near, palm ? model(7, 2) : model(2, 1), near] };
}

// 按路段索引道路与设施的留白区。折返处同时检查两段路，直道使用包含缓冲区的完整长度。
export function plantCircuit(ctx, profile) {
  const { pts, nor, hw, N, indexAtDistance, cumDist, isLinear, LAP_LENGTH } = ctx;
  const { seed, grass, spacing, min, spread, count, height, tint, pine, palm, hedge, cypress, oval } = profile;
  const rand = randomStream(seed);
  const length = isLinear ? cumDist[N - 1] : LAP_LENGTH;
  const leaves = [], special = [], grid = new Map(), bins = new Map();
  const key = (x, z) => x * 10000 + z;
  const hue = new T.Color(tint);
  for (let i = 0; i < N; i++) {
    const p = pts[i], x = Math.floor(p.x / 80), z = Math.floor(p.y / 80);
    const limit = hw[i] + (cumDist[i] < 200 || (!isLinear && cumDist[i] > length-160) ? 48 : 12);
    for (let a = x-1; a <= x+1; a++) for (let b = z-1; b <= z+1; b++) {
      const k = key(a,b);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push({ x:p.x, z:p.y, limit });
    }
  }
  const clear = ctx.clearings ?? [];
  function plant(x, z, h, w, shrub = false) {
    const bx = Math.floor(x / 16), bz = Math.floor(z / 16);
    for (let a = bx-1; a <= bx+1; a++) for (let b = bz-1; b <= bz+1; b++) {
      if (bins.get(key(a,b))?.some(p => (p.x-x)**2 + (p.z-z)**2 < ((p.width+w)*0.34)**2)) return;
    }
    let distance = Infinity;
    for (const p of grid.get(key(Math.floor(x/80), Math.floor(z/80))) ?? []) {
      const d = (p.x-x)**2 + (p.z-z)**2;
      if (d < (p.limit + w/2)**2) return;
      distance = Math.min(distance, d);
    }
    if (clear.some(p => (p.x-x)**2 + (p.z-z)**2 < (p.r + w/2)**2)) return;
    const tree = {
      x, z, y: sampleGroundMeshY(x,z), height:h, width:w, shrub, detail:!shrub && distance < 61*61,
      hue:rand(), angle:rand()*Math.PI*2, shade:0.78+rand()*0.48, tint:hue,
    };
    if (!bins.has(key(bx,bz))) bins.set(key(bx,bz), []);
    bins.get(key(bx,bz)).push(tree);
    ((pine || palm) && !shrub ? special : leaves).push(tree);
  }
  for (const side of [-1,1]) {
    for (let s = 0; s < length; s += spacing*(0.5+rand())) {
      const i = indexAtDistance(s), n = nor[i], p = pts[i];
      const offset = side * (min + spread*rand()**2 + (oval && side < 0 ? 42 : 0));
      const x = p.x + n.x*offset, z = p.y + n.y*offset;
      const base = height * (0.72 + 0.62*rand());
      const slender = cypress && rand() < 0.16;
      for (let j = 0; j < count; j++) {
        const h = base * (0.7 + 0.57*rand());
        const w = h * (slender ? 0.24 : pine ? 0.35+0.22*rand() : palm ? 0.68 : 0.87);
        const a = x + (rand()-0.5)*62, b = z + (rand()-0.5)*62;
        plant(a, b, h, w);
        if (j % 4 === 0) {
          const undergrowth = pine && rand() < 0.26 ? 7 + rand()*5 : 2 + rand()*3;
          plant(a+4,b-3, undergrowth, 4+rand()*5, true);
        }
      }
      if (hedge || palm) {
        const dist = side * (hedge ? 85 + 120*rand() : 60+rand()*36);
        for (let j = 0; j < 22; j++) {
          const k = indexAtDistance(Math.min(s+j*4,length-1));
          plant(pts[k].x + nor[k].x*dist, pts[k].y + nor[k].y*dist, 3+rand()*2, 5.5, true);
        }
      }
    }
  }
  turf(ctx.ground, leaves.concat(special), grass);
  plantGroves(ctx, leaves);
  if (special.length) plantGroves(ctx, special, species(palm));
}
