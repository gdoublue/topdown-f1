import * as T from "three";
import { canvas, plantGroves, randomStream, turf } from "../vegetation.js";
import { sampleGroundMeshY } from "../props.js";
import { shanghaiEdge } from "../../../track/tracks/shanghai.js";

const tau = Math.PI * 2;
function groveLayout(ctx) {
  const { pts, nor, hw, curvS, cumDist, LAP_LENGTH, indexAtDistance } = ctx;
  const rand = randomStream(361);
  const spots = [];
  const bins = new Map();
  const key = (x, z) => x * 1024 + z;
  // 把整圈护墙、维修区、看台、跨线建筑和湖心留空，包括相邻折返的另一段路。
  const boundaries = pts.map((p, i) => {
    const s = cumDist[i];
    const stand = (s > 464 && s < 730) || (s > 4555 && s < 4840);
    const main = s < 280 || s > LAP_LENGTH - 206;
    const radius = side => {
      if (main) return 71;
      if (stand && side < 0) return 56;
      if (Math.abs(s - 4180) < 24) return 44;
      return shanghaiEdge(s, LAP_LENGTH, hw[i], curvS[i], side).dist + 7;
    };
    return { x: p.x, z: p.y, n: nor[i], left: radius(-1), right: radius(1) };
  });
  function plant(x, z, height, width, shrub = false) {
    if (((x - 640) / 131) ** 2 + ((z - 845) / 82) ** 2 < 1) return;
    const bx = Math.floor(x / 10), bz = Math.floor(z / 10);
    for (let a = bx - 1; a <= bx + 1; a++) for (let b = bz - 1; b <= bz + 1; b++) {
      const near = bins.get(key(a, b));
      if (near && near.some(p => (p.x - x) ** 2 + (p.z - z) ** 2 < ((width + p.width) * 0.37) ** 2)) return;
    }
    let min = Infinity;
    for (const p of boundaries) {
      const dx = x - p.x, dz = z - p.z, d2 = dx * dx + dz * dz;
      if (d2 > 80 * 80) continue;
      const limit = dx * p.n.x + dz * p.n.y > 0 ? p.right : p.left;
      if (d2 < (limit + width / 2) ** 2) return;
      min = Math.min(min, d2);
    }
    const spot = { x, z, y: sampleGroundMeshY(x, z), height, width, shrub, detail: !shrub && min < 72 * 72,
      angle: tau * rand(), shade: 0.78 + rand() * 0.48, hue: rand() };
    spots.push(spot);
    if (!bins.has(key(bx, bz))) bins.set(key(bx, bz), []);
    bins.get(key(bx, bz)).push(spot);
  }
  // 沿赛道留出成段草坪。后直道成列种植的窄冠树与内场混生阔叶林交替出现。
  for (const side of [-1, 1]) {
    for (let s = 0; s < LAP_LENGTH; s += 29 + 32 * rand()) {
      if (rand() < 0.27) continue;
      const i = indexAtDistance(s), p = pts[i], n = nor[i];
      const offset = (32 + rand() ** 2 * 106) * side;
      const cx = p.x + n.x * offset, cz = p.y + n.y * offset;
      const tall = rand() < 0.32, count = 6 + Math.floor(rand() * 14);
      const base = 7.2 + rand() * 5;
      for (let j = 0; j < count; j++) {
        const x = cx + rand() * 57 - 28, z = cz + rand() * 51 - 25;
        const h = base * (0.7 + 0.65 * rand());
        plant(x, z, tall ? h * 1.28 : h, h * (tall ? 0.46 : 0.72 + rand() * 0.37));
        if (j % 3 === 0) plant(x + 6, z - 4, 1.7 + 2.4 * rand(), 4 + 4 * rand(), true);
      }
    }
  }
  // 外缘防护林沿场地外围分布，遮住平坦地形与天空的硬接缝。
  for (let j = 0; j < 1180; j++) {
    const a = j * tau / 1180, r = 1 + rand() * 0.06;
    const c = Math.cos(a), d = Math.sin(a);
    const k = r / Math.pow(c ** 4 + d ** 4, 0.25);
    const x = 675 + 815 * c * k, z = 612 + 724 * d * k;
    plant(x, z, 9 + rand() * 9 + 3 * Math.sin(a * 17), 9 + rand() * 5);
  }
  // 发夹弯外缘补一层矮树与灌丛，让前后景自然衔接。
  for (let j = 0; j < 160; j++) {
    const a = 0.26 + rand() * 0.86, r = 1.05 + rand() * 0.06;
    const c = Math.cos(a), d = Math.sin(a), k = r / Math.pow(c ** 4 + d ** 4, 0.25);
    plant(675 + 815 * c * k, 612 + 724 * d * k, 3 + rand() * 11, 8 + rand() * 6, j % 3 === 1);
  }
  return spots;
}

// 远景采用组团式住宅与机房轮廓，楼距、层数和明暗变化都以街区为单位。
function skyline(group) {
  const rand = randomStream(807);
  const c = canvas(512);
  c.fillStyle = "#c4c2b6";
  c.fillRect(0, 0, 512, 512);
  for (let row = 0; row < 16; row++) {
    const y = row * 32;
    c.fillStyle = "#838687";
    c.fillRect(0, y + 26, 512, 4);
    for (let j = 0; j < 12; j++) {
      const x = j * 42 + 5;
      c.fillStyle = rand() > 0.23 ? "#455567" : "#728290";
      c.fillRect(x, y + 4, 31, 18);
      c.fillStyle = "#acaea8";
      c.fillRect(x + 15, y + 4, 2, 18);
      if (j % 3 === 0) {
        c.fillStyle = "#8a8b87";
        c.fillRect(x + 31, y, 12, 32);
      }
    }
  }
  const map = new T.CanvasTexture(c.canvas);
  map.colorSpace = T.SRGBColorSpace;
  const blocks = [], roofs = [];
  const transform = new T.Object3D();
  for (const angle of [0.62, 1.24, 2.1, 2.97, 3.86, 4.58, 5.43, 5.95]) {
    const x = 675 + Math.cos(angle) * 1120, z = 610 + Math.sin(angle) * 1100;
    const h = 28 + rand() * 24;
    const yaw = Math.round(angle * 2) * 0.5;
    for (let k = -2; k <= 2; k++) {
      const offset = k * 63, stagger = rand() * 70;
      const px = x + Math.sin(angle) * offset + Math.cos(angle) * stagger;
      const pz = z - Math.cos(angle) * offset + Math.sin(angle) * stagger;
      const height = h * (0.75 + rand() * 0.4);
      transform.position.set(px, height * 0.5 - 1, pz);
      transform.rotation.y = yaw;
      transform.scale.set(31 + rand() * 12, height, 16);
      transform.updateMatrix();
      blocks.push(transform.matrix.clone());
      transform.position.y = height;
      transform.scale.set(12, 3.8, 9);
      transform.updateMatrix();
      roofs.push(transform.matrix.clone());
    }
  }
  function batch(rows, material) {
    const mesh = new T.InstancedMesh(new T.BoxGeometry(), material, rows.length);
    rows.forEach((m, i) => mesh.setMatrixAt(i, m));
    group.add(mesh);
  }
  batch(blocks, new T.MeshLambertMaterial({ map, color: 0x9ba5ad }));
  batch(roofs, new T.MeshLambertMaterial({ color: 0x777d83 }));
}

export function buildLandscape(ctx) {
  const spots = groveLayout(ctx);
  turf(ctx.ground, spots);
  plantGroves(ctx, spots);
  skyline(ctx.group);
}
