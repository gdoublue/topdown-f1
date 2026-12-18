import * as THREE from "three";
import {
  N, pts, nor, tan, hw, bank, roadAt, roadElev, cumDist, isLinear, currentTrack, pitLane,
} from "../../track/geometry.js";
import { BANK_EXTENSION, KERB_WIDTH } from "../../track/surface.js";
import { pitHeight, pitLocal, pitOpening, pitWorld } from "../../track/pitLane.js";

// 草面比路面低 3 mm，避免与路缘底面闪烁。上海的彩色铺装另留 7 mm。
const GRASS_Y = 0.05 - 0.003;
const MAX_WIDTH = 16;

// 紧弯内侧的相邻法线会相交。草肩要在相交前收回地形，避免三角形翻面。
function availableWidth(i, side) {
  if (isLinear) return MAX_WIDTH;
  let width = MAX_WIDTH;
  for (const j of [(i + N - 1) % N, (i + 1) % N]) {
    const dx = pts[j].x - pts[i].x, dz = pts[j].y - pts[i].y;
    const closing = side * (dx * (nor[i].x - nor[j].x) + dz * (nor[i].y - nor[j].y));
    if (closing > 0) width = Math.min(width, (dx * dx + dz * dz) / closing - hw[i] - 0.1);
  }
  return Math.max(4, width);
}

function insidePit(pit, i, x, z) {
  if (!pit || !pitOpening(pit, cumDist[i])) return false;
  // 用主路边缘的实际投影裁切，弯道上外沿和中心线的里程不同。
  const { u } = pitLocal(pit, x, z);
  return u >= pit.start && u <= pit.end;
}

function pitRows(pit, row) {
  const { side, tx, ty } = pit;
  for (const r of pit.rows) {
    const p = pitWorld(pit, r.u, r.outer);
    // 两个尖端沿相邻赛道的法线和横坡接出，再逐渐转为维修区的平面。
    const t = THREE.MathUtils.smoothstep(Math.min(r.u - pit.start, pit.end - r.u), 0, 10);
    const edge = roadAt(pit.center + r.u);
    const n = nor[edge.i];
    row(p.x, p.y, side * THREE.MathUtils.lerp(n.x, -ty, t), side * THREE.MathUtils.lerp(n.y, tx, t),
      pitHeight(pit, r, r.outer) + GRASS_Y, side * edge.bank * (1 - t), MAX_WIDTH);
  }
}

// 精细草肩沿路面逐截面铺设。底层大网格为防穿模预留的净空只在护栏外消化。
export function vergeGeometry(groundY) {
  const positions = [], uv = [], indices = [];
  const stride = 7;
  function join(a, b, side) {
    for (let j = 1; j < stride; j++) {
      const i = a + j, k = b + j;
      if (side > 0) indices.push(i - 1, i, k, i - 1, k, k - 1);
      else indices.push(i - 1, k, i, i - 1, k - 1, k);
    }
  }

  for (const side of [-1, 1]) {
    let start = positions.length / 3;
    const pit = side === pitLane?.side ? pitLane : null;
    function row(x, z, nx, nz, y, slope, width) {
      const base = positions.length / 3;
      const shelf = Math.min(currentTrack.edgeProfile ? 10.5 : 8.5, width - 0.15);
      const step = (width - shelf) / 3;
      // 与车辆横坡采样相同，路面外 2 m 后停止延长横坡。路缘最外侧保留共边。
      for (const d of [0, KERB_WIDTH, BANK_EXTENSION, shelf, shelf + step, width - step, width]) {
        const px = x + nx * d, pz = z + nz * d;
        let py = y + slope * Math.min(d, BANK_EXTENSION);
        if (d > shelf) {
          const t = THREE.MathUtils.smoothstep(d, shelf, width);
          py = THREE.MathUtils.lerp(py, groundY(px, pz) - 0.015, t);
        }
        positions.push(px, py, pz);
        uv.push(px / 24, pz / 24);
      }
      if (base > start) join(base - stride, base, side);
    }

    // 闭环从远离起点的截面开始，跨起终点的维修区只拼接一次。
    const first = isLinear ? 0 : Math.floor(N / 2);
    let inserted = false;
    for (let k = 0; k < N; k++) {
      const i = (first + k) % N;
      const nx = side * nor[i].x, nz = side * nor[i].y;
      const x = pts[i].x + nx * hw[i], z = pts[i].y + nz * hw[i];
      if (insidePit(pit, i, x, z)) {
        if (!inserted) pitRows(pit, row);
        inserted = true;
        continue;
      }
      const y = roadElev(i, side * hw[i]) + GRASS_Y - (currentTrack.edgeProfile ? 0.007 : 0);
      row(x, z, nx, nz, y, side * bank[i], availableWidth(i, side));
    }
    if (!isLinear) {
      join(positions.length / 3 - stride, start, side);
      continue;
    }
    // 直线测试场分别封住起点和缓冲区尽头，不能从末段跨越全场回接。
    start = positions.length / 3;
    const i = side > 0 ? 0 : N - 1;
    const span = hw[i] + 8.5;
    for (const d of [-span, -hw[i], 0, hw[i], span]) {
      row(pts[i].x + nor[i].x * d, pts[i].y + nor[i].y * d, -side * tan[i].x, -side * tan[i].y,
        roadElev(i, d) + GRASS_Y, 0, MAX_WIDTH);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
