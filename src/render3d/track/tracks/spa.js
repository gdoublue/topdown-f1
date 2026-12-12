// 斯帕-弗朗科尔尚（Circuit de Spa-Francorchamps）—— 专属 3D 阿登森林与比利时大奖赛景观系统
// 真实还原 7004m / 102m 落差阿登高地赛道氛围：
//   1. 真实三层叠塔欧洲云杉 / 冷杉阿登密林（近林 + 远山深色林带，彻底替换默认圆锥树）+ 林缘苔藓灌木
//   2. 标志性红顶 F1 维修区大楼（内侧 -nor）+ 赛事控制塔 + 比利时大奖赛 LED 电子排名塔
//   3. La Source (T1)、Eau Rouge / Raidillon 红水弯坡顶大看台（居高临下俯瞰 S 弯）与发车主看台
//   4. Kemmel 大直道与 Blanchimont 跨赛道广告天桥
//   5. 弯道沙砾缓冲区 + 比利时红/黄/黑 TecPro 防撞墙与安全围网 + 高清赛事广告板 + 刹车牌 + 泛光灯塔与比利时三色旗阵
import {
  buildRealisticSpruceForest,
  buildLowShrubs,
  buildGravelTraps,
  buildTecProAndCatchFences,
  buildTrackSponsorBoards,
  buildTrackBrakeMarkers,
  buildTrackOverpassBridge,
  buildCircuitPitComplex,
  buildCircuitGrandstands,
  buildFloodlightsAndFlags,
} from "../sceneryKit.js";

export default {
  id: "spa",
  options: {
    cloudCover: 0.48,     // 比利时阿登高地微阴多云天光
    sunElevation: 28,
    sunAzimuth: 38,
    customGrandstands: true,
    customPit: true,
    customTrees: true,    // 彻底关闭默认圆锥假树，使用三层叠塔真实阿登云杉密林
    customBoards: true,
    boardPalette: [0xd0342c, 0xf2f3f5, 0xf0b429, 0x1d9d74, 0x2f6db3],
  },
  decorate(ctx) {
    if (!ctx || !ctx.THREE) return;
    const { group } = ctx;

    // 1. 斯帕经典红屋顶 F1 维修区大楼（斯帕 +nor 朝外侧，因此维修区位于内侧 pitSide = -1）
    group.add(buildCircuitPitComplex(ctx, {
      pitSide: -1,
      sCenter: 45,
      sScore: 6960,
      gpTitle: "BELGIAN GP",
      bodyColor: 0xdce1e8,
      roofColor: 0x991b1b,     // 斯帕极具辨识度的经典红顶维修区
      accentColor: 0xeab308,   // 比利时金黄饰条
      headerBg: "#b91c1c",
    }));

    // 2. 标志性看台：发车主看台、La Source 发夹弯外侧看台、Eau Rouge / Raidillon 坡顶传奇大看台
    group.add(buildCircuitGrandstands(ctx, [
      { s: 30, side: 1, off: 25, len: 84 },      // 发车主看台
      { s: 140, side: 1, off: 25, len: 68 },     // 发车主看台延伸段
      { s: 440, side: -1, off: 28, len: 56 },    // La Source T1 外侧看台（curvS>0 时 -nor 才是弯道外侧）
      { s: 1080, side: 1, off: 26, len: 64 },    // Eau Rouge / Raidillon 传奇爬坡看台
      { s: 1180, side: 1, off: 26, len: 58 },    // Raidillon 坡顶看台
      { s: 6760, side: 1, off: 26, len: 56 },    // Bus Stop 组合弯看台
    ], {
      seatPalette: ["#b91c1c", "#eab308", "#1e293b", "#e5e7eb"],
      roofColor: 0xe6eaf0,
      accentColor: 0xb91c1c,
      wallColor: 0x8f98a6,
    }));

    // 3. Kemmel 大直道与 Blanchimont 跨赛道广告天桥
    group.add(buildTrackOverpassBridge(ctx, 1680, {
      title: "SPA-FRANCORCHAMPS · BELGIAN GP",
      subtitle: "KEMMEL STRAIGHT · DRS ZONE",
      bg: "#16181f",
      accent: "#eab308",
      pillarColor: 0xb91c1c,
    }));
    group.add(buildTrackOverpassBridge(ctx, 5760, {
      title: "ARDENNES · BLANCHIMONT",
      subtitle: "FIA FORMULA 1 WORLD CHAMPIONSHIP",
      bg: "#991b1b",
      accent: "#facc15",
      pillarColor: 0x262b34,
    }));

    // 4. 弯道外侧 FIA 沙砾缓冲区
    group.add(buildGravelTraps(ctx, "#c6b99f", 6.4));

    // 5. 比利时红/黄/黑三色 TecPro 防撞墙 + 安全围网立柱
    group.add(buildTecProAndCatchFences(ctx, [0xc81d25, 0xfacc15, 0x1e222a], 6.8));

    // 6. 高清赛事广告板
    group.add(buildTrackSponsorBoards(ctx, [
      { text: "SPA-FRANCORCHAMPS", bg: "#181a20", fg: "#facc15", stripe: "#c81d25" },
      { text: "BELGIAN GRAND PRIX", bg: "#b91c1c", fg: "#ffffff", stripe: "#facc15" },
      { text: "PIRELLI", bg: "#f4c430", fg: "#c81d25", stripe: "#111318" },
      { text: "ROLEX", bg: "#0c5a38", fg: "#f2c94c", stripe: "#f2c94c" },
      { text: "ARAMCO", bg: "#0f766e", fg: "#ffffff", stripe: "#38bdf8" },
      { text: "DHL", bg: "#facc15", fg: "#b91c1c", stripe: "#b91c1c" },
    ]));

    // 7. 重刹区 150 / 100 / 50 刹车距离牌（La Source、Les Combes、Rivage、Bus Stop）
    group.add(buildTrackBrakeMarkers(ctx, [
      { s50: 360, side: 1 },
      { s50: 2630, side: -1 },
      { s50: 3240, side: 1 },
      { s50: 6680, side: 1 },
    ], "#eab308"));

    // 8. 泛光灯塔 + 比利时黑黄红三色旗阵
    group.add(buildFloodlightsAndFlags(ctx, [
      { s: 6950, side: 1, off: 42 },
      { s: 200, side: 1, off: 42 },
      { s: 455, side: -1, off: 42 },
      { s: 1120, side: 1, off: 42 },
      { s: 2740, side: -1, off: 34 },
      { s: 6780, side: 1, off: 40 },
    ], [
      { s: 6970, side: 1 }, { s: 6982, side: 1 }, { s: 6994, side: 1 },
      { s: 1040, side: 1 }, { s: 1054, side: 1 }, { s: 1068, side: 1 },
    ], [0x14161a, 0xfacc15, 0xc81d25]));

    // 9. 真实三层叠塔阿登森林（近路松林 + 远山深色云杉林，完全跟随 102m DEM 山地地形）
    group.add(buildRealisticSpruceForest(ctx, {
      offsetMin: 26,
      offsetSpan: 150,
      count: 680,
      hMin: 9,
      hSpan: 10,
      step: 2,
      keepProb: 0.72,
      margin: 16,
      palette: [0x1e4726, 0x28582f, 0x183a20, 0x326436, 0x224f2a],
      seedShift: 0,
    }));
    group.add(buildRealisticSpruceForest(ctx, {
      offsetMin: 185,
      offsetSpan: 310,
      count: 460,
      hMin: 12,
      hSpan: 13,
      step: 3,
      keepProb: 0.68,
      margin: 22,
      palette: [0x183920, 0x204728, 0x14301b, 0x28522d],
      seedShift: 700,
    }));
    group.add(buildLowShrubs(ctx, {
      offsetMin: 13,
      offsetSpan: 45,
      count: 260,
      step: 5,
      palette: [0x2d5a2b, 0x3d6d34, 0x4b6a30],
    }));
  },
};
