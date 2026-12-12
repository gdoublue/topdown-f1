// 蒙扎国家赛车场（Autodromo Nazionale Monza）—— 专属 3D 皇家公园与“速度圣殿”景观系统
// 真实还原意大利伦巴第蒙扎皇家公园（Parco di Monza）历史赛场氛围：
//   1. 蒙扎皇家公园百年橡树 / 法国梧桐多团阔叶林荫大道 + 标志性意大利地中海细高柏树群（彻底替换默认圆锥树）
//   2. 经典蒙扎维修区大楼 + 标志性伸出赛道上方的悬挑领奖台（Overhanging Podium）+ 赛事控制塔 + 意大利大奖赛 LED 排名塔
//   3. 意式暖赭/法拉利红浪 Tifosi 主看台（Tribuna Centrale）与 Prima Variante / Ascari / Parabolica 看台
//   4. 主直道与 Serraglio 历史铁桥风格广告跨桥
//   5. 宽阔沙砾缓冲区 + 意大利绿/白/红三色 TecPro 防撞墙、高清赛事广告板、刹车牌、泛光灯塔与三色旗阵
import {
  buildRealisticBroadleafPark,
  buildMediterraneanCypresses,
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
  id: "monza",
  options: {
    cloudCover: 0.24,     // 意大利伦巴第明媚晴朗午后阳光
    sunElevation: 36,
    sunAzimuth: 58,
    customGrandstands: true,
    customPit: true,
    customTrees: true,    // 彻底关闭默认圆锥假树，使用皇家公园百年阔叶古树 + 地中海柏树
    customBoards: true,
    boardPalette: [0xcd212a, 0xf4f5f0, 0x008c45, 0xf0b429, 0x1d4e89],
  },
  decorate(ctx) {
    if (!ctx || !ctx.THREE) return;
    const { group } = ctx;

    // 1. 蒙扎维修区大楼 + 标志性悬挑领奖台（Overhanging Podium）+ 意大利大奖赛 LED 排名塔
    group.add(buildCircuitPitComplex(ctx, {
      pitSide: 1,
      sCenter: 35,
      sScore: 5750,
      gpTitle: "ITALIAN GP",
      bodyColor: 0xe7e1d5,     // 意式暖米白建筑立面
      roofColor: 0x2b2d34,
      accentColor: 0xcd212a,   // 法拉利/意大利深红
      headerBg: "#008c45",     // 意大利绿标头
      podiumOverhang: true,    // 蒙扎独有的伸向赛道上方的经典领奖台
    }));

    // 2. Tribuna Centrale 主看台 + Prima Variante / Ascari / Parabolica 看台（Tifosi 红浪配色）
    group.add(buildCircuitGrandstands(ctx, [
      { s: 5755, side: -1, off: 24, len: 76 },
      { s: 65, side: -1, off: 24, len: 82 },
      { s: 175, side: -1, off: 24, len: 68 },
      { s: 395, side: -1, off: 26, len: 54 },    // Prima Variante (T1-T2 刹车区外侧)
      { s: 3460, side: -1, off: 26, len: 60 },   // Variante Ascari
      { s: 4680, side: -1, off: 26, len: 64 },   // Curva Alboreto (Parabolica)
    ], {
      seatPalette: ["#d41c24", "#e11d25", "#f4f5f0", "#008c45"],
      roofColor: 0xebe6dc,
      accentColor: 0xcd212a,
      wallColor: 0xb5aa99,
    }));

    // 3. “速度圣殿”跨赛道广告天桥
    group.add(buildTrackOverpassBridge(ctx, 240, {
      title: "AUTODROMO NAZIONALE MONZA",
      subtitle: "TEMPLE OF SPEED · GRAN PREMIO D'ITALIA",
      bg: "#006c35",
      accent: "#cd212a",
      pillarColor: 0x3b3f4a,
    }));
    group.add(buildTrackOverpassBridge(ctx, 3050, {
      title: "PARCO DI MONZA · DRS ZONE",
      subtitle: "PIRELLI GRAN PREMIO D'ITALIA",
      bg: "#b91c1c",
      accent: "#f4f5f0",
      pillarColor: 0x3b3f4a,
    }));

    // 4. 经典沙砾缓冲区（暖金色伦巴第河床沙砾）
    group.add(buildGravelTraps(ctx, "#d1c2a3", 6.5));

    // 5. 意大利绿/白/红三色 TecPro 防撞墙 + 安全围网
    group.add(buildTecProAndCatchFences(ctx, [0x008c45, 0xf4f5f0, 0xcd212a], 6.8));

    // 6. 意大利大奖赛高清广告板
    group.add(buildTrackSponsorBoards(ctx, [
      { text: "MONZA · TEMPLE OF SPEED", bg: "#b91c1c", fg: "#ffffff", stripe: "#008c45" },
      { text: "GRAN PREMIO D'ITALIA", bg: "#008c45", fg: "#ffffff", stripe: "#cd212a" },
      { text: "PIRELLI", bg: "#f4c430", fg: "#c81d25", stripe: "#111318" },
      { text: "SCUDERIA TIFOSI", bg: "#dc2626", fg: "#facc15", stripe: "#facc15" },
      { text: "ROLEX", bg: "#0c5a38", fg: "#f2c94c", stripe: "#f2c94c" },
      { text: "DHL", bg: "#facc15", fg: "#b91c1c", stripe: "#b91c1c" },
    ]));

    // 7. 重刹区 150 / 100 / 50 刹车距离牌（T1、Roggia、Lesmo、Ascari、Parabolica）
    group.add(buildTrackBrakeMarkers(ctx, [
      { s50: 390, side: -1 },
      { s50: 1940, side: -1 },
      { s50: 3390, side: -1 },
      { s50: 4580, side: -1 },
    ], "#008c45"));

    // 8. 泛光灯塔 + 意大利绿白红三色旗阵
    group.add(buildFloodlightsAndFlags(ctx, [
      { s: 5720, side: -1, off: 40 },
      { s: 220, side: -1, off: 40 },
      { s: 470, side: -1, off: 42 },
      { s: 3480, side: -1, off: 40 },
      { s: 4700, side: -1, off: 42 },
    ], [
      { s: 5740, side: -1 }, { s: 5755, side: -1 }, { s: 5770, side: -1 },
      { s: 250, side: -1 }, { s: 265, side: -1 }, { s: 280, side: -1 },
    ], [0x008c45, 0xf4f5f0, 0xcd212a]));

    // 9. 蒙扎皇家公园（Parco di Monza）百年橡树/梧桐阔叶林 + 地中海细高柏树 + 林下灌木
    group.add(buildRealisticBroadleafPark(ctx, {
      offsetMin: 20,
      offsetSpan: 130,
      count: 520,
      rMin: 3.2,
      rSpan: 3.4,
      step: 2,
      keepProb: 0.68,
      margin: 15,
      palette: [0x2b622e, 0x397436, 0x4b843b, 0x245229, 0x5f8c3d],
    }));
    group.add(buildMediterraneanCypresses(ctx, {
      offsetMin: 16,
      offsetSpan: 60,
      count: 150,
      step: 5,
    }));
    group.add(buildLowShrubs(ctx, {
      offsetMin: 12,
      offsetSpan: 40,
      count: 200,
      step: 5,
      palette: [0x3d6e30, 0x4f7f38, 0x2e5c28],
    }));
  },
};
