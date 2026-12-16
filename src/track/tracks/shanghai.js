// 上海国际赛车场 —— 赛道几何数据（每条赛道一个文件，便于单独调整走线与坡度）
// ctrl = 赛道中线控制点（Catmull-Rom 插值），sf = 起终点线位置。
// bankProfile 用比赛方向的里程和百分比表示横坡，正值为右侧高。
// 本赛道使用 OSM 真实几何 + 公开资料重建的真实高程剖面，不走解析式起伏。
import { SHANGHAI_CTRL, SHANGHAI_ELEV } from "../shanghaiData.js";

// 同一条边界同时控制缓冲区铺装、护墙退距与物理路面。
export function shanghaiEdge(distance, length, halfWidth, curvature, side) {
  const s = distance > length - 220 ? distance - length : distance;
  const main = Math.max(0, Math.min(1, (s + 220) / 70, (330 - s) / 80));
  const t = Math.max(0, Math.min(1, (-side * curvature - 0.001) / 0.009));
  const bend = t * t * (3 - 2 * t);
  const dist = (1 - main) * (halfWidth + 6.5 + bend * 9) + main * (side === 1 ? 9.3 : 12.6);
  const width = (1 - main) * (2 + bend * 8) + main * (dist - halfWidth + 0.14);
  return { main, bend, dist, width };
}

export default {
  edgeProfile: shanghaiEdge,
  id: "shanghai",
  // [里程 m, 有符号横坡 %]。上赛场道面维修研究给出标准 2.5%，上海市国资委披露最大 12%。
  // FIA 资料描述首组弯较缓、T13 有显著倾斜。将峰值布置在 T13 是重建假设，非逐桩实测。
  bankProfile: [
    [0, -2.5], [460, -2.5], [710, -4], [798, -3], [932, 3], [1100, 2.5], // T1–4
    [1310, -2.5], [1760, -2.5], [1960, 3], [2150, 3], [2360, -3],       // T5–8
    [2460, -2.5], [2585, 2.5], [3180, 2.5], [3300, -3.5],               // T9–12
    [3500, -12], [3710, -2.5], [4890, -2.5], [5100, 2.5], [5190, 2.5], [5360, -2.5],
  ],
  // 侧别 (+1 右/-1 左)、近似起止里程、截面、限界线。分段按本地图弯心定位。
  // FIA 中国站 2025 赛事说明 §24：T2/6/10/11/16 组合路肩，T6/9/10/14/16 蓝线。
  // 2026 §28：T3 弯心后缘降低。
  kerbs: [
    [1, 492, 746, "apex"], [1, 749, 852, "combo"], [-1, 870, 983, "low"],
    [-1, 994, 1080, "apex"], [1, 1060, 1195, "flat"], [1, 1342, 1394, "flat"],
    [1, 1580, 1654, "combo", "blue"], [-1, 1645, 1795, "flat", "blue"],
    [-1, 1970, 2140, "apex"], [1, 2315, 2460, "apex"],
    [-1, 2552, 2636, "apex", "blue"], [-1, 2673, 2736, "combo", "blue"],
    [1, 2728, 2860, "flat", "blue"], [-1, 3157, 3218, "combo"],
    [1, 3240, 3314, "apex"], [1, 3345, 3540, "apex"], [-1, 3530, 3720, "flat"],
    [1, 4800, 4872, "apex", "blue"], [-1, 4868, 5010, "flat", "blue"],
    [-1, 5125, 5196, "combo", "blue"], [1, 5188, 5230, "flat", "blue"],
  ],
  name: "上海国际赛车场",
  nameEn: "Shanghai International Circuit",
  country: "中国",
  flag: "🇨🇳",
  length: 5451.24,
  turns: 16,
  hills: 0,                         // 真实高程剖面（elev）优先，不再叠加谐波起伏
  hw: 7.0,
  hwWide: 10.0,
  laps: 3,
  tag: "平衡挑战 · 螺线弯与超长大直道",
  desc: "标志性“上”字形布局，拥有 1.17km 极限尾速大直道与极富技术挑战的连续收紧螺线弯 (T1-T4)。",
  sf: { x: SHANGHAI_CTRL[0][0], y: SHANGHAI_CTRL[0][1] },
  ctrl: SHANGHAI_CTRL,              // OSM 真实赛道几何（372 个控制点，几何实测 5460m）
  elev: SHANGHAI_ELEV,              // 真实高程剖面：T2 弯顶最高 +11.24m，最低点 +4.50m
  sub: 4
};
