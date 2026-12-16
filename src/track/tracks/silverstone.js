// 银石赛车场 —— 赛道几何数据（每条赛道一个文件，便于单独调整走线与坡度）
// ctrl = 赛道中线控制点（Catmull-Rom 插值），sf = 起终点线位置。
// bankProfile 用比赛方向的里程和百分比表示横坡，正值为右侧高。
// 本赛道使用 OSM 真实几何：单圈 5.891km、18 个弯（Arena 段 + Maggotts/Becketts 高速 S 弯）。
import { SILVERSTONE_CTRL } from "../silverstoneData.js";

export default {
  id: "silverstone",
  // 重建横坡 [里程 m, %]。高速连续弯使用缓变排水坡。
  bankProfile: [
    [0, -2], [130, -2], [320, 2], [575, -2], [725, 2], [1700, 2], [1850, -2],
    [2830, -2], [3320, 1.5], [3440, -1.5], [3570, 1.5], [3720, -1.5], [3890, 1.5],
    [4660, -2], [4850, -2], [5190, 2], [5310, -2],
  ],
  kerbColors: [0x292a2c, 0xe8e7df],
  kerbs: [
    [1, 98, 146, "flat"], [-1, 140, 244, "flat"], [-1, 280, 370, "low"],
    [1, 555, 635, "apex"], [-1, 705, 845, "apex"], [1, 852, 969, "flat"],
    [-1, 1640, 1730, "flat"], [1, 1830, 1970, "apex"], [-1, 1960, 2070, "flat"],
    [1, 2210, 2310, "low"], [1, 2750, 2840, "low"], [-1, 2838, 3025, "flat", "blue"],
    [-1, 3280, 3340, "low"], [1, 3395, 3461, "low"], [-1, 3540, 3630, "low"],
    [1, 3670, 3755, "apex"], [-1, 3835, 3930, "low"], [1, 3910, 4060, "flat"],
    [1, 4680, 4800, "apex"], [-1, 4790, 4940, "flat", "blue"],
    [-1, 5190, 5247, "apex"], [1, 5260, 5345, "apex"], [1, 5400, 5505, "low"],
    [-1, 5480, 5620, "flat"],
  ],
  name: "银石赛车场",
  nameEn: "Silverstone Circuit",
  country: "英国",
  flag: "🇬🇧",
  length: 5891.0,
  turns: 18,
  hills: 4.2,
  hw: 7.0,
  hwWide: 9.8,
  laps: 3,
  tag: "高速气动 · 传奇 Maggotts-Becketts",
  desc: "现代 F1 运动的摇篮！拥有全球最负盛名的高速连续变向 S 弯组合与全油门 8 挡盲切的 Copse 弯，考验极致下压力。",
  sf: { x: SILVERSTONE_CTRL[0][0], y: SILVERSTONE_CTRL[0][1] },
  ctrl: SILVERSTONE_CTRL,           // OSM 真实赛道几何（451 个控制点，几何实测 5863m）
  sub: 4
};
