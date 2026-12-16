import * as THREE from "three";
import { N, pts, nor, hw, roadElev, currentTrack } from "../../track/geometry.js";
import { kerbAt, KERB_BLOCK, KERB_WIDTH, DEFAULT_KERB_COLORS } from "../../track/surface.js";

// 横截面从白线向外量。单位米，近似低平出口、降低后缘、普通弯心和双级组合路缘。
// 第一列与沥青共边，最后一段斜面收回地坪，不能在横坡上直接放水平预制块。
const across = [0, 0.10, 0.45, 0.61, 0.84, 0.965, 1];
const sections = {
  flat:  [0, 0.003, 0.009, 0.012, 0.012, 0.010, 0],
  low:   [0, 0.003, 0.016, 0.023, 0.026, 0.022, 0],
  apex:  [0, 0.004, 0.021, 0.032, 0.046, 0.050, 0],
  combo: [0, 0.003, 0.025, 0.024, 0.071, 0.074, 0],
};

function edgePoint(i, side, u) {
  const offset = (hw[i] + KERB_WIDTH * u) * side;
  return new THREE.Vector3(pts[i].x + nor[i].x * offset, roadElev(i, offset) + 0.05,
    pts[i].y + nor[i].y * offset);
}

export function kerbGeometry() {
  const positions = [], uv = [], colors = [], indices = [];
  const stride = across.length;
  const count = (currentTrack.kerbColors ?? DEFAULT_KERB_COLORS).length;
  for (const side of [-1, 1]) {
    for (let i = 0; i < N;) {
      const profile = kerbAt(i, side);
      if (!profile) { i++; continue; }
      const { kind, line } = profile;
      const heights = sections[kind];
      // 里程沿路缘自身积分。发卡弯内外半径差很大，不能直接使用中心线 UV。
      const rows = [];
      let length = 0;
      const first = i;
      while (i < N && kerbAt(i, side) === profile) i++;
      for (let row = first; row <= i; row++) {
        const at = row % N;
        const inner = edgePoint(at, side, 0), outer = edgePoint(at, side, 1);
        if (rows.length) {
          const last = rows[rows.length - 1];
          length += (last.inner.distanceTo(inner) + last.outer.distanceTo(outer)) * 0.5;
        }
        rows.push({ inner, outer, length });
      }
      if (length < 0.001) continue;

      // 保留原路面每个截面，块间再插入浅肋与坡脚，确保胎印投影和车轮采到同一曲面。
      const step = length / Math.max(1, Math.round(length / KERB_BLOCK));
      const start = positions.length / 3;
      const inner = new THREE.Vector3(), outer = new THREE.Vector3(), p = new THREE.Vector3();
      function emit(a, b, distance) {
        const t = (distance - a.length) / (b.length - a.length);
        inner.lerpVectors(a.inner, b.inner, t);
        outer.lerpVectors(a.outer, b.outer, t);
        const taper = THREE.MathUtils.smoothstep(Math.min(distance, length - distance), 0, 3);
        const phase = distance / step;
        const rib = kind === "flat" ? 1 : 0.83 + 0.17 * Math.cos((phase - 0.35) * Math.PI * 2);
        const base = positions.length / 3;
        for (let j = 0; j < stride; j++) {
          const u = across[j];
          p.lerpVectors(inner, outer, u);
          positions.push(p.x, p.y + heights[j] * taper * rib, p.z);
          // 左右半张分别是原色和带蓝色限界线的版本，预留半个纹素。
          uv.push((line === "blue" ? 0.5 : 0) + 0.001 + u * 0.498, phase / count);
          const wear = 1 - (kind === "flat" ? 0.18 : 0.36) * taper * Math.exp(-28 * (u - 0.39) ** 2);
          colors.push(wear, wear, wear);
          if (base === start || j === 0) continue;
          const d = base + j, c = d - 1, b0 = d - stride, a0 = b0 - 1;
          if (side > 0) indices.push(a0, b0, c, c, b0, d);
          else indices.push(a0, c, b0, c, d, b0);
        }
      }

      const pitch = kind === "flat" ? Infinity : step / 2;
      let next = pitch;
      for (let j = 1; j < rows.length; j++) {
        const a = rows[j - 1], b = rows[j];
        if (j === 1) emit(a, b, 0);
        while (next < b.length) {
          if (next > a.length + 0.04 && next < b.length - 0.04) emit(a, b, next);
          next += pitch;
        }
        emit(a, b, b.length);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
