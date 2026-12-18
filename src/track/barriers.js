import { currentTrack, pts, N, nor, hw, cumDist, LAP_LENGTH, curvS, kerbFlag, pitLane, isLinear } from "./geometry.js";
import { pitOpening } from "./pitLane.js";

// 3D 围墙顶点与车辆碰撞边界共用的平面折线。开口标记适用于从 i 到 i+1 的整段。
const cache = new WeakMap();
export function barrierLine(side) {
  let lines = cache.get(pts);
  if (!lines) cache.set(pts, lines = {});
  if (lines[side]) return lines[side];
  return lines[side] = pts.map((p, i) => {
    const s = cumDist[i];
    const edge = currentTrack.edgeProfile?.(s, LAP_LENGTH, hw[i], curvS[i], side);
    const distance = (edge?.dist ?? hw[i] + 8) * side;
    const padded = currentTrack.id === "stadiumring" || (side * curvS[i] < -0.0032 && kerbFlag[i]);
    return {
      ...edge, x: p.x + nor[i].x * distance, y: p.y + nor[i].y * distance,
      material: edge ? "concrete" : padded ? "padding" : "rail",
      open: (isLinear && i === N - 1) || !!currentTrack.noBarriers
        || (side === pitLane?.side && pitOpening(pitLane, s)),
    };
  });
}
