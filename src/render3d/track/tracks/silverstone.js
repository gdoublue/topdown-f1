import { sampleGroundMeshY } from "../props.js";
import { buildingParts, curtainGlass, panelMap, standingSeam } from "../buildingParts.js";
// 银石赛车场（Silverstone Circuit）—— 专属 3D 英伦机场赛道与“银石飞翼”景观系统
// 真实还原由二战英国皇家空军机场（RAF Silverstone）改造的开阔高速赛车圣地：
//   1. 世界闻名的银石“飞翼”维修区大楼（The Silverstone Wing，折线悬挑大飞翼屋顶）+ 控制塔 + 英国大奖赛 LED 排名塔
//   2. Hamilton Straight 主看台 + Copse / Maggotts-Becketts / Stowe 经典英伦双层看台
//   3. Hangar Straight（机库直道）与 Wellington Straight 广告天桥 + 远景老 RAF 机场拱顶机库建筑群
//   4. 真实英伦机场生态：开阔草坪视野 + 低矮修剪英伦树篱（Hedgerows）+ 零星成簇英伦橡树（绝不堆砌密林，彻底替代默认圆锥树）
//   5. 宽阔银石沙砾缓冲区 + 英国红/白/蓝 TecPro 防撞墙、高清赛事广告板、刹车牌与米字旗配色旗阵
import { plantCircuit } from "../forest.js";
import { buildBarriers } from "../barriers.js";
import {
  buildGravelTraps,
  buildTrackSponsorBoards,
  buildTrackBrakeMarkers,
  buildTrackOverpassBridge,
  buildCircuitPitComplex,
  buildCircuitGrandstands,
  buildFloodlightsAndFlags,
} from "../sceneryKit.js";

/* 远景历史 RAF 皇家空军拱顶机库建筑群（还原银石前身为军用机场的独特开阔地貌） */
function buildAirfieldHangars(ctx) {
  const { THREE, pts, nor, hw, indexAtDistance } = ctx;
  const group = new THREE.Group();
  const roofMat = standingSeam(0x71808a);
  roofMat.map.repeat.set(6,4);
  const glass = curtainGlass();
  const code = new THREE.MeshBasicMaterial({map:panelMap(512,192,c=>{
    c.fillStyle = "#202b30";
    c.fillRect(0,0,512,192);
    c.fillStyle = "#f6efcb";
    c.font = "bold 126px Arial";
    c.fillText("HGR",105,142);
  })});
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x9aa3ae, roughness: 0.8 });
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x2c333d, roughness: 0.7 });

  const spots = [
    { s: 4150, side: -1, off: 53 },
    { s: 4230, side: -1, off: 56 },
    { s: 2550, side: -1, off: 86 },
  ];
  for (const sp of spots) {
    const i = indexAtDistance(sp.s);
    const x = pts[i].x + nor[i].x * sp.side * (hw[i] + sp.off);
    const z = pts[i].y + nor[i].y * sp.side * (hw[i] + sp.off);
    let gY = sampleGroundMeshY(x,z);
    for (const lateral of [-15,0,15]) for (const depth of [0,12,18,26]) {
      gY = Math.max(gY,sampleGroundMeshY(
        x+ctx.tan[i].x*lateral-nor[i].x*sp.side*depth,
        z+ctx.tan[i].y*lateral-nor[i].y*sp.side*depth));
    }

    (ctx.clearings ??= []).push({x, z, r:27});
    if (sp.s === 4230) {
      const tower = new THREE.Group();
      for (const [w,h,y,mat] of [[7,15,7.3,wallMat],[10,1,15,roofMat],[9,3.6,17.3,doorMat],[11,0.6,19.4,roofMat],[0.16,7,22,wallMat]]) {
        const floor = new THREE.Mesh(new THREE.BoxGeometry(w,h,w),mat);
        floor.position.y = y;
        tower.add(floor);
      }
      const b = buildingParts(tower);
      b.box(0x666966,0,-0.7,0,8.7,2.26,8.7);
      b.box(0x9ba2a4,0,14.8,0,12,0.53,12);
      for (const side of [-1,1]) {
        for (let j=-4;j<=4;j++) {
          b.box(0x89959d,j,17.35,side*4.54,0.092,3.65,0.11);
          b.box(0x89959d,side*4.54,17.35,j,0.11,3.65,0.092);
        }
        b.box(0x404b51,side*3.5,7.7,0,0.24,13.33,2.3);
        b.rail(0,15.1,side*5.92,11.8);
        for (let y=2;y<14;y+=2.4) {
          b.box(0x323d44,0,y,side*3.57,5.42,1.2,0.16);
          b.box(0x697374,0,y-0.64,side*3.72,5.68,0.12,0.42);
        }
      }
      b.front(glass,0,17.36,-4.517,9,3.59);
      b.box(0xff522c,0,25.51,0,0.21,0.19,0.21,0,0,b.light);
      b.finish();
      tower.position.set(x-ctx.tan[i].x*29,gY,z-ctx.tan[i].y*29);
      tower.rotation.y = -Math.atan2(ctx.tan[i].y,ctx.tan[i].x);
      group.add(tower);
      ctx.clearings.push({x:tower.position.x,z:tower.position.z,r:16});
    }
    const hangar = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(34, 7, 24), wallMat);
    base.position.y = 3.45;
    base.castShadow = true;
    base.receiveShadow = true;
    hangar.add(base);

    // 经典半圆柱波纹铁皮拱顶
    const arch = new THREE.Mesh(
      new THREE.CylinderGeometry(12.3, 12.3, 34.4, 24, 1, false, 0, Math.PI),
      roofMat
    );
    arch.rotation.z = Math.PI / 2;
    arch.scale.set(0.38, 1, 1);
    arch.position.y = 6.91;
    arch.castShadow = true;
    hangar.add(arch);

    const door = new THREE.Mesh(new THREE.BoxGeometry(20, 6.2, 0.5), doorMat);
    door.position.set(0, 3.1, 12.1);
    hangar.add(door);
    const b = buildingParts(hangar);
    b.box(0x707572,0,-1.28,0,34.52,3.46,24.49);
    b.box(0x72787a,0,-1.12,19,34.42,2.39,15.2);
    for (let j=-2;j<=2;j++) b.box(0x4e5354,j*6.8,0.082,19.4,0.062,0.014,14.1);
    for (let j=0;j<3;j++) b.box(0x545657,0,0.083,12.84+j*5.1,34.14,0.014,0.06);
    b.box(0xf0bd48,0,0.095,19.4,0.23,0.02,14);
    b.box(0x444d50,0,6.37,12.45,21.43,0.28,0.94);
    b.front(code,0,5.81,-12.12,6.28,1.86);
    for (const side of [-1,1]) {
      b.box(0x3a4652,0,6.98,side*12.29,34.55,0.33,0.27);
      for (let x=-16;x<=16;x+=4) {
        b.box(0x75818a,x,3.44,side*12.17,0.22,7.01,0.39);
        if (Math.abs(x)>10) {
          b.box(0x374653,x,4.88,side*12.06,2.93,1.55,0.16);
          b.box(0x8e9a9e,x,4.88,side*12.16,3.11,0.11,0.09);
        }
      }
      for (let j=-5;j<=5;j++) b.box(0x94a4a9,side*17.16,5.2,j*1.85,0.19,1.59,0.12);
      b.box(0x404847,side*10.54,3.2,12.29,0.35,6.44,0.53);
      b.box(0xdde4dd,side*6.9,0.097,19.4,0.16,0.02,14.1);
    }
    for (let x=-16;x<=16;x+=8) {
      const point=a=>[x,6.91+Math.sin(a)*4.74,12.39*Math.cos(a)];
      for (let k=0;k<18;k++) b.beam(0x566267,point(k*Math.PI/18),point((k+1)*Math.PI/18),0.14);
    }

    for (let j=-4;j<=4;j++) {
      b.box(0x7d8788,j*2.35,3.1,12.36,0.10,6.25,0.12);
      if (j<4) b.box(0x516776,j*2.35+1.17,4.72,12.38,2.12,0.76,0.10);
    }
    b.finish();
    const windows = new THREE.Mesh(new THREE.BoxGeometry(34.2,1.45,21),doorMat);
    windows.position.y = 5.2;
    hangar.add(windows);

    hangar.position.set(x, gY, z);
    hangar.rotation.y = Math.atan2(pts[i].x - x, pts[i].y - z);
    group.add(hangar);
  }
  return group;
}

export default {
  id: "silverstone",
  options: {
    cloudCover: 0.69, sunElevation: 31, sunAzimuth: 170, fogRange: [52, 1230],
    weather: { scale: 1.58, gray: 0.56, wind: 2.1, zenith: 0x5888b2, horizon: 0xc3d5dc, glow: 0xdde5ed, sun: 0xfff5ee },
    customGuardrails: true,
    customGrandstands: true,
    customPit: true,
    customTrees: true,
    customBoards: true,
    boardPalette: [0x1d4e89, 0xf4f5f7, 0xc81d25, 0x168065, 0xf0b429],
  },
  decorate(ctx) {
    if (!ctx || !ctx.THREE) return;
    const { group } = ctx;

    // 1. 世界著名的银石“飞翼”维修区大楼（The Silverstone Wing）+ 控制塔 + 英国大奖赛 LED 排名塔
    group.add(buildCircuitPitComplex(ctx, {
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
    group.add(buildBarriers(ctx, [0x1d4e89, 0xf4f6f9, 0xc81d25]));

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

    plantCircuit(ctx, {
      seed: 215, grass: [97,110,67], tint: 0xe1ebb9, hedge: true,
      spacing: 92, min: 68, spread: 117, count: 9, height: 12,
    });
  },
};
