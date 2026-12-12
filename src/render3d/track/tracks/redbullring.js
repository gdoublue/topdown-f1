// 红牛环（Red Bull Ring, Spielberg）—— 专属 3D 施蒂利亚阿尔卑斯高山与红牛地标景观系统
// 真实还原奥地利施蒂利亚山谷中被阿尔卑斯群峰与松林环抱的现代赛车场：
//   1. 阿尔卑斯远景雪山环绕山脉（Styrian Alps Horizon）：连绵灰蓝山体与雪顶，撑起奥地利大奖赛震撼的高山环抱视野
//   2. 赛道内场中央标志性巨型红牛雕塑纪念碑（Giant Red Bull Statue）
//   3. 著名建筑地标 Voestalpine Wing 白色流线悬挑大飞翼 + 现代化红牛环维修区大楼 + 控制塔 + 奥地利大奖赛 LED 排名塔
//   4. 施蒂利亚阿尔卑斯三层叠塔云杉 / 冷杉针叶密林（彻底替换默认圆锥树）+ 高山草甸灌木
//   5. 宽阔沙砾缓冲区 + 红/银/蓝 TecPro 防撞墙、高清赛事广告板、刹车牌、泛光灯塔与奥地利红白红旗阵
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

/* 赛道内场中央高地：标志性巨型红牛雕塑纪念碑（Giant Red Bull Statue） */
function buildRedBullMonument(ctx) {
  const { THREE, pts, N, groundAt } = ctx;
  // 取赛道几何中心（内场开阔处）
  let cx = 0, cz = 0;
  for (let i = 0; i < N; i++) { cx += pts[i].x; cz += pts[i].y; }
  cx /= N; cz /= N;
  const gY = groundAt ? groundAt(cx, cz) : 0;

  const group = new THREE.Group();
  const baseMat = new THREE.MeshStandardMaterial({ color: 0xcbd2dc, roughness: 0.65, metalness: 0.25 });
  const redBullMat = new THREE.MeshStandardMaterial({ color: 0xdc1e2e, roughness: 0.28, metalness: 0.55 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.30, metalness: 0.65 });
  const navyMat = new THREE.MeshStandardMaterial({ color: 0x10254a, roughness: 0.45, metalness: 0.35 });

  // 三层阶梯式纪念碑圆形广场基座
  const plinth1 = new THREE.Mesh(new THREE.CylinderGeometry(16, 19, 2.6, 20), baseMat);
  plinth1.position.y = 1.3;
  plinth1.receiveShadow = true;
  group.add(plinth1);

  const plinth2 = new THREE.Mesh(new THREE.CylinderGeometry(10, 12, 3.2, 16), navyMat);
  plinth2.position.y = 4.2;
  plinth2.castShadow = true;
  group.add(plinth2);

  // 背景金色太阳圆盘（红牛标志中的旭日）
  const sunDisc = new THREE.Mesh(new THREE.CylinderGeometry(8.2, 8.2, 0.9, 24), goldMat);
  sunDisc.rotation.x = Math.PI / 2;
  sunDisc.position.set(0, 14.5, -2.5);
  sunDisc.castShadow = true;
  group.add(sunDisc);

  // 抽象几何巨型冲锋红牛雕塑（身躯 + 昂首 + 双角 + 四肢）
  const bull = new THREE.Group();
  const torso = new THREE.Mesh(new THREE.BoxGeometry(11.5, 4.8, 4.2), redBullMat);
  torso.position.set(0, 12.2, 0.6);
  torso.rotation.z = 0.14;
  torso.castShadow = true;
  bull.add(torso);

  const shoulder = new THREE.Mesh(new THREE.BoxGeometry(5.5, 5.6, 4.8), redBullMat);
  shoulder.position.set(4.5, 13.4, 0.6);
  shoulder.rotation.z = -0.12;
  shoulder.castShadow = true;
  bull.add(shoulder);

  const head = new THREE.Mesh(new THREE.BoxGeometry(3.8, 3.0, 3.2), redBullMat);
  head.position.set(8.2, 12.6, 0.6);
  head.rotation.z = -0.35;
  bull.add(head);

  for (const zs of [-1, 1]) {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.45, 3.4, 6), goldMat);
    horn.position.set(9.4, 14.5, 0.6 + zs * 1.4);
    horn.rotation.z = -0.75;
    horn.rotation.x = zs * 0.35;
    bull.add(horn);

    const fLeg = new THREE.Mesh(new THREE.BoxGeometry(1.4, 6.2, 1.3), redBullMat);
    fLeg.position.set(5.2, 8.2, 0.6 + zs * 1.5);
    fLeg.rotation.z = 0.22;
    bull.add(fLeg);

    const rLeg = new THREE.Mesh(new THREE.BoxGeometry(1.4, 6.4, 1.3), redBullMat);
    rLeg.position.set(-4.5, 8.0, 0.6 + zs * 1.5);
    rLeg.rotation.z = -0.25;
    bull.add(rLeg);
  }

  group.add(bull);
  group.position.set(cx, gY, cz);
  group.rotation.y = 0.45;
  return group;
}

/* 施蒂利亚阿尔卑斯远景雪山环绕山脉（Styrian Alps Horizon） */
function buildStyrianAlpsHorizon(ctx) {
  const { THREE, pts, N, groundAt, hash01 } = ctx;
  let cx = 0, cz = 0;
  for (let i = 0; i < N; i++) { cx += pts[i].x; cz += pts[i].y; }
  cx /= N; cz /= N;

  const count = 44;
  const rock = new THREE.InstancedMesh(
    new THREE.ConeGeometry(1, 1, 6),
    new THREE.MeshLambertMaterial({ color: 0xffffff }),
    count
  );
  const snow = new THREE.InstancedMesh(
    new THREE.ConeGeometry(1, 1, 6),
    new THREE.MeshLambertMaterial({ color: 0xedf2f7 }),
    count
  );

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const rockCols = [
    new THREE.Color(0x526375),
    new THREE.Color(0x5d7082),
    new THREE.Color(0x47596b),
    new THREE.Color(0x66788a),
  ];

  for (let k = 0; k < count; k++) {
    const r1 = hash01(k, 101);
    const r2 = hash01(k, 107);
    const r3 = hash01(k, 113);
    const ang = (k / count) * Math.PI * 2 + (r1 - 0.5) * 0.1;
    const dist = 1020 + r2 * 560;
    const x = cx + Math.cos(ang) * dist;
    const z = cz + Math.sin(ang) * dist;
    const gY = groundAt ? groundAt(x, z) : 0;

    const h = 155 + r1 * 185;
    const rad = 165 + r3 * 135;
    q.setFromAxisAngle(up, r3 * Math.PI * 2);

    m.compose(v.set(x, gY + h * 0.48 - 8, z), q, s.set(rad, h, rad * (0.8 + r2 * 0.4)));
    rock.setMatrixAt(k, m);
    rock.setColorAt(k, rockCols[k % rockCols.length]);

    // 顶部白雪覆盖山尖
    const snowH = h * 0.34;
    const snowR = rad * 0.35;
    m.compose(v.set(x, gY + h * 0.81 - 8, z), q, s.set(snowR, snowH, snowR * (0.8 + r2 * 0.4)));
    snow.setMatrixAt(k, m);
  }
  rock.instanceMatrix.needsUpdate = true;
  if (rock.instanceColor) rock.instanceColor.needsUpdate = true;
  snow.instanceMatrix.needsUpdate = true;
  rock.frustumCulled = snow.frustumCulled = false;

  const g = new THREE.Group();
  g.add(rock, snow);
  return g;
}

export default {
  id: "redbullring",
  options: {
    cloudCover: 0.30,     // 奥地利施蒂利亚晴朗通透高山阳光
    sunElevation: 38,
    sunAzimuth: 50,
    customGrandstands: true,
    customPit: true,
    customTrees: true,    // 彻底关闭默认圆锥假树，使用阿尔卑斯三层云杉林 + 雪山环抱
    customBoards: true,
    boardPalette: [0xdc1e2e, 0xe2e8f0, 0x10254a, 0xfacc15, 0x168065],
  },
  decorate(ctx) {
    if (!ctx || !ctx.THREE) return;
    const { group } = ctx;

    // 1. 红牛环现代维修区大楼（含飞翼前卫屋顶 Voestalpine Wing 风格）+ 奥地利大奖赛 LED 排名塔
    group.add(buildCircuitPitComplex(ctx, {
      pitSide: 1,
      sCenter: 35,
      sScore: 4280,
      gpTitle: "AUSTRIAN GP",
      bodyColor: 0xe6ebf2,
      roofColor: 0x10254a,     // 红牛深蓝
      accentColor: 0xdc1e2e,   // 红牛亮红
      headerBg: "#dc1e2e",
      wingRoof: true,
    }));

    // 2. 红牛环主看台 + T1 (Niki Lauda Kurve) + T3 山顶发夹弯大看台
    group.add(buildCircuitGrandstands(ctx, [
      { s: 4270, side: -1, off: 24, len: 74 },
      { s: 55, side: -1, off: 24, len: 78 },
      { s: 820, side: -1, off: 26, len: 64 },    // T3 山顶重刹发夹弯看台
      { s: 1650, side: -1, off: 26, len: 60 },   // T4 下坡弯看台
      { s: 3450, side: -1, off: 26, len: 62 },   // Rindt / 最后两弯看台
    ], {
      seatPalette: ["#dc1e2e", "#f4f6f9", "#10254a", "#facc15"],
      roofColor: 0xf1f5f9,
      accentColor: 0xdc1e2e,
      wallColor: 0x94a3b8,
    }));

    // 3. 红牛环标志性大直道跨赛道广告门架
    group.add(buildTrackOverpassBridge(ctx, 420, {
      title: "RED BULL RING · SPIELBERG",
      subtitle: "GROSSER PREIS VON ÖSTERREICH · DRS ZONE",
      bg: "#10254a",
      accent: "#dc1e2e",
      pillarColor: 0xdc1e2e,
    }));
    group.add(buildTrackOverpassBridge(ctx, 1280, {
      title: "STYRIA · AUSTRIAN GRAND PRIX",
      subtitle: "RED BULL RING · ALPS CIRCUIT",
      bg: "#dc1e2e",
      accent: "#facc15",
      pillarColor: 0x10254a,
    }));

    // 4. 赛道中央高地标志性巨型红牛雕塑纪念碑
    group.add(buildRedBullMonument(ctx));

    // 5. 施蒂利亚阿尔卑斯远景雪山环绕山脉
    group.add(buildStyrianAlpsHorizon(ctx));

    // 6. 宽阔阿尔卑斯浅灰沙砾缓冲区
    group.add(buildGravelTraps(ctx, "#c9c3b8", 6.4));

    // 7. 红/白/蓝 TecPro 防撞墙 + 安全围网
    group.add(buildTecProAndCatchFences(ctx, [0xdc1e2e, 0xf4f6f9, 0x10254a], 6.8));

    // 8. 奥地利大奖赛高清广告板
    group.add(buildTrackSponsorBoards(ctx, [
      { text: "RED BULL RING", bg: "#10254a", fg: "#facc15", stripe: "#dc1e2e" },
      { text: "AUSTRIAN GRAND PRIX", bg: "#dc1e2e", fg: "#ffffff", stripe: "#f4f6f9" },
      { text: "SPIELBERG · STYRIA", bg: "#f4f6f9", fg: "#10254a", stripe: "#dc1e2e" },
      { text: "PIRELLI", bg: "#f4c430", fg: "#c81d25", stripe: "#111318" },
      { text: "ROLEX", bg: "#0c5a38", fg: "#f2c94c", stripe: "#f2c94c" },
      { text: "DHL", bg: "#facc15", fg: "#b91c1c", stripe: "#b91c1c" },
    ]));

    // 9. 重刹区 150 / 100 / 50 刹车距离牌
    group.add(buildTrackBrakeMarkers(ctx, [
      { s50: 750, side: -1 },
      { s50: 1580, side: -1 },
      { s50: 3150, side: -1 },
    ], "#dc1e2e"));

    // 10. 泛光灯塔 + 奥地利红白红国旗阵
    group.add(buildFloodlightsAndFlags(ctx, [
      { s: 4250, side: -1, off: 40 },
      { s: 180, side: -1, off: 40 },
      { s: 840, side: -1, off: 42 },
      { s: 1680, side: -1, off: 40 },
      { s: 3480, side: -1, off: 40 },
    ], [
      { s: 4265, side: -1 }, { s: 4278, side: -1 }, { s: 4291, side: -1 },
      { s: 140, side: -1 }, { s: 153, side: -1 }, { s: 166, side: -1 },
    ], [0xdc1e2e, 0xf4f6f9, 0xdc1e2e]));

    // 11. 施蒂利亚阿尔卑斯三层叠塔云杉 / 冷杉森林 + 山坡草甸灌木
    group.add(buildRealisticSpruceForest(ctx, {
      offsetMin: 24,
      offsetSpan: 150,
      count: 580,
      hMin: 8.5,
      hSpan: 9.5,
      step: 2,
      keepProb: 0.70,
      margin: 16,
      palette: [0x1c4627, 0x265630, 0x163920, 0x2f6336, 0x204d2b],
      exclude: (x, z) => Math.hypot(x - 706, z - 477) < 42, // 留出中央红牛雕塑纪念碑广场
      seedShift: 0,
    }));
    group.add(buildLowShrubs(ctx, {
      offsetMin: 13,
      offsetSpan: 42,
      count: 200,
      step: 5,
      palette: [0x31642e, 0x427536, 0x285426],
      exclude: (x, z) => Math.hypot(x - 706, z - 477) < 35,
    }));
  },
};
