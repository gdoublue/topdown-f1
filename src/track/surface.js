import { currentTrack, pts, nor, cumDist, LAP_LENGTH, curvS, hw, kerbFlag, isLinear, pitLane } from "./geometry.js";
import { pitAt, pitLocal } from "./pitLane.js";

export const KERB_WIDTH = 1.55;
export const RUNOFF = 3;

// 0 赛道，1 路肩，2 草地，3 铺装缓冲区。后两者均在赛道外。
export function surfaceAt({ i, d }, x, y) {
  const beyond = d - hw[i];
  if (beyond < 0) return 0;
  if (pitAt(pitLane, x, y)) return 0;
  if (pitLane && beyond<6) {
    const { u,v } = pitLocal(pitLane,x,y);
    if (Math.abs(u)<=pitLane.divider && v>0 && v<pitLane.wall) return RUNOFF;
  }
  if (isLinear || kerbFlag[i]) {
    if (beyond < KERB_WIDTH) return 1;
  } else if (beyond < 0.4) return 0;
  if (currentTrack.edgeProfile) {
    const offset = (x - pts[i].x) * nor[i].x + (y - pts[i].y) * nor[i].y;
    const edge = currentTrack.edgeProfile(cumDist[i], LAP_LENGTH, hw[i], curvS[i], Math.sign(offset));
    if (beyond < edge.width) return RUNOFF;
  }
  return 2;
}
