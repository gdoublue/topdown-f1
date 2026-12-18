import { currentTrack, pts, nor, cumDist, LAP_LENGTH, curvS, hw, HW, kerbs, pitLane, roadAt } from "./geometry.js";
import { pitAt, pitLocal, pitOpening } from "./pitLane.js";

export const KERB_WIDTH = 1.55;
export const BANK_EXTENSION = 2; // 路面横坡向外延伸至草肩的距离（米）
export const EDGE_LINE_WIDTH = 0.16;
export const KERB_BLOCK = 1.5;
export const DEFAULT_KERB_COLORS = [0xbb2526, 0xe5e3d9];
export const RUNOFF = 3;

// 同一条边线上，维修区开口不铺路缘石。+1 是行进方向右侧。
export function kerbAt(i, side) {
  if (side === pitLane?.side && pitOpening(pitLane, cumDist[i])) return null;
  return kerbs[side][i];
}

// 0 赛道，1 路肩，2 草地，3 铺装缓冲区。后两者均在赛道外。
export function surfaceAt({ i, d, s }, x, y) {
  // i 是最近顶点，路宽变化或进入路肩时，按投影所在的实际线段插值。
  if (d < HW) return 0;
  const { i: seg, f } = s == null ? { i, f: 0 } : roadAt(s);
  const width = hw[seg] + f * ((hw[seg + 1] ?? hw[0]) - hw[seg]);
  const beyond = d - width;
  if (beyond < 0) return 0;
  if (pitAt(pitLane, x, y)) return 0;
  if (pitLane && beyond<6) {
    const { u,v } = pitLocal(pitLane,x,y);
    if (Math.abs(u)<=pitLane.divider && v>0 && v<pitLane.wall) return RUNOFF;
  }
  const offset = (x - pts[i].x) * nor[i].x + (y - pts[i].y) * nor[i].y;
  const side = offset >= 0 ? 1 : -1;
  if (kerbAt(seg, side)) {
    if (beyond < KERB_WIDTH) return 1;
  } else if (beyond < 0.4) return 0;
  if (currentTrack.edgeProfile) {
    const edge = currentTrack.edgeProfile(s ?? cumDist[i], LAP_LENGTH, width, curvS[i], side);
    if (beyond < edge.width) return RUNOFF;
  }
  return 2;
}
