import { visitGrassSurfaces, visitSkidSurfaces } from "./track/props.js";

// 在 XZ 平面用路面三角形的三条边裁剪胎印，同时保留胎肩坐标和段内进度。
// 两块路面共边时，两边的交点落在同一条边上，胎纹和深浅也能连续过渡。
function clip(poly, x, z, dx, dz, leftovers) {
  const inside = [], outside = [];
  let a = poly[poly.length - 1];
  let da = dx * (a.z - z) - dz * (a.x - x);
  for (const b of poly) {
    const db = dx * (b.z - z) - dz * (b.x - x);
    if (da * db < 0) {
      const f = da / (da - db);
      const intersection = {
        x: a.x + (b.x - a.x) * f,
        z: a.z + (b.z - a.z) * f,
        side: a.side + (b.side - a.side) * f,
        t: a.t + (b.t - a.t) * f,
      };
      inside.push(intersection);
      outside.push(intersection);
    }
    if (db >= 0) inside.push(b);
    if (db <= 0) outside.push(b);
    a = b;
    da = db;
  }
  if (outside.length >= 3) leftovers.push(outside);
  return inside;
}

function area2(a, b, c) {
  return (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
}

// 每段只在首次入池时投影。保留车轮的真实路线，跨坡折线时在折线上补点。
export function projectSkid(s, emit) {
  const a = { x: s.a.x + s.nxA, z: s.a.y + s.nyA, side: 1, t: 0 };
  const b = { x: s.b.x + s.nxB, z: s.b.y + s.nyB, side: 1, t: 1 };
  const c = { x: s.b.x - s.nxB, z: s.b.y - s.nyB, side: -1, t: 1 };
  const d = { x: s.a.x - s.nxA, z: s.a.y - s.nyA, side: -1, t: 0 };
  const area = area2(a, b, c) + area2(a, c, d);
  if (area < 1e-8) return;
  const x0 = Math.min(a.x, b.x, c.x, d.x), x1 = Math.max(a.x, b.x, c.x, d.x);
  const z0 = Math.min(a.z, b.z, c.z, d.z), z1 = Math.max(a.z, b.z, c.z, d.z);
  // 只有还没落在上层表面的部分才能继续投影，避免标线、路肩和下层铺装重复着色。
  const remaining = [[a, b, c, d]];
  const leftovers = [];

  function projectFace(ax, ay, az, bx, by, bz, cx, cy, cz) {
    const dx = bx - ax, dz = bz - az, ex = cx - ax, ez = cz - az;
    const det = dx * ez - dz * ex;
    const sign = Math.sign(det);
    // 在实际渲染的三角面上求高。物理轮心的高度只用来排除立交的另一层。
    const slopeX = ((by - ay) * ez - (cy - ay) * dz) / det;
    const slopeZ = (dx * (cy - ay) - ex * (by - ay)) / det;
    const height = v => ay + (v.x - ax) * slopeX + (v.z - az) * slopeZ;
    for (let k = remaining.length - 1; k >= 0; k--) {
      leftovers.length = 0;
      let poly = clip(remaining[k], ax, az, sign * dx, sign * dz, leftovers);
      if (poly.length < 3) continue;
      poly = clip(poly, bx, bz, sign * (cx - bx), sign * (cz - bz), leftovers);
      if (poly.length < 3) continue;
      poly = clip(poly, cx, cz, -sign * ex, -sign * ez, leftovers);
      if (poly.length < 3) continue;
      const first = poly[0];
      if (Math.abs(height(first) - (s.ya + (s.yb - s.ya) * first.t)) > 2) continue;
      remaining.splice(k, 1, ...leftovers);
      for (let i = 2; i < poly.length; i++) {
        const left = poly[i - 1], right = poly[i];
        if (area2(first, left, right) < 1e-9) continue;
        for (const v of [first, left, right]) emit(v.x, height(v), v.z, v.side, v.t);
      }
    }
    return remaining.length === 0;
  }

  visitSkidSurfaces(x0, z0, x1, z1, projectFace);
  // 压出路边时，草地与路肩之间的台阶不能用一个斜面跨过去。
  if (remaining.length) visitGrassSurfaces(x0, z0, x1, z1, projectFace);
}
