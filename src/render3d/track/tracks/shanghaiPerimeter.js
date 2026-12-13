import { fenceMap, inPitLane } from "../barriers.js";
import { shanghaiEdge } from "../../../track/tracks/shanghai.js";
import * as T from "three";
import { registerPavement, sampleGroundMeshY } from "../props.js";

function concreteMap(hash01) {
  const cv = document.createElement("canvas");
  cv.width = 512;
  cv.height = 256;
  const c = cv.getContext("2d");
  const g = c.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, "#c1c1b9");
  g.addColorStop(0.048, "#a8aaaa");
  g.addColorStop(0.39, "#b1b1ab");
  g.addColorStop(0.60, "#76766f");
  g.addColorStop(1, "#47494a");
  c.fillStyle = g;
  c.fillRect(0, 0, 512, 256);
  for (let j = 0; j < 1800; j++) {
    c.fillStyle = j % 2 ? "#392c2510" : "#dedbd922";
    c.fillRect(hash01(j, 18) * 512, hash01(j, 54) * 150, 1 + hash01(j, 71) * 3,
      j % 11 ? 2 : hash01(j, 62) * 34);
  }
  for (let x = 0; x < 512; x += 256) {
    c.fillStyle = "#555653";
    c.fillRect(x, 0, 1.7, 256);
    c.fillStyle = "#dad7ce";
    c.fillRect(x + 2, 0, 1, 256);
    c.fillStyle = "#747373";
    for (const dx of [34, 222]) for (const y of [33, 105]) c.fillRect(x + dx, y, 3, 3);
  }
  const map = new T.CanvasTexture(cv);
  map.colorSpace = T.SRGBColorSpace;
  map.wrapS = T.RepeatWrapping;
  map.anisotropy = 8;
  return map;
}

function apronMap(hash01) {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const ctx = c.getContext("2d");
  const image = ctx.createImageData(c.width, c.height);
  for (let i = 0; i < image.data.length; i += 4) {
    const tone = 244 + hash01(i, 59) * 21;
    image.data[i] = image.data[i + 1] = image.data[i + 2] = tone;
    image.data[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  const tex = new T.CanvasTexture(c);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function buildPerimeter(ctx, sponsor) {
  const { group, pts, nor, N, roadElev, cumDist, LAP_LENGTH, hw, curvS, groundAt } = ctx;
  const concrete = new T.MeshStandardMaterial({ map: concreteMap(ctx.hash01), side: T.DoubleSide });
  const steel = new T.MeshStandardMaterial({ color: 0x777f80, roughness: 0.63, metalness: 0.34 });
  const posts = [];
  const post = new T.Object3D();
  const wire = new T.MeshBasicMaterial({
    map: fenceMap(), transparent: true, depthWrite: false, side: T.DoubleSide,
  });
  wire.forceSinglePass = true;
  const adverts = [
    ["SHANGHAI", "#b70d1e", "#ffffff"], ["上海国际赛车场", "#14293e", "#ffffff"],
    ["CHINA GP", "#f4c723", "#9d1621"], ["SHANGHAI", "#075a47", "#ffffff"],
  ].map(([text, bg, fg]) => {
    const map = sponsor(T, { text, bg, fg });
    map.wrapS = T.RepeatWrapping;
    map.anisotropy = 8;
    return new T.MeshStandardMaterial({ map, side: T.DoubleSide });
  });
  const apronMat = new T.MeshStandardMaterial({ map: apronMap(ctx.hash01), vertexColors: true, roughness: 0.92 });
  const showAd = (s, side) => {
    // 大直道与看台前连续布置，其他区段保留混凝土原色并交错两侧的广告位。
    if (s < 325 || s > 5260 || (side < 0 && ((s > 480 && s < 710) || (s > 4580 && s < 4810)))) return true;
    return (s + (side > 0 ? 48 : 0)) % 135 < 66;
  };
  const apronColors = [0x48494a, 0x246959, 0xe7e6da, 0x206c5f, 0x686a67].map(v => new T.Color(v));
  // 色块边界各保留一对顶点，避免插值把白色标线化成渐变。
  const bands = [0, 0.16, 0.28, 0.31, 0.59, 1];
  const stride = 2 * (bands.length - 1);
  for (const side of [-1, 1]) {
    // 由里程拟合围墙退距。起点左右分别衔接看台和维修墙，紧弯内侧收窄以避免折返。
    const edge = pts.map((p, i) => {
      const { main, bend, dist, width } = shanghaiEdge(cumDist[i], LAP_LENGTH, hw[i], curvS[i], side);
      const x = p.x + nor[i].x * side * dist, z = p.y + nor[i].y * side * dist;
      const y = T.MathUtils.lerp(groundAt(x, z), roadElev(i, 0), main);
      return { x, y, z, main, bend, dist, width };
    });
    const layers = new Map();
    function vertex(mat, x, y, z, u, v) {
      if (!layers.has(mat)) layers.set(mat, { pos: [], uv: [] });
      const { pos, uv } = layers.get(mat);
      pos.push(x, y, z);
      uv.push(u, v);
    }
    const apron = { pos: [], colors: [], uv: [], indices: [] };
    let length = 0, nextPost = 0;
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N, a = edge[i], b = edge[j];
      const end = length + Math.hypot(b.x - a.x, b.z - a.z);
      const opening = inPitLane(ctx,side,cumDist[i]);
      const panel = (mat, lo, hi, period, inset = 0) => {
        for (const k of [0, 1, 2, 2, 1, 3]) {
          const row = k < 2 ? i : j, e = edge[row];
          vertex(mat, e.x - nor[row].x * side * inset, e.y + (k % 2 ? hi : lo),
            e.z - nor[row].y * side * inset, -side * (row === i ? length : end) / period, k % 2);
        }
      };
      if (!opening) panel(concrete, -0.88, 1.22, 7.2);
      const ad = a.main > 0.5 ? (side === 1 ? 1 : 0) : Math.floor(cumDist[i] / 135) % 4;
      if (!opening && showAd(cumDist[i], side)) panel(adverts[ad], 0.12, 1.13, 8.8, 0.045);
      const fenced = !opening && !(side === 1 && a.main > 0.95);
      if (fenced) panel(wire, 1.22, 4.45, 4.2);
      // 立柱按护墙的实际长度等距排布，避免弯道内侧过密。
      for (; nextPost < end; nextPost += 4.2) {
        if (!fenced) continue;
        const t = (nextPost - length) / (end - length);
        post.position.set(T.MathUtils.lerp(a.x, b.x, t), T.MathUtils.lerp(a.y, b.y, t) + 2.83,
          T.MathUtils.lerp(a.z, b.z, t));
        post.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
        post.updateMatrix();
        posts.push(post.matrix.clone());
      }
      length = end;

      // 路缘外侧铺装由横坡平滑接向地面，连续封住沥青边缘。
      const start = apron.pos.length / 3;
      const width = a.width;
      for (let k = 0; k < stride; k++) {
        const frac = bands[Math.ceil(k / 2)];
        const offset = side * (hw[i] + frac * width);
        const x = pts[i].x + nor[i].x * offset, z = pts[i].y + nor[i].y * offset;
        const y = T.MathUtils.lerp(roadElev(i, offset) + 0.045, sampleGroundMeshY(x, z) + 0.042,
          T.MathUtils.smoothstep(frac, 0.16, 1) * (1 - a.main));
        apron.pos.push(x, y, z);
        apron.uv.push(x / 6, z / 6);
        const col = apronColors[0].clone().lerp(apronColors[k >> 1], a.bend);
        apron.colors.push(col.r, col.g, col.b);
        if (opening || k % 2 === 0) continue;
        const x0 = start + k, x1 = (x0 + stride) % (stride * N);
        const strip = [x0 - 1, x0, x1, x0 - 1, x1, x1 - 1];
        apron.indices.push(...(side > 0 ? strip : strip.reverse()));
      }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(apron.pos, 3));
    geo.setAttribute("color", new T.Float32BufferAttribute(apron.colors, 3));
    geo.setAttribute("uv", new T.Float32BufferAttribute(apron.uv, 2));
    geo.setIndex(apron.indices);
    geo.computeVertexNormals();
    registerPavement(geo);
    const pavement = new T.Mesh(geo, apronMat);
    pavement.receiveShadow = true;
    group.add(pavement);
    for (const [mat, { pos, uv }] of layers) {
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
      g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
      g.computeVertexNormals();
      const mesh = new T.Mesh(g, mat);
      mesh.receiveShadow = mat !== wire;
      mesh.castShadow = mat === concrete;
      group.add(mesh);
    }
  }
  const uprights = new T.InstancedMesh(new T.BoxGeometry(0.072, 3.36, 0.098), steel, posts.length);
  posts.forEach((matrix, i) => uprights.setMatrixAt(i, matrix));
  group.add(uprights);
}
