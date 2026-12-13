import { buildingParts, curtainGlass, standingSeam } from "../buildingParts.js";
// 上海国际赛车场专属建筑及场边设施
import { buildStands } from "./shanghaiStands.js";
import { buildPerimeter } from "./shanghaiPerimeter.js";
import { buildLandscape } from "./shanghaiLandscape.js";

/* ================= 程序化高清 Canvas 贴图生成器（零外部资源依赖） ================= */

function makeBrakeMarkerTexture(THREE, label) {
  const cv = document.createElement("canvas");
  cv.width = 160; cv.height = 80;
  const c = cv.getContext("2d");
  c.fillStyle = "#12151b";
  c.fillRect(0, 0, 160, 80);
  c.strokeStyle = "#f4f6f9";
  c.lineWidth = 5;
  c.strokeRect(4, 4, 152, 72);
  // 顶部细红条（FIA 标识感）
  c.fillStyle = "#c81d25";
  c.fillRect(7, 7, 146, 8);
  c.fillStyle = "#ffffff";
  c.font = "900 44px system-ui, -apple-system, sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(label, 80, 46);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeWindowFacadeTexture(THREE, tint = "#173252", warmGlow = false) {
  const cv = document.createElement("canvas");
  cv.width = 256; cv.height = 128;
  const c = cv.getContext("2d");
  const grad = c.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, tint);
  grad.addColorStop(0.55, "#234a74");
  grad.addColorStop(1, "#0f2036");
  c.fillStyle = grad;
  c.fillRect(0, 0, 256, 128);

  // 玻璃反射斜纹高光
  c.fillStyle = "rgba(255,255,255,0.08)";
  for (let i = -64; i < 320; i += 44) {
    c.beginPath();
    c.moveTo(i, 0);
    c.lineTo(i + 20, 0);
    c.lineTo(i - 28, 128);
    c.lineTo(i - 48, 128);
    c.closePath();
    c.fill();
  }

  // 室内灯光感
  if (warmGlow) {
    for (let x = 8; x < 248; x += 32) {
      if ((x * 7) % 5 < 3) {
        c.fillStyle = "rgba(255, 224, 168, 0.24)";
        c.fillRect(x + 2, 20, 26, 86);
      }
    }
  }

  // 铝合金幕墙竖框与横梁
  c.fillStyle = "#1c222d";
  for (let x = 0; x < 256; x += 32) c.fillRect(x, 0, 3, 128);
  c.fillRect(0, 0, 256, 5);
  c.fillRect(0, 62, 256, 3);
  c.fillRect(0, 123, 256, 5);

  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSponsorTexture(THREE, cfg) {
  const cv = document.createElement("canvas");
  cv.width = 512; cv.height = 96;
  const c = cv.getContext("2d");
  c.fillStyle = cfg.bg;
  c.fillRect(0, 0, 512, 96);

  if (cfg.stripe) {
    c.fillStyle = cfg.stripe;
    c.fillRect(0, 0, 512, 10);
    c.fillRect(0, 86, 512, 10);
  }
  c.fillStyle = cfg.fg;
  c.font = "900 44px system-ui, -apple-system, sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(cfg.text, 256, 50);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeLeaderboardTexture(THREE) {
  const cv = document.createElement("canvas");
  cv.width = 256; cv.height = 640;
  const c = cv.getContext("2d");
  c.fillStyle = "#0b0e14";
  c.fillRect(0, 0, 256, 640);

  // 顶部上海大奖赛红标头
  c.fillStyle = "#c81d25";
  c.fillRect(0, 0, 256, 74);
  c.fillStyle = "#ffffff";
  c.font = "900 28px system-ui, sans-serif";
  c.textAlign = "center";
  c.fillText("SHANGHAI GP", 128, 34);
  c.font = "700 18px system-ui, sans-serif";
  c.fillStyle = "#ffd166";
  c.fillText("LIVE TIMING", 128, 60);

  const rows = [
    ["1", "VER", "#3671c6", "1:33.6"],
    ["2", "LEC", "#e8002d", "+0.18"],
    ["3", "NOR", "#ff8000", "+0.34"],
    ["4", "HAM", "#27f4d2", "+0.52"],
    ["5", "PIA", "#ff8000", "+0.79"],
    ["6", "RUS", "#27f4d2", "+0.91"],
    ["7", "SAI", "#e8002d", "+1.12"],
    ["8", "ALO", "#229971", "+1.35"],
    ["9", "ZHO", "#52e252", "+1.48"],
    ["10", "PER", "#3671c6", "+1.67"],
  ];

  rows.forEach(([pos, code, col, gap], idx) => {
    const y = 86 + idx * 54;
    c.fillStyle = idx % 2 === 0 ? "#141923" : "#10141c";
    c.fillRect(8, y, 240, 48);
    // 队色竖条
    c.fillStyle = col;
    c.fillRect(46, y + 6, 7, 36);
    // 名次
    c.fillStyle = idx < 3 ? "#ffd166" : "#e2e8f0";
    c.font = "900 22px system-ui, sans-serif";
    c.textAlign = "center";
    c.fillText(pos, 26, y + 32);
    // 车手代码
    c.fillStyle = "#ffffff";
    c.font = "800 23px system-ui, sans-serif";
    c.textAlign = "left";
    c.fillText(code, 62, y + 32);
    // 间隔
    c.fillStyle = "#94a3b8";
    c.font = "600 18px monospace";
    c.textAlign = "right";
    c.fillText(gap, 240, y + 31);
  });

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildShanghaiSkyBridge(THREE, pts, nor, hw, roadElev, indexAtDistance, sPos, winTex) {
  const i = indexAtDistance(sPos);
  const p = pts[i], n = nor[i];
  const baseElev = roadElev(i, 0);
  const span = hw[i] + 14.2;

  const bridge = new THREE.Group();
  const redMat = new THREE.MeshStandardMaterial({ color: 0xbd1e24, roughness: 0.40, metalness: 0.25 });
  const silverMat = new THREE.MeshStandardMaterial({ color: 0xe9edf2, roughness: 0.32, metalness: 0.45 });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x262c36, roughness: 0.48, metalness: 0.55 });
  const glassMat = new THREE.MeshStandardMaterial({
    map: winTex,
    roughness: 0.16,
    metalness: 0.65,
  });

  // 两侧标志性中国红巨型圆筒承重塔柱 + 银色结构装饰环
  for (const side of [1, -1]) {
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 2.0, 18.2, 18), redMat);
    tower.position.set(side * span, 7.6, 0);
    tower.castShadow = true;
    tower.receiveShadow = true;
    bridge.add(tower);

    // 塔身银色结构环与顶部观景帽
    for (const ry of [4.5, 9.2, 15.8]) {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(2.02, 2.02, 0.42, 18), silverMat);
      ring.position.set(side * span, ry, 0);
      bridge.add(ring);
    }
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(2.25, 1.95, 1.35, 18), silverMat);
    cap.position.set(side * span, 17.0, 0);
    bridge.add(cap);
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.16, 4.5, 8), silverMat);
    spire.position.set(side * span, 19.6, 0);
    bridge.add(spire);
  }

  const deckW = span * 2 + 5.6;
  const deckDepth = 5.2;

  // 主桥体
  const deck = new THREE.Mesh(new THREE.BoxGeometry(deckW, 3.0, deckDepth), silverMat);
  deck.position.set(0, 12.6, 0);
  deck.castShadow = true;
  deck.receiveShadow = true;
  bridge.add(deck);

  // 全景蓝色幕墙玻璃带
  const glass = new THREE.Mesh(new THREE.BoxGeometry(deckW - 3.6, 1.75, deckDepth + 0.16), glassMat);
  glass.position.set(0, 12.65, 0);
  bridge.add(glass);

  // 底部空间钢结构桁架
  const truss = new THREE.Mesh(new THREE.BoxGeometry(deckW - 1.8, 0.85, deckDepth * 0.68), darkMetal);
  truss.position.set(0, 10.7, 0);
  bridge.add(truss);
  const bannerMat = new THREE.MeshStandardMaterial({
    map: makeSponsorTexture(THREE, { text: "SHANGHAI GP", bg: "#a00e1d", fg: "#fff" }),
  });
  for (const sign of [1, -1]) {
    const fascia = new THREE.Mesh(new THREE.PlaneGeometry(21, 2.85), bannerMat);
    fascia.position.set(0, 12.6, sign * (deckDepth * 0.5 + 0.18));
    if (sign < 0) fascia.rotation.y = Math.PI;
    bridge.add(fascia);
  }
  bridge.userData.overhead = new THREE.Box3(
    new THREE.Vector3(-span, 10, -3), new THREE.Vector3(span, 15, 3)
  );
  bridge.position.set(p.x, baseElev, p.y);
  bridge.rotation.y = Math.atan2(-n.y, n.x);
  return bridge;
}

function buildScoringTower(THREE, pts, nor, tan, hw, groundAt, indexAtDistance) {
  const group = new THREE.Group();

  const pitStart = indexAtDistance(245);
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e242e, roughness: 0.65, metalness: 0.3 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xc21e26, roughness: 0.4, metalness: 0.25 });

  // 标志性高耸 LED 电子排名塔（Scoring Tower，立于发车格前方内侧，发车即见）
  const pScore = pts[pitStart], nScore = nor[pitStart], tScore = tan[pitStart];
  const sOff = hw[pitStart] + 19;
  const sx = pScore.x + nScore.x * sOff;
  const sz = pScore.y + nScore.y * sOff;
  const sy = groundAt(sx, sz);

  const scoreGroup = new THREE.Group();
  const baseCol = new THREE.Mesh(new THREE.BoxGeometry(2.6, 4.5, 2.6), darkMat);
  baseCol.position.y = 2.25;
  scoreGroup.add(baseCol);

  const lbTex = makeLeaderboardTexture(THREE);
  const lbMat = new THREE.MeshStandardMaterial({
    map: lbTex,
    emissive: 0xffffff,
    emissiveMap: lbTex,
    emissiveIntensity: 0.42,
    roughness: 0.28,
    metalness: 0.2,
  });
  const screenMats = [lbMat, lbMat, darkMat, darkMat, lbMat, lbMat];
  const towerScreen = new THREE.Mesh(new THREE.BoxGeometry(3.2, 13.5, 3.2), screenMats);
  towerScreen.position.y = 11.2;
  towerScreen.castShadow = true;
  scoreGroup.add(towerScreen);

  const topCrown = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.8, 3.6), redMat);
  topCrown.position.y = 18.3;
  scoreGroup.add(topCrown);

  scoreGroup.position.set(sx, sy, sz);
  scoreGroup.rotation.y = -Math.atan2(tScore.y, tScore.x) + Math.PI * 0.25;
  group.add(scoreGroup);

  return group;
}

/* ================= 4. 上赛围场人工湖与江南现代水榭车队生活区 ================= */

function buildPaddockLakeAndPavilions(THREE, groundAt, winTex) {
  const group = new THREE.Group();
  // 经几何间隙校验：主直道内侧 (640, 845) 周边有 >145m 开阔围场绿地，完全避开所有赛道
  const lakeCx = 640, lakeCz = 845;
  const gY = groundAt ? groundAt(lakeCx, lakeCz) : 0;

  // 镜面反光人工湖（双椭圆自然湖岸融合）
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x1c5875,
    roughness: 0.12,
    metalness: 0.42,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x9fa6b0, roughness: 0.88 });

  const lobes = [
    { x: 0, z: 0, rx: 72, rz: 44, rot: -0.22 },
    { x: -64, z: 16, rx: 46, rz: 32, rot: 0.18 },
    { x: 62, z: -18, rx: 44, rz: 30, rot: -0.35 },
  ];

  for (const lb of lobes) {
    // 浅灰石砌湖岸驳岸
    const shore = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.06, 0.45, 28), stoneMat);
    shore.scale.set(lb.rx + 3.5, 1, lb.rz + 3.5);
    shore.position.set(lakeCx + lb.x, gY + 0.04, lakeCz + lb.z);
    shore.rotation.y = lb.rot;
    shore.receiveShadow = true;
    group.add(shore);

    // 水面
    const water = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.18, 28), waterMat);
    water.scale.set(lb.rx, 1, lb.rz);
    water.position.set(lakeCx + lb.x, gY + 0.24, lakeCz + lb.z);
    water.rotation.y = lb.rot;
    water.receiveShadow = true;
    group.add(water);
  }

  // 江南水乡风格现代车队生活水榭（Paddock Pavilions）+ 亲水木栈道
  const plasterMat = new THREE.MeshStandardMaterial({ color: 0xf1f2f4, roughness: 0.72 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x2d333d, roughness: 0.58, metalness: 0.22 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x7c5333, roughness: 0.82 });
  const glassMat = new THREE.MeshStandardMaterial({ map: winTex, roughness: 0.18, metalness: 0.55 });

  const glazing = curtainGlass(), tiles = standingSeam(0x3f515d);
  const pavSpots = [
    { x: -46, z: 14, rot: 0.25, w: 18, d: 11 },
    { x: -6, z: -6, rot: -0.18, w: 22, d: 12 },
    { x: 38, z: -12, rot: -0.32, w: 19, d: 11 },
    { x: 16, z: 22, rot: 0.12, w: 16, d: 10 },
  ];

  for (const ps of pavSpots) {
    const pav = new THREE.Group();
    // 亲水木平台
    const deck = new THREE.Mesh(new THREE.BoxGeometry(ps.w + 5.5, 0.5, ps.d + 5.5), woodMat);
    deck.position.y = 0.55;
    deck.receiveShadow = true;
    pav.add(deck);

    // 白墙与落地窗
    const body = new THREE.Mesh(new THREE.BoxGeometry(ps.w, 4.4, ps.d), plasterMat);
    body.position.y = 3.0;
    body.castShadow = true;
    body.receiveShadow = true;
    pav.add(body);

    const glassBand = new THREE.Mesh(new THREE.BoxGeometry(ps.w + 0.12, 2.5, ps.d - 2.0), glassMat);
    glassBand.position.y = 2.8;
    pav.add(glassBand);

    // 现代江南双层重檐黛瓦屋顶
    const lowerRoof = new THREE.Mesh(new THREE.BoxGeometry(ps.w + 4.2, 0.45, ps.d + 4.2), roofMat);
    lowerRoof.position.y = 5.4;
    lowerRoof.castShadow = true;
    pav.add(lowerRoof);

    // 四坡屋面、抬起的檐角和木格窗。屋脊长度跟随建筑平面。
    const b = buildingParts(pav);
    const w=ps.w/2+2.13, d=ps.d/2+2.14, ridge=w-d+1.4;
    b.box(0x283238,0,8.49,0,2*ridge+0.76,0.27,0.37);
    for (const sign of [-1,1]) {
      const u=sign*w, r=sign*ridge;
      b.quad(tiles,[-u,5.64,d*sign],[u,5.64,d*sign],[r,8.41,0],[-r,8.41,0],0,0,6,1.4);
      b.quad(tiles,[u,5.64,-d],[u,5.64,d],[r+0.02,8.41,0],[r-0.02,8.41,0],0,0,4,1.4);
      for (const e of [-1,1]) {
        b.beam(0x252f39,[u,5.69,e*d],[r,8.49,0],0.25);
        b.beam(0x30373a,[u,5.54,e*d],[u+sign*0.66,5.81,e*(d+0.51)],0.21);
      }
      b.box(0x7f4b31,0,5.08,sign*(d-0.5),2*w,0.26,0.32);
      b.rail(0,0.8,sign*(d+0.48),2*w+0.6,0.97);
      const z=sign*(ps.d/2+0.08);
      b.quad(glazing,[-sign*(w-2.7),1.08,z],[sign*(w-2.7),1.08,z],
        [sign*(w-2.7),4.86,z],[-sign*(w-2.7),4.86,z],0,0,1.4,1);
      for (let j=-4;j<=4;j++) {
        const x=j*(w-2.61)/4;
        b.box(0x6b3e26,x,2.96,z,0.19,4.44,0.29);
        if (!(j%2)) b.box(0x623c28,x,2.93,sign*(d-0.61),0.27,4.46,0.27);
      }
    }
    b.finish();

    pav.position.set(lakeCx + ps.x, gY, lakeCz + ps.z);
    pav.rotation.y = ps.rot;
    group.add(pav);
  }

  // 贯穿水榭的亲水木栈道长桥
  const walkway = new THREE.Mesh(new THREE.BoxGeometry(108, 0.35, 3.6), woodMat);
  walkway.position.set(lakeCx - 4, gY + 0.52, lakeCz + 4);
  walkway.rotation.y = 0.24;
  walkway.receiveShadow = true;
  group.add(walkway);

  return group;
}

/* ================= 9. 重刹区 150m / 100m / 50m 刹车距离提示牌 ================= */

function buildBrakeMarkers({ THREE, pts, nor, tan, hw, roadElev, indexAtDistance, cumDist }) {
  const group = new THREE.Group();
  const labels = ["150", "100", "50"];
  const mats = labels.map(l => new THREE.MeshStandardMaterial({
    map: makeBrakeMarkerTexture(THREE, l),
    roughness: 0.55,
    metalness: 0.05,
  }));
  const postMat = new THREE.MeshStandardMaterial({ color: 0x30343d, roughness: 0.65, metalness: 0.4 });
  const boardGeo = new THREE.BoxGeometry(0.10, 0.90, 1.65);
  const postGeo = new THREE.CylinderGeometry(0.045, 0.05, 1.25, 6);

  const zones = [
    { s50: 440, side: -1 },   // T1 螺线弯入弯重刹
    { s50: 1515, side: -1 },  // T6 发夹弯重刹
    { s50: 3110, side: 1 },   // T11 弯前重刹
    { s50: 4740, side: -1 },  // T14 1.17km 大直道尾速重刹区
    { s50: 5085, side: 1 },   // T16 进主直道前刹车区
  ];

  for (const z of zones) {
    for (let k = 0; k < 3; k++) {
      const s = z.s50 - (2 - k) * 50;
      const i = indexAtDistance(s);
      const p = pts[i], n = nor[i], t = tan[i];
      const off = hw[i] + 3.1;
      const ds = s - cumDist[i];
      const wx = p.x + n.x * z.side * off + ds * t.x;
      const wz = p.y + n.y * z.side * off + ds * t.y;
      const wy = roadElev(i, z.side * off);

      const item = new THREE.Group();
      const board = new THREE.Mesh(boardGeo, mats[k]);
      board.position.y = 1.0;
      board.castShadow = true;
      for (const pz of [-0.52, 0.52]) {
        const post = new THREE.Mesh(postGeo, postMat);
        post.position.set(0, 0.56, pz);
        item.add(post);
      }
      item.add(board);

      item.position.set(wx, wy, wz);
      item.rotation.y = -Math.atan2(t.y, t.x);
      group.add(item);
    }
  }
  return group;
}

/* ================= 10. 赛场高杆泛光灯塔 + 彩旗阵 ================= */

function buildFloodlightsAndFlags(THREE, pts, nor, tan, hw, groundAt, indexAtDistance) {
  const group = new THREE.Group();
  const poleMat = new THREE.MeshStandardMaterial({ color: 0xcbd2dc, roughness: 0.4, metalness: 0.6 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0x1e242c, roughness: 0.55, metalness: 0.4 });
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff8e7,
    emissiveIntensity: 0.6,
  });

  // 泛光灯塔分布于发车直道、T1-T2 螺线弯、T6 发夹弯及 1.17km 后直道末端
  const lightSpots = [
    { s: 5360, side: -1, off: 44 },
    { s: 320, side: -1, off: 42 },
    { s: 580, side: -1, off: 44 },
    { s: 730, side: 1, off: 26 },
    { s: 1580, side: -1, off: 28 },
    { s: 3250, side: -1, off: 28 },
    { s: 4450, side: -1, off: 28 },
    { s: 4780, side: -1, off: 44 },
  ];

  const poleGeo = new THREE.CylinderGeometry(0.18, 0.42, 24, 8);
  const headGeo = new THREE.BoxGeometry(4.8, 1.8, 0.7);
  const lampGeo = new THREE.PlaneGeometry(4.4, 1.4);

  for (const ls of lightSpots) {
    const i = indexAtDistance(ls.s);
    const p = pts[i], n = nor[i];
    const x = p.x + n.x * ls.side * (hw[i] + ls.off);
    const z = p.y + n.y * ls.side * (hw[i] + ls.off);
    const gY = groundAt ? groundAt(x, z) : 0;

    const tower = new THREE.Group();
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.y = 12;
    pole.castShadow = true;
    tower.add(pole);

    const head = new THREE.Mesh(headGeo, headMat);
    head.position.set(0, 24.2, 0);
    head.rotation.x = 0.35;
    tower.add(head);

    const lamp = new THREE.Mesh(lampGeo, lampMat);
    lamp.position.set(0, 24.1, 0.38);
    lamp.rotation.x = 0.35;
    tower.add(lamp);

    tower.position.set(x, gY, z);
    // 朝向赛道中心
    tower.rotation.y = Math.atan2(p.x - x, p.y - z);
    group.add(tower);
  }

  // 发车广场与 T1 弯顶赛事彩旗阵
  const flagColors = [0xc81d25, 0xfacc15, 0x1d4e89, 0xf4f6f9];
  const fPoleGeo = new THREE.CylinderGeometry(0.05, 0.08, 9.5, 6);
  const flagGeo = new THREE.PlaneGeometry(2.2, 1.3);
  const flagS = [5390, 5402, 5414, 295, 307, 319, 490, 504, 518];

  flagS.forEach((sPos, idx) => {
    const i = indexAtDistance(sPos);
    const side = -1;
    const off = hw[i] + 12.5;
    const x = pts[i].x + nor[i].x * side * off;
    const z = pts[i].y + nor[i].y * side * off;
    const gY = groundAt ? groundAt(x, z) : 0;

    const unit = new THREE.Group();
    const fp = new THREE.Mesh(fPoleGeo, poleMat);
    fp.position.y = 4.75;
    unit.add(fp);

    const fMat = new THREE.MeshStandardMaterial({
      color: flagColors[idx % flagColors.length],
      roughness: 0.72,
      side: THREE.DoubleSide,
    });
    const fl = new THREE.Mesh(flagGeo, fMat);
    fl.position.set(1.1, 8.7, 0);
    fl.rotation.y = 0.35 + (idx % 3) * 0.15;
    unit.add(fl);

    unit.position.set(x, gY, z);
    group.add(unit);
  });

  return group;
}

/* ================= 赛道导出配置与装饰入口 ================= */

export default {
  id: "shanghai",
  options: {
    cloudCover: 0.36,
    customGuardrails: true,
    fogRange: [26, 805],
    shadowRadius: 95,
    sunElevation: 38,     // 黄金下午斜阳：让白色膜结构顶棚、红色双翼连桥与人工湖呈现层次光影
    sunAzimuth: 135,
    customGrandstands: true,
    customPit: true,
    customTrees: true,
    customBoards: true,
    boardPalette: [0xc81d25, 0xf4f5f7, 0x1d4e89, 0xeeb932, 0x168065],
  },
  decorate(ctx) {
    if (!ctx || !ctx.THREE) return;
    const {
      THREE, group, pts, nor, tan, hw, roadElev, indexAtDistance, groundAt,
    } = ctx;
    const winTex = makeWindowFacadeTexture(THREE, "#183658", true);
    buildStands(ctx, winTex);
    buildPerimeter(ctx, makeSponsorTexture);
    group.add(buildShanghaiSkyBridge(THREE, pts, nor, hw, roadElev, indexAtDistance, 4180, winTex));
    group.add(buildScoringTower(THREE, pts, nor, tan, hw, groundAt, indexAtDistance));
    group.add(buildPaddockLakeAndPavilions(THREE, groundAt, winTex));
    // 9. 重刹区 150m / 100m / 50m 距离提示牌
    group.add(buildBrakeMarkers(ctx));

    // 10. 高杆泛光灯塔 + 发车区赛事彩旗阵
    group.add(buildFloodlightsAndFlags(THREE, pts, nor, tan, hw, groundAt, indexAtDistance));

    buildLandscape(ctx);
  },
};
