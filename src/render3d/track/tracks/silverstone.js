// 银石赛车场（Silverstone Circuit）—— 专属 3D 英伦机场赛道与“银石飞翼”景观系统
// 真实还原由二战英国皇家空军机场（RAF Silverstone）改造的开阔高速赛车圣地：
//   1. 世界闻名的银石“飞翼”维修区大楼（The Silverstone Wing，折线悬挑大飞翼屋顶）+ 控制塔 + 英国大奖赛 LED 排名塔
//   2. Hamilton Straight 主看台 + Copse / Maggotts-Becketts / Stowe 经典英伦双层看台
//   3. Hangar Straight（机库直道）与 Wellington Straight 广告天桥 + 远景老 RAF 机场拱顶机库建筑群
//   4. 真实英伦机场生态：开阔草坪视野 + 低矮修剪英伦树篱（Hedgerows）+ 零星成簇英伦橡树（绝不堆砌密林，彻底替代默认圆锥树）
//   5. 宽阔银石沙砾缓冲区 + 英国红/白/蓝 TecPro 防撞墙、高清赛事广告板、刹车牌与米字旗配色旗阵
import {
  buildRealisticBroadleafPark,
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

/* 远景历史 RAF 皇家空军拱顶机库建筑群（还原银石前身为军用机场的独特开阔地貌） */
function buildAirfieldHangars(ctx) {
  const { THREE, pts, nor, hw, groundAt, indexAtDistance } = ctx;
  const group = new THREE.Group();
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x646e7a, roughness: 0.65, metalness: 0.35 });
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x9aa3ae, roughness: 0.8 });
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x2c333d, roughness: 0.7 });

  const spots = [
    { s: 4150, side: -1, off: 78 },
    { s: 4230, side: -1, off: 82 },
    { s: 2550, side: -1, off: 86 },
  ];
  for (const sp of spots) {
    const i = indexAtDistance(sp.s);
    const x = pts[i].x + nor[i].x * sp.side * (hw[i] + sp.off);
    const z = pts[i].y + nor[i].y * sp.side * (hw[i] + sp.off);
    const gY = groundAt ? groundAt(x, z) : 0;

    const hangar = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(34, 8.5, 24), wallMat);
    base.position.y = 4.25;
    base.castShadow = true;
    base.receiveShadow = true;
    hangar.add(base);

    // 经典半圆柱波纹铁皮拱顶
    const arch = new THREE.Mesh(
      new THREE.CylinderGeometry(12, 12, 34.4, 14, 1, false, 0, Math.PI),
      roofMat
    );
    arch.rotation.z = Math.PI / 2;
    arch.scale.set(1, 1, 0.42);
    arch.position.y = 8.4;
    arch.castShadow = true;
    hangar.add(arch);

    const door = new THREE.Mesh(new THREE.BoxGeometry(20, 6.2, 0.5), doorMat);
    door.position.set(0, 3.1, 12.1);
    hangar.add(door);

    hangar.position.set(x, gY, z);
    hangar.rotation.y = Math.atan2(pts[i].x - x, pts[i].y - z);
    group.add(hangar);
  }
  return group;
}

export default {
  id: "silverstone",
  options: {
    cloudCover: 0.56,     // 典型英伦多云通透天光
    sunElevation: 26,
    sunAzimuth: 44,
    customGrandstands: true,
    customPit: true,
    customTrees: true,    // 彻底关闭默认圆锥假树，还原开阔英伦机场草坪 + 低矮树篱 + 零星橡树簇
    customBoards: true,
    boardPalette: [0x1d4e89, 0xf4f5f7, 0xc81d25, 0x168065, 0xf0b429],
  },
  decorate(ctx) {
    if (!ctx || !ctx.THREE) return;
    const { group } = ctx;

    // 1. 世界著名的银石“飞翼”维修区大楼（The Silverstone Wing）+ 控制塔 + 英国大奖赛 LED 排名塔
    group.add(buildCircuitPitComplex(ctx, {
      pitSide: 1,
      sCenter: 5865,
      sScore: 5785,
      gpTitle: "BRITISH GP",
      bodyColor: 0xe3e8ef,
      roofColor: 0x1d3557,
      accentColor: 0x1d4ed8,   // 银石标志性皇家蓝饰条
      headerBg: "#1d4e89",
      wingRoof: true,          // 标志性折线飞翼大屋顶
    }));

    // 2. Hamilton Straight 主看台 + Copse / Maggotts-Becketts / Stowe 经典英伦看台
    group.add(buildCircuitGrandstands(ctx, [
      { s: 5840, side: -1, off: 24, len: 74 },
      { s: 50, side: -1, off: 24, len: 80 },
      { s: 580, side: -1, off: 26, len: 58 },    // Copse / Village 弯区
      { s: 1900, side: -1, off: 26, len: 62 },   // Brooklands / Luffield
      { s: 3650, side: -1, off: 26, len: 66 },   // Maggotts - Becketts 高速 S 弯
      { s: 4720, side: -1, off: 26, len: 62 },   // Stowe 弯
    ], {
      seatPalette: ["#1d4e89", "#f4f6f9", "#c81d25", "#2563eb"],
      roofColor: 0xeef2f7,
      accentColor: 0x1d4e89,
      wallColor: 0x9aa4b2,
    }));

    // 3. Hangar Straight 与 Wellington Straight 跨赛道广告天桥
    group.add(buildTrackOverpassBridge(ctx, 1320, {
      title: "SILVERSTONE · BRITISH GRAND PRIX",
      subtitle: "HOME OF BRITISH MOTORSPORT · DRS ZONE",
      bg: "#13294b",
      accent: "#c81d25",
      pillarColor: 0x334155,
    }));
    group.add(buildTrackOverpassBridge(ctx, 4280, {
      title: "HANGAR STRAIGHT · SILVERSTONE",
      subtitle: "FIA FORMULA 1 BRITISH GRAND PRIX",
      bg: "#b91c1c",
      accent: "#f4f6f9",
      pillarColor: 0x1e293b,
    }));

    // 4. 历史 RAF 机场拱顶机库远景建筑群
    group.add(buildAirfieldHangars(ctx));

    // 5. 银石宽阔沙砾缓冲区
    group.add(buildGravelTraps(ctx, "#bfb7a4", 6.8));

    // 6. 英国红/白/蓝三色 TecPro 防撞墙 + 安全围网
    group.add(buildTecProAndCatchFences(ctx, [0x1d4e89, 0xf4f6f9, 0xc81d25], 7.0));

    // 7. 英国大奖赛高清赛事广告板
    group.add(buildTrackSponsorBoards(ctx, [
      { text: "SILVERSTONE GP", bg: "#13294b", fg: "#ffffff", stripe: "#c81d25" },
      { text: "BRITISH GRAND PRIX", bg: "#c81d25", fg: "#ffffff", stripe: "#1d4e89" },
      { text: "PIRELLI", bg: "#f4c430", fg: "#c81d25", stripe: "#111318" },
      { text: "ROLEX", bg: "#0c5a38", fg: "#f2c94c", stripe: "#f2c94c" },
      { text: "ARAMCO", bg: "#0f766e", fg: "#ffffff", stripe: "#38bdf8" },
      { text: "DHL", bg: "#facc15", fg: "#b91c1c", stripe: "#b91c1c" },
    ]));

    // 8. 重刹区 150 / 100 / 50 刹车距离牌
    group.add(buildTrackBrakeMarkers(ctx, [
      { s50: 510, side: -1 },
      { s50: 1580, side: -1 },
      { s50: 4650, side: -1 },
      { s50: 5380, side: -1 },
    ], "#1d4e89"));

    // 9. 泛光灯塔 + 红白蓝米字旗配色旗阵
    group.add(buildFloodlightsAndFlags(ctx, [
      { s: 5810, side: -1, off: 40 },
      { s: 180, side: -1, off: 40 },
      { s: 1920, side: -1, off: 40 },
      { s: 3680, side: -1, off: 42 },
      { s: 4740, side: -1, off: 40 },
    ], [
      { s: 5830, side: -1 }, { s: 5844, side: -1 }, { s: 5858, side: -1 },
      { s: 140, side: -1 }, { s: 154, side: -1 }, { s: 168, side: -1 },
    ], [0x1d4e89, 0xf4f6f9, 0xc81d25]));

    // 10. 真实英伦机场地貌：疏朗成簇的英伦橡树（低密度，保留机场开阔视野）+ 浓密修剪树篱灌木
    group.add(buildRealisticBroadleafPark(ctx, {
      offsetMin: 42,
      offsetSpan: 150,
      count: 190,           // 刻意疏朗，还原银石著名的机场开阔视野
      rMin: 2.8,
      rSpan: 2.6,
      step: 5,
      keepProb: 0.44,
      margin: 22,
      palette: [0x2e6432, 0x3b7238, 0x4a7f3f, 0x27572c],
    }));
    group.add(buildLowShrubs(ctx, {
      offsetMin: 16,
      offsetSpan: 52,
      count: 240,
      step: 4,
      palette: [0x35692e, 0x457936, 0x2c5b28],
    }));
  },
};
