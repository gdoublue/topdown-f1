import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// 固定种子，重开比赛、回放和切换画质都保留原来的树形和树位。
export function randomStream(seed) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
}

const tau = Math.PI * 2;
export function canvas(n) {
  const c = document.createElement("canvas");
  c.width = c.height = n;
  return c.getContext("2d");
}

// 先画小枝叶，再把向阳面、透光边缘和冠内暗部烘到四种不规则枝簇中。
function leafAtlas() {
  const rand = randomStream(2165);
  const atlas = canvas(1024);
  const sprays = Array.from({ length: 12 }, (_, i) => {
    const c = canvas(64);
    for (let j = 0; j < 115; j++) {
      const a = rand() * tau, d = 26 * Math.sqrt(rand());
      const x = Math.cos(a) * d, y = Math.sin(a) * d;
      const t = T.MathUtils.clamp((i + 4 * rand() - 2.5 - y / 21) / 11, 0, 1);
      c.fillStyle = "rgb(" + [25 + 144 * t, 44 + 134 * t, 38 + 60 * t].map(Math.round).join(",") + ")";
      c.beginPath();
      c.ellipse(32 + x, 32 + y, 1 + rand() * 2.1, 2 + rand() * 3.5, a + rand(), 0, tau);
      c.fill();
    }
    return c.canvas;
  });
  for (let k = 0; k < 4; k++) {
    const ox = (k % 2) * 512 + 256, oy = Math.floor(k / 2) * 512 + 256;
    const lobes = [];
    for (let j = 0; j < 67; j++) {
      const a = j * 2.4, r = Math.sqrt(rand());
      const y = Math.sin(a) * r;
      const x = Math.cos(a) * r * (1 + (k === 1 ? y * 0.32 : 0));
      const radius = 22 + 36 * rand();
      lobes.push({ x: x * 169, y: y * 167, radius, depth: 1 - r + rand() * 0.35 });
    }
    lobes.sort((a, b) => a.depth - b.depth);
    for (const l of lobes) {
      const light = 4.8 - l.y / 46 + l.x / 124 + (rand() - 0.5) * 3;
      for (let j = 0; j < 25; j++) {
        const a = rand() * tau, d = Math.sqrt(rand());
        const x = Math.cos(a) * d, y = Math.sin(a) * d;
        const w = 11 + rand() * 24;
        const tone = Math.round(T.MathUtils.clamp(light - 3 * y + x + 2 * rand() - 1.7, 0, 11));
        atlas.drawImage(sprays[tone], ox + l.x + x * l.radius - w / 2,
          oy + l.y + y * l.radius * 0.85 - w / 2, w, w);
      }
    }
  }
  // 透明区域保留绿色，缩小采样时叶片边缘不会混入黑边。
  const { data } = atlas.getImageData(0, 0, 1024, 1024);
  for (let p = 0; p < data.length; p += 4) {
    if (data[p + 3]) continue;
    data[p] = 64; data[p + 1] = 85; data[p + 2] = 44;
  }
  const tex = new T.DataTexture(data, 1024, 1024);
  tex.generateMipmaps = true;
  tex.flipY = true;
  tex.needsUpdate = true;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.magFilter = T.LinearFilter;
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

// 枝叶按空间方位生长，侧视与俯视均有轮廓。没有跟随摄像机旋转的整棵树贴片。
function treeGeometry(detail, distant = false, variant = 0) {
  const leaves = [], wood = [];
  function tuft(x, y, z, w, h, angle, slope, light, tile) {
    const segments = distant ? 1 : 2;
    const g = new T.PlaneGeometry(w, h, segments, segments);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      pos.setZ(i, w * (0.19 - 0.54 * ((pos.getX(i) / w) ** 2 + (pos.getY(i) / h) ** 2)));
    }
    g.rotateX(slope).rotateY(angle).translate(x, y, z);
    const uv = g.attributes.uv;
    const colors = [];
    for (let i = 0; i < uv.count; i++) {
      const shade = light * (0.76 + uv.getY(i) * 0.35);
      colors.push(shade, shade, shade);
      uv.setXY(i, (uv.getX(i) + tile % 2) / 2, (uv.getY(i) + Math.floor(tile / 2)) / 2);
    }
    g.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
    leaves.push(g);
  }
  const up = new T.Vector3(0, 1, 0);
  function branch(a, b, r0, r1) {
    const dir = b.clone().sub(a);
    const g = new T.CylinderGeometry(r1, r0, dir.length(), 5, 1, true);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(up, dir.normalize()));
    const m = a.clone().lerp(b, 0.5);
    wood.push(g.translate(m.x, m.y, m.z));
  }
  // 以高度约 10 m 的乔木为基准，冠内交叉枝簇遮住主干顶端。
  const fork = new T.Vector3(0.13, 2.9, -0.07);
  branch(new T.Vector3(0, -0.45, 0), fork, 0.21, 0.135);
  if (!distant) branch(fork, new T.Vector3(-0.3, 6.3, 0.3), 0.14, 0.04);
  for (let j = 0; j < 3; j++) tuft(0, 6.6, 0, 8.5, 8.6, j * tau / 3, -0.14, 0.95, j);
  if (detail) {
    for (let j = 0; j < 10; j++) {
      const a = j * (2.4 + variant * 0.32), x = Math.sin(a), z = Math.cos(a);
      const r = 2.5 - j * 0.13 + variant * 0.35 * Math.sin(j * 1.3), y = 4.9 + j * 0.4 + variant * 0.3;
      if (j < 4) branch(fork, new T.Vector3(x * r, y, z * r), 0.084, 0.023);
      tuft(x * r, y, z * r, 4.55, 4.55, a, -0.52, 0.94 + j * 0.046 + (x - z) * 0.11, (j + 2) % 4);
    }
  }
  tuft(0, 7.4, 0, 6.25, 6.25, 1, -1.45, 1.02, 3);
  return { leaves: mergeGeometries(leaves), wood: mergeGeometries(wood) };
}

export function plantGroves(ctx, spots, species) {
  if (!spots.length) return;
  const leaf = new T.MeshBasicMaterial({
    map: species?.map ?? leafAtlas(), alphaTest: 0.28, vertexColors: true, side: T.DoubleSide, toneMapped: false,
  });
  const bark = new T.MeshLambertMaterial({ color: 0x574d3d });
  const shapes = species?.shapes ?? [treeGeometry(false), treeGeometry(true), treeGeometry(false, true), treeGeometry(true, false, 1)];
  const tiles = new Map();
  for (const tree of spots) {
    const x = Math.floor(tree.x / 240), z = Math.floor(tree.z / 240);
    const key = x * 1000 + z;
    if (!tiles.has(key)) tiles.set(key, { x, z, rows: [[], []] });
    tiles.get(key).rows[Number(tree.detail)].push(tree);
  }
  const transform = new T.Object3D(), color = new T.Color();
  for (const tile of tiles.values()) {
    const lod = new T.LOD(), group = new T.Group();
    lod.position.set(tile.x * 240 + 120, 0, tile.z * 240 + 120);
    lod.addLevel(group, 0);
    const distant = new T.Group();
    lod.addLevel(distant, 430, 0.08);
    lod.addLevel(new T.Group(), ctx.opts.fogRange[1] + 173);
    ctx.group.add(lod);
    function populate(trees, index, target) {
      if (!trees.length) return;
      const geo = shapes[index === 1 && (tile.x + tile.z) % 2 ? 3 : index];
      const crown = new T.InstancedMesh(geo.leaves, leaf, trees.length);
      const trunks = new T.InstancedMesh(geo.wood, bark, trees.length);
      trees.forEach((p, i) => {
        transform.position.set(p.x - lod.position.x, p.y - (p.shrub ? p.height * 0.33 : 0), p.z - lod.position.z);
        transform.rotation.y = p.angle;
        transform.scale.set(p.width / 8, p.height / 10, p.width / 8);
        transform.updateMatrix();
        crown.setMatrixAt(i, transform.matrix);
        trunks.setMatrixAt(i, transform.matrix);
        color.setRGB(0.79 + 0.41 * p.hue, 1.02, 1.23 - p.hue * 0.5).multiplyScalar(p.shade);
        if (p.tint) color.multiply(p.tint);
        crown.setColorAt(i, color);
      });
      crown.castShadow = trunks.castShadow = target === group;
      target.add(crown, trunks);
    }
    tile.rows.forEach((trees, index) => populate(trees, index, group));
    populate(tile.rows.flat(), 2, distant);
  }
}

// 草皮的短纤维和割草纹用同一张重复贴图，林下遮蔽和大块色差按世界坐标写入顶点。
export function turf(ground, spots, [red, green, blue] = [79, 92, 51]) {
  const rand = randomStream(3053);
  const map = ground.children[0].material.map;
  const c = map.image.getContext("2d");
  const size = c.canvas.width;
  const image = c.getImageData(0, 0, size, size);
  const bytes = image.data;
  for (let y = 0; y < size; y++) {
    const cut = Math.tanh(7 * Math.sin(tau * y * 3 / size)) * 2.2;
    for (let x = 0; x < size; x++) {
      const p = 4 * (y * size + x);
      const grade = (bytes[p + 1] - 95) * 0.52 + cut + (rand() - 0.5) * 29;
      bytes[p] = red + grade;
      bytes[p + 1] = green + grade;
      bytes[p + 2] = blue + grade * 0.8;
    }
  }
  c.putImageData(image, 0, 0);
  map.needsUpdate = true;
  for (const patch of ground.children) {
    const g = patch.geometry, pos = g.attributes.position;
    const colors = new T.BufferAttribute(new Float32Array(pos.count * 3), 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + patch.position.x, z = pos.getZ(i) + patch.position.z;
      const variation = 0.07 * Math.sin(x / 21 + Math.cos(z / 32)) * Math.cos(z / 40);
      const value = 0.85 + variation + (rand() - 0.5) * 0.05;
      colors.setXYZ(i, value, value - variation * 0.5, value * 1.08);
    }
    patch.material.vertexColors = true;
    g.setAttribute("color", colors);
    // 随赛道弯曲的草肩也需要草色，林下遮蔽的行列索引只适用于规则地形。
    if (!(g instanceof T.PlaneGeometry)) continue;
    const { width, height, widthSegments: nx, heightSegments: nz } = g.parameters;
    const step = width / nx;
    if (step > 10) continue;
    for (const tree of spots) {
      const gx = (tree.x - patch.position.x + width / 2) / step;
      const gz = (tree.z - patch.position.z + height / 2) / (height / nz);
      const r = tree.width * 0.9 / step;
      for (let z = Math.max(0, Math.ceil(gz - r)); z <= Math.min(nz, gz + r); z++) {
        for (let x = Math.max(0, Math.ceil(gx - r)); x <= Math.min(nx, gx + r); x++) {
          const influence = Math.max(0, 1 - ((x - gx) ** 2 + (z - gz) ** 2) / (r * r));
          const i = z * (nx + 1) + x, occlusion = 1 - influence * 0.53;
          colors.setXYZ(i, Math.max(0.26, colors.getX(i) * occlusion),
            Math.max(0.30, colors.getY(i) * occlusion), Math.max(0.42, colors.getZ(i) * occlusion));
        }
      }
    }
  }
}
