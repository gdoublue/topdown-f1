// 上海国际赛车场（Shanghai International Circuit）—— 专属 3D 景观与地标建筑系统
// 真实还原“上”字形赛道的标志性现代建筑与江南水乡围场氛围：
//   1. 主看台 A（Main Grandstand A）：三段大跨度弧形斜拉索白色膜结构挑檐 + 观众席 + VIP 玻璃包厢
//   2. 标志性“双翼”空中新闻中心与贵宾连桥（s=115m / 265m）+ 1.17km 大直道跨桥门架（s=4180m）
//   3. 现代化 F1 维修区大楼（10 间车队专属车库 + Paddock Club 玻璃露台）+ 赛事控制塔 + LED 电子排名塔
//   4. 全球独一无二的围场人工湖与江南现代水榭车队生活区（Paddock Lake & Water Pavilions）
//   5. 荷叶形索膜结构副看台（T1-T2 螺线弯 & T14 末端发夹弯）
//   6. FIA 级赛道细节：彩绘铺装缓冲区、红白蓝 TecPro 防撞墙与安全围网、泛光灯塔、高清赛事广告板、刹车距离牌
//   7. 真实江南多团阔叶香樟/梧桐园林乔木群与灌木带（彻底替换默认圆锥树）+ 嘉定/上海远景城市天际线剪影
import { buildRealisticBroadleafPark, buildLowShrubs } from "../sceneryKit.js";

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

function makeCrowdTexture(THREE) {
  const cv = document.createElement("canvas");
  cv.width = 512; cv.height = 256;
  const c = cv.getContext("2d");
  // 看台深灰混凝土阶梯底色
  c.fillStyle = "#3a404c";
  c.fillRect(0, 0, 512, 256);

  const seatPalette = ["#c8232c", "#1d4e89", "#e5e8ee", "#d93829", "#2a5d9e", "#c8232c"];
  const clothesPalette = [
    "#e11d25", "#f8fafc", "#1e3a8a", "#facc15", "#0f172a",
    "#0ea5e9", "#fb923c", "#cbd5e1", "#16a34a", "#dc2626",
  ];
  let seed = 4219;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const rows = 16;
  const rowH = 256 / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    // 阶梯阴影线
    c.fillStyle = "rgba(12,15,20,0.45)";
    c.fillRect(0, y, 512, 3);
    // 座椅色带
    c.fillStyle = seatPalette[Math.floor(r / 3) % seatPalette.length];
    c.globalAlpha = 0.72;
    c.fillRect(0, y + 3, 512, rowH - 4);
    c.globalAlpha = 1.0;

    // 阶梯过道竖条
    for (let ax = 64; ax < 512; ax += 128) {
      c.fillStyle = "#565e6d";
      c.fillRect(ax - 4, y, 8, rowH);
    }

    // 密集观众像素点（约 72% 上座率）
    for (let x = 4; x < 508; x += 6) {
      if ((x % 128) > 58 && (x % 128) < 70) continue;
      if (rnd() > 0.72) continue;
      c.fillStyle = clothesPalette[Math.floor(rnd() * clothesPalette.length)];
      c.fillRect(x, y + 5 + rnd() * 2, 4, rowH - 7);
      // 头部亮斑
      c.fillStyle = rnd() > 0.35 ? "#e2c3a8" : "#22262e";
      c.fillRect(x + 1, y + 2 + rnd() * 2, 2.5, 3);
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(4, 1);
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

function makeSkyBridgeBannerTexture(THREE, title, subtitle, bg = "#b81d24", accent = "#f3c64f") {
  const cv = document.createElement("canvas");
  cv.width = 1024; cv.height = 160;
  const c = cv.getContext("2d");
  c.fillStyle = bg;
  c.fillRect(0, 0, 1024, 160);

  // 两侧金色斜线装饰
  c.fillStyle = accent;
  c.fillRect(0, 0, 1024, 9);
  c.fillRect(0, 151, 1024, 9);
  for (const sx of [36, 56, 944, 964]) {
    c.beginPath();
    c.moveTo(sx, 18);
    c.lineTo(sx + 14, 18);
    c.lineTo(sx + 2, 142);
    c.lineTo(sx - 12, 142);
    c.closePath();
    c.fill();
  }

  c.fillStyle = "#ffffff";
  c.font = "900 50px system-ui, -apple-system, sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(title, 512, 66);

  c.fillStyle = "rgba(255,255,255,0.88)";
  c.font = "700 26px system-ui, -apple-system, sans-serif";
  c.fillText(subtitle, 512, 118);

  const tex = new THREE.CanvasTexture(cv);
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

/* ================= 1. 标志性“双翼”空中新闻中心与贵宾连桥 ================= */

function buildShanghaiSkyBridge(THREE, pts, nor, tan, hw, roadElev, indexAtDistance, sPos, isTwinWing, winTex) {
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
  const deckDepth = isTwinWing ? 9.2 : 5.2;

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

  if (isTwinWing) {
    // 顶部“双翼”弧形飞翼遮阳顶棚
    const wing = new THREE.Mesh(new THREE.BoxGeometry(deckW + 7.2, 0.48, deckDepth + 4.4), silverMat);
    wing.position.set(0, 14.8, 0);
    wing.castShadow = true;
    bridge.add(wing);

    // 双侧红色结构翼肋 + 居中招牌灯箱
    const bannerTex = makeSkyBridgeBannerTexture(
      THREE,
      "SHANGHAI INTERNATIONAL CIRCUIT",
      "上汽国际赛车场 · CHINESE GRAND PRIX",
      "#b81d24",
      "#f2c94c"
    );
    const bannerMat = new THREE.MeshStandardMaterial({
      map: bannerTex,
      roughness: 0.42,
      metalness: 0.15,
    });
    for (const zSign of [1, -1]) {
      const fascia = new THREE.Mesh(new THREE.PlaneGeometry(deckW - 7.0, 1.38), bannerMat);
      fascia.position.set(0, 14.25, zSign * (deckDepth * 0.5 + 0.35));
      if (zSign < 0) fascia.rotation.y = Math.PI;
      bridge.add(fascia);

      const redTrim = new THREE.Mesh(new THREE.BoxGeometry(deckW + 4.4, 0.36, 0.95), redMat);
      redTrim.position.set(0, 10.95, zSign * (deckDepth * 0.5 + 0.12));
      bridge.add(redTrim);
    }
  } else {
    // 1.17km 后直道标志性高速广告跨桥
    const bannerTex = makeSkyBridgeBannerTexture(
      THREE,
      "CHINESE GRAND PRIX · SHANGHAI",
      "1.17 KM BACK STRAIGHT · DRS ZONE",
      "#13294b",
      "#e11d25"
    );
    const bannerMat = new THREE.MeshStandardMaterial({
      map: bannerTex,
      roughness: 0.42,
      metalness: 0.18,
    });
    for (const zSign of [1, -1]) {
      const fascia = new THREE.Mesh(new THREE.PlaneGeometry(deckW - 5.0, 2.3), bannerMat);
      fascia.position.set(0, 12.6, zSign * (deckDepth * 0.5 + 0.18));
      if (zSign < 0) fascia.rotation.y = Math.PI;
      bridge.add(fascia);
    }
  }

  bridge.position.set(p.x, baseElev, p.y);
  bridge.rotation.y = Math.atan2(-n.y, n.x);
  return bridge;
}

/* ================= 2. 主看台 A（大跨度斜拉索白色膜结构悬挑屋顶 + 观众席） ================= */

function buildMainGrandstandA(THREE, pts, nor, tan, hw, roadElev, indexAtDistance, crowdTex, winTex) {
  const group = new THREE.Group();
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xbec5cf, roughness: 0.85 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xbd1e24, roughness: 0.42, metalness: 0.22 });
  const roofMat = new THREE.MeshStandardMaterial({
    color: 0xf6f8fb,
    roughness: 0.38,
    metalness: 0.12,
    side: THREE.DoubleSide,
  });
  const mastMat = new THREE.MeshStandardMaterial({ color: 0xe3e7ee, roughness: 0.35, metalness: 0.55 });
  const cableMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.5, metalness: 0.7 });
  const crowdMat = new THREE.MeshStandardMaterial({ map: crowdTex, roughness: 0.82 });
  const glassMat = new THREE.MeshStandardMaterial({ map: winTex, roughness: 0.2, metalness: 0.6 });

  // 沿发车大直道外侧（side = -1）布置 3 座连贯的主看台建筑模块（总长约 230m）
  const bays = [
    { s: 5422, len: 74 },
    { s: 54, len: 74 },
    { s: 190, len: 74 },
  ];

  for (const bay of bays) {
    const i = indexAtDistance(bay.s);
    const p = pts[i], n = nor[i], t = tan[i];
    const side = -1;
    const off = hw[i] + 24.5;
    const x = p.x + n.x * side * off;
    const z = p.y + n.y * side * off;
    const baseY = roadElev(i, side * hw[i]) - 0.35;

    const stand = new THREE.Group();
    const L = bay.len;

    // 底部防撞基座与前墙（朝向赛道侧为局部 -z，外侧后方为 +z）
    const baseWall = new THREE.Mesh(new THREE.BoxGeometry(L, 2.2, 20), concreteMat);
    baseWall.position.set(0, 1.1, 3.5);
    baseWall.castShadow = true;
    baseWall.receiveShadow = true;
    stand.add(baseWall);

    // 倾斜观众席坡面（贴高清红白蓝观众纹理）
    const bowlGeo = new THREE.PlaneGeometry(L - 1.2, 18.5);
    const bowl = new THREE.Mesh(bowlGeo, crowdMat);
    bowl.rotation.x = -Math.PI * 0.31;
    bowl.position.set(0, 7.2, 2.8);
    bowl.receiveShadow = true;
    stand.add(bowl);

    // 下层台阶体块支撑
    const tierBlock = new THREE.Mesh(new THREE.BoxGeometry(L - 0.6, 9.2, 12.5), concreteMat);
    tierBlock.position.set(0, 5.2, 8.6);
    tierBlock.castShadow = true;
    tierBlock.receiveShadow = true;
    stand.add(tierBlock);

    // 顶部玻璃 VIP 包厢层
    const vipBox = new THREE.Mesh(new THREE.BoxGeometry(L - 1.5, 3.4, 5.2), glassMat);
    vipBox.position.set(0, 13.0, 11.4);
    vipBox.castShadow = true;
    stand.add(vipBox);

    // 后立面中国红装饰框架柱
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(L, 15.2, 1.2), concreteMat);
    backWall.position.set(0, 7.6, 14.5);
    backWall.castShadow = true;
    stand.add(backWall);

    for (let cx = -L * 0.45; cx <= L * 0.46; cx += L * 0.225) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.9, 15.8, 1.6), redMat);
      rib.position.set(cx, 7.9, 14.8);
      stand.add(rib);
    }

    // 标志性大跨度弧形白色悬挑膜顶（向赛道上方优雅伸展）
    const roofLen = L + 3.0;
    const roofMesh = new THREE.Mesh(new THREE.BoxGeometry(roofLen, 0.55, 22.5), roofMat);
    roofMesh.position.set(0, 16.4, 3.2);
    roofMesh.rotation.x = 0.08;
    roofMesh.castShadow = true;
    stand.add(roofMesh);

    // 屋檐前缘中国红流线装饰带
    const roofEdge = new THREE.Mesh(new THREE.BoxGeometry(roofLen + 0.4, 0.72, 0.45), redMat);
    roofEdge.position.set(0, 17.25, -7.9);
    stand.add(roofEdge);

    // 斜拉索白色巨型钢桅杆与拉索（上赛主看台最具辨识度的剪影）
    for (const mx of [-L * 0.34, 0, L * 0.34]) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.42, 24.5, 8), mastMat);
      mast.position.set(mx, 17.5, 13.0);
      mast.rotation.x = -0.18;
      mast.castShadow = true;
      stand.add(mast);

      // 前拉索（从桅杆顶斜拉至屋顶前缘）
      const cableF = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 22.4, 5), cableMat);
      cableF.position.set(mx, 22.8, 3.2);
      cableF.rotation.x = 1.08;
      stand.add(cableF);

      // 后锚固拉索
      const cableB = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 12.5, 5), cableMat);
      cableB.position.set(mx, 22.0, 16.2);
      cableB.rotation.x = -0.52;
      stand.add(cableB);
    }

    stand.position.set(x, baseY, z);
    // 局部 +x 沿赛道切线 tan，局部 -z 朝向赛道（因为 side = -1，赛道在 +nor 方向）
    stand.rotation.y = -Math.atan2(t.y, t.x);
    group.add(stand);
  }

  return group;
}

/* ================= 3. 现代化 F1 维修区大楼 + 赛事控制塔 + LED 排名塔 ================= */

function buildShanghaiPitComplex(THREE, pts, nor, tan, hw, roadElev, indexAtDistance, winTex) {
  const group = new THREE.Group();

  const pitStart = indexAtDistance(5405);
  const pitMid = indexAtDistance(42);
  const p = pts[pitMid], n = nor[pitMid], t = tan[pitMid];
  const baseY = roadElev(pitMid, hw[pitMid] + 4.2);

  const complex = new THREE.Group();
  const len = 148;

  const wallMat = new THREE.MeshStandardMaterial({ color: 0xe2e6ec, roughness: 0.78 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e242e, roughness: 0.65, metalness: 0.3 });
  const silverMat = new THREE.MeshStandardMaterial({ color: 0xd8dee6, roughness: 0.36, metalness: 0.42 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xc21e26, roughness: 0.4, metalness: 0.25 });
  const glassMat = new THREE.MeshStandardMaterial({ map: winTex, roughness: 0.16, metalness: 0.65 });

  // 1) 维修区混凝土护墙（Pit Wall）+ 红白警示顶边 + 指挥台雨棚
  const pitWall = new THREE.Mesh(new THREE.BoxGeometry(len, 1.15, 0.45), wallMat);
  pitWall.position.set(0, 0.58, 0);
  pitWall.castShadow = true;
  pitWall.receiveShadow = true;
  complex.add(pitWall);

  const pitWallStripe = new THREE.Mesh(new THREE.BoxGeometry(len, 0.18, 0.48), redMat);
  pitWallStripe.position.set(0, 1.08, 0);
  complex.add(pitWallStripe);

  // 3 座车队指挥台（Pit Wall Command Stands）
  for (const px of [-36, 0, 36]) {
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(8.5, 0.18, 2.2), darkMat);
    canopy.position.set(px, 3.1, 1.4);
    complex.add(canopy);
    const desk = new THREE.Mesh(new THREE.BoxGeometry(8.2, 1.25, 1.3), darkMat);
    desk.position.set(px, 0.65, 1.2);
    complex.add(desk);
  }

  // 2) 维修区沥青通道铺装（Pit Lane Apron）
  const pitApron = new THREE.Mesh(
    new THREE.BoxGeometry(len + 12, 0.12, 12.0),
    new THREE.MeshStandardMaterial({ color: 0x323741, roughness: 0.85 })
  );
  pitApron.position.set(0, 0.04, 6.2);
  pitApron.receiveShadow = true;
  complex.add(pitApron);

  // 3) 现代两层维修区大楼主体（距离护墙 z = +18m 处）
  const bldZ = 18.2;
  const bldLen = 136;
  const body = new THREE.Mesh(new THREE.BoxGeometry(bldLen, 10.6, 14.0), silverMat);
  body.position.set(0, 5.3, bldZ);
  body.castShadow = true;
  body.receiveShadow = true;
  complex.add(body);

  // 10 间 F1 车队车库卷帘门凹槽与车队主题色门楣
  const teamColors = [
    0x1e3a8a, 0xdc2626, 0x0ea5e9, 0xf97316, 0x15803d,
    0x2563eb, 0x22c55e, 0x64748b, 0xb91c1c, 0x0284c7,
  ];
  const bayW = bldLen / 10;
  const bayDark = new THREE.MeshStandardMaterial({ color: 0x101319, roughness: 0.9 });
  const bayLightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xdbeafe,
    emissiveIntensity: 0.85,
  });

  for (let k = 0; k < 10; k++) {
    const bx = -bldLen * 0.5 + (k + 0.5) * bayW;
    // 车库暗色内腔
    const recess = new THREE.Mesh(new THREE.BoxGeometry(bayW - 2.2, 3.6, 0.6), bayDark);
    recess.position.set(bx, 1.85, bldZ - 6.85);
    complex.add(recess);
    // 车库顶部高亮灯带
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(bayW - 3.2, 0.22, 0.3), bayLightMat);
    lamp.position.set(bx, 3.55, bldZ - 7.05);
    complex.add(lamp);
    // 车队主题色门楣
    const header = new THREE.Mesh(
      new THREE.BoxGeometry(bayW - 0.8, 0.9, 0.45),
      new THREE.MeshStandardMaterial({ color: teamColors[k], roughness: 0.45, metalness: 0.2 })
    );
    header.position.set(bx, 4.25, bldZ - 7.12);
    complex.add(header);
  }

  // 二层 Paddock Club 落地玻璃观赛长廊
  const paddockGlass = new THREE.Mesh(new THREE.BoxGeometry(bldLen - 2.0, 3.6, 0.4), glassMat);
  paddockGlass.position.set(0, 7.6, bldZ - 7.05);
  complex.add(paddockGlass);

  // 维修区悬挑现代百叶屋顶 + 屋顶红色饰条
  const roof = new THREE.Mesh(new THREE.BoxGeometry(bldLen + 6.0, 0.65, 19.5), darkMat);
  roof.position.set(0, 10.9, bldZ - 1.2);
  roof.castShadow = true;
  complex.add(roof);

  const roofTrim = new THREE.Mesh(new THREE.BoxGeometry(bldLen + 6.2, 0.35, 0.4), redMat);
  roofTrim.position.set(0, 11.0, bldZ - 11.0);
  complex.add(roofTrim);

  // 4) 现代玻璃幕墙赛事控制塔（Race Control Tower，位于起跑线旁）
  const towerX = -46;
  const towerZ = bldZ - 2.5;
  const towerCore = new THREE.Mesh(new THREE.BoxGeometry(8.5, 22.0, 8.5), silverMat);
  towerCore.position.set(towerX, 11.0, towerZ);
  towerCore.castShadow = true;
  complex.add(towerCore);

  const controlRoom = new THREE.Mesh(new THREE.BoxGeometry(11.8, 4.4, 11.2), glassMat);
  controlRoom.position.set(towerX, 20.6, towerZ - 1.2);
  controlRoom.castShadow = true;
  complex.add(controlRoom);

  const towerRoof = new THREE.Mesh(new THREE.BoxGeometry(13.2, 0.6, 12.6), redMat);
  towerRoof.position.set(towerX, 23.1, towerZ - 1.2);
  complex.add(towerRoof);

  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.22, 8.0, 8), silverMat);
  antenna.position.set(towerX, 27.2, towerZ - 1.2);
  complex.add(antenna);

  // 局部坐标：+x 沿赛道切线 tan，+z 沿 +nor 指向围场内侧
  const off = hw[pitMid] + 4.2;
  complex.position.set(p.x + n.x * off, baseY, p.y + n.y * off);
  complex.rotation.y = -Math.atan2(t.y, t.x);
  group.add(complex);

  // 5) 标志性高耸 LED 电子排名塔（Scoring Tower，立于发车格前方内侧，发车即见）
  const pScore = pts[pitStart], nScore = nor[pitStart], tScore = tan[pitStart];
  const sOff = hw[pitStart] + 9.2;
  const sx = pScore.x + nScore.x * sOff;
  const sz = pScore.y + nScore.y * sOff;
  const sy = roadElev(pitStart, sOff);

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

    const upperRoof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(ps.w, ps.d) * 0.62, 2.4, 4), roofMat);
    upperRoof.position.y = 6.8;
    upperRoof.rotation.y = Math.PI / 4;
    upperRoof.scale.set(1.1, 1, 0.72);
    upperRoof.castShadow = true;
    pav.add(upperRoof);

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

/* ================= 5. 荷叶形索膜结构副看台（T1-T2 螺线弯 & T14 大直道末端） ================= */

function buildLotusGrandstands(THREE, pts, nor, tan, hw, groundAt, indexAtDistance, crowdTex) {
  const group = new THREE.Group();
  const canopyMat = new THREE.MeshStandardMaterial({
    color: 0xf6f8fc,
    roughness: 0.48,
    metalness: 0.1,
    side: THREE.DoubleSide,
  });
  const mastMat = new THREE.MeshStandardMaterial({ color: 0xd0d6df, roughness: 0.38, metalness: 0.55 });
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xb6bec9, roughness: 0.86 });
  const crowdMat = new THREE.MeshStandardMaterial({ map: crowdTex, roughness: 0.82 });

  const coneGeo = new THREE.ConeGeometry(10.5, 3.6, 10, 1, true);
  const mastGeo = new THREE.CylinderGeometry(0.30, 0.42, 11.2, 8);

  // T1-T2 螺线弯外侧（H 看台）与 1.17km 后直道末端（K 看台）
  const sList = [535, 585, 635, 685, 4700, 4755, 4810];
  for (let k = 0; k < sList.length; k++) {
    const i = indexAtDistance(sList[k]);
    const side = -1;
    const off = hw[i] + 25.5;
    const x = pts[i].x + nor[i].x * side * off;
    const z = pts[i].y + nor[i].y * side * off;
    const gY = groundAt ? groundAt(x, z) : 0;

    const unit = new THREE.Group();

    // 混凝土看台阶梯基座 + 观众席
    const standBase = new THREE.Mesh(new THREE.BoxGeometry(22, 5.2, 11), concreteMat);
    standBase.position.set(0, 2.6, 2.5);
    standBase.castShadow = true;
    standBase.receiveShadow = true;
    unit.add(standBase);

    const bowl = new THREE.Mesh(new THREE.PlaneGeometry(21.2, 11.5), crowdMat);
    bowl.rotation.x = -Math.PI * 0.32;
    bowl.position.set(0, 4.8, -0.5);
    unit.add(bowl);

    // 居中支撑桅杆 + 标志性荷叶形张拉膜伞顶
    const mast = new THREE.Mesh(mastGeo, mastMat);
    mast.position.set(0, 6.0, 4.2);
    mast.castShadow = true;
    unit.add(mast);

    const roof = new THREE.Mesh(coneGeo, canopyMat);
    roof.position.set(0, 11.2, 1.8);
    roof.rotation.x = 0.14;
    roof.scale.set(1.28, -1, 0.94);
    roof.castShadow = true;
    unit.add(roof);

    unit.position.set(x, gY, z);
    unit.rotation.y = -Math.atan2(tan[i].y, tan[i].x);
    group.add(unit);
  }
  return group;
}

/* ================= 6. 弯道外侧 F1 铺装缓冲区彩绘带 ================= */

function buildRunoffAprons(THREE, pts, nor, N, hw, kerbFlag, curvS, cumDist, quadSegmentsGeometry, groundAt) {
  const group = new THREE.Group();
  const CRIMSON = new THREE.Color("#b32025");
  const BLUE = new THREE.Color("#1d4e89");
  const SLATE = new THREE.Color("#363b45");
  const colorAt = (i) => {
    const stripe = Math.floor((cumDist[i] ?? 0) / 6.0) % 3;
    const c = stripe === 0 ? CRIMSON : (stripe === 1 ? BLUE : SLATE);
    return [c.r, c.g, c.b];
  };
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });

  for (const side of [1, -1]) {
    const segPairs = [];
    for (let i = 0; i < N; i++) {
      if (kerbFlag[i] !== 1) continue;
      if (side * curvS[i] > -0.002) continue;
      const next = (i + 1) % N;
      segPairs.push([i, next]);
    }
    if (!segPairs.length) continue;
    const geo = quadSegmentsGeometry(
      segPairs,
      i => side * (hw[i] + 5.6),
      i => side * (hw[i] + 1.55),
      0.052,
      colorAt,
      12
    );
    if (groundAt) {
      const pos = geo.attributes.position;
      for (let s = 0; s < segPairs.length; s++) {
        const base = s * 4;
        for (const vi of [base, base + 2]) {
          const vx = pos.getX(vi), vz = pos.getZ(vi);
          pos.setY(vi, Math.min(pos.getY(vi), groundAt(vx, vz) + 0.04));
        }
      }
      geo.computeVertexNormals();
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/* ================= 7. 弯道外侧 TecPro 防撞墙 + 安全围网立柱（InstancedMesh） ================= */

function buildTecProAndCatchFences(THREE, pts, nor, tan, N, hw, kerbFlag, curvS, groundAt) {
  const spots = [];
  for (let i = 0; i < N; i += 2) {
    if (kerbFlag[i] !== 1) continue;
    const k = curvS[i];
    if (Math.abs(k) < 0.0045) continue;
    const side = k > 0 ? -1 : 1;
    const off = hw[i] + 6.4;
    const x = pts[i].x + nor[i].x * side * off;
    const z = pts[i].y + nor[i].y * side * off;
    const gY = groundAt ? groundAt(x, z) : 0;
    const rotY = -Math.atan2(tan[i].y, tan[i].x);
    spots.push({ x, y: gY, z, rotY, idx: i });
  }
  if (!spots.length) return new THREE.Group();

  const blocks = new THREE.InstancedMesh(
    new THREE.BoxGeometry(3.4, 1.15, 0.95),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.65, metalness: 0.05 }),
    spots.length
  );
  const posts = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.06, 0.07, 4.2, 6),
    new THREE.MeshStandardMaterial({ color: 0x525b68, roughness: 0.45, metalness: 0.65 }),
    spots.length
  );

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1);
  const up = new THREE.Vector3(0, 1, 0);
  const palette = [new THREE.Color(0xc81d25), new THREE.Color(0xf4f6f9), new THREE.Color(0x1d4e89)];

  for (let k = 0; k < spots.length; k++) {
    const sp = spots[k];
    q.setFromAxisAngle(up, sp.rotY);
    m.compose(v.set(sp.x, sp.y + 0.58, sp.z), q, s);
    blocks.setMatrixAt(k, m);
    blocks.setColorAt(k, palette[k % 3]);

    m.compose(v.set(sp.x, sp.y + 2.1, sp.z), q, s);
    posts.setMatrixAt(k, m);
  }
  blocks.instanceMatrix.needsUpdate = true;
  if (blocks.instanceColor) blocks.instanceColor.needsUpdate = true;
  posts.instanceMatrix.needsUpdate = true;
  blocks.castShadow = true;
  blocks.receiveShadow = true;
  blocks.frustumCulled = posts.frustumCulled = false;

  const group = new THREE.Group();
  group.add(blocks, posts);
  return group;
}

/* ================= 8. 高清赛事广告板（替换默认纯色方块） ================= */

function buildShanghaiSponsorBoards(THREE, pts, nor, tan, N, hw, curvS, groundAt) {
  const group = new THREE.Group();
  const styles = [
    { text: "SHANGHAI GP", bg: "#c81d25", fg: "#ffffff", stripe: "#f2c94c" },
    { text: "上汽国际赛车场", bg: "#f4f6fa", fg: "#13294b", stripe: "#c81d25" },
    { text: "PIRELLI", bg: "#f4c430", fg: "#c81d25", stripe: "#111318" },
    { text: "ARAMCO", bg: "#0f766e", fg: "#ffffff", stripe: "#38bdf8" },
    { text: "DHL", bg: "#facc15", fg: "#b91c1c", stripe: "#b91c1c" },
    { text: "ROLEX", bg: "#0c5a38", fg: "#f2c94c", stripe: "#f2c94c" },
  ];
  const sideMat = new THREE.MeshStandardMaterial({ color: 0x1e222a, roughness: 0.7 });
  const boardMats = styles.map(st => {
    const face = new THREE.MeshStandardMaterial({
      map: makeSponsorTexture(THREE, st),
      roughness: 0.55,
      metalness: 0.08,
    });
    return [sideMat, sideMat, sideMat, sideMat, face, face];
  });
  const boardGeo = new THREE.BoxGeometry(11.5, 1.05, 0.22);

  let k = 0;
  for (let i = 0; i < N; i += 3) {
    if (Math.abs(curvS[i]) > 1 / 280 || (i % 36 !== 0)) continue;
    const side = k % 2 === 0 ? 1 : -1;
    const off = hw[i] + 4.6;
    const wx = pts[i].x + nor[i].x * side * off;
    const wz = pts[i].y + nor[i].y * side * off;
    const wy = groundAt ? groundAt(wx, wz) : 0;

    const board = new THREE.Mesh(boardGeo, boardMats[k % boardMats.length]);
    board.position.set(wx, wy + 0.54, wz);
    board.rotation.y = -Math.atan2(tan[i].y, tan[i].x);
    board.castShadow = true;
    group.add(board);
    k++;
    if (k >= 44) break;
  }
  return group;
}

/* ================= 9. 重刹区 150m / 100m / 50m 刹车距离提示牌 ================= */

function buildBrakeMarkers(THREE, pts, nor, tan, hw, roadElev, indexAtDistance) {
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
    { s50: 3065, side: 1 },   // T11 弯前重刹
    { s50: 4685, side: -1 },  // T14 1.17km 大直道尾速重刹区
    { s50: 5095, side: 1 },   // T16 进主直道前刹车区
  ];

  for (const z of zones) {
    for (let k = 0; k < 3; k++) {
      const s = z.s50 - (2 - k) * 50;
      const i = indexAtDistance(s);
      const p = pts[i], n = nor[i], t = tan[i];
      const off = hw[i] + 3.1;
      const wx = p.x + n.x * z.side * off;
      const wz = p.y + n.y * z.side * off;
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

/* ================= 11. 江南阔叶园林乔木群（InstancedMesh） ================= */

function buildJiangnanBroadleafTrees(THREE, pts, N, nor, hw, groundAt, hash01) {
  const MAX = 320;
  const spots = [];

  for (let i = 0; i < N && spots.length < MAX; i += 4) {
    for (const side of [1, -1]) {
      if (spots.length >= MAX) break;
      const r = hash01(i, side * 31);
      if (r > 0.58) continue;
      const off = (hw[i] + 22 + hash01(i, side * 37) * 85) * side;
      const x = pts[i].x + nor[i].x * off + (hash01(i, side * 41) - 0.5) * 18;
      const z = pts[i].y + nor[i].y * off + (hash01(i, side * 43) - 0.5) * 18;

      // 避开人工湖（640, 845 半径 115m 内）
      if (Math.hypot(x - 640, z - 845) < 118) continue;
      // 避开主看台与维修区核心建筑区
      if (x > 460 && x < 900 && z > 900 && z < 1140) continue;

      // 严格避开任意赛道段 >= 18m
      let ok = true;
      for (let j = 0; j < N; j += 5) {
        const dx = pts[j].x - x, dz = pts[j].y - z;
        const minR = hw[j] + 15;
        if (dx * dx + dz * dz < minR * minR) { ok = false; break; }
      }
      if (!ok) continue;
      spots.push([x, z, r]);
    }
  }

  if (!spots.length) return new THREE.Group();

  const count = spots.length;
  const crown = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshLambertMaterial({ color: 0xffffff }),
    count
  );
  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.18, 0.28, 1, 6),
    new THREE.MeshLambertMaterial({ color: 0x5c4330 }),
    count
  );

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  // 江南春夏香樟/梧桐润泽绿调
  const greens = [
    new THREE.Color(0x2d6a36),
    new THREE.Color(0x3b7d3e),
    new THREE.Color(0x4a8a44),
    new THREE.Color(0x255a30),
  ];

  for (let k = 0; k < count; k++) {
    const [x, z, r] = spots[k];
    const gY = groundAt ? groundAt(x, z) : 0;
    const scaleR = 2.6 + r * 2.4;
    const trunkH = 2.2 + r * 1.8;
    q.setFromAxisAngle(up, r * Math.PI * 2);

    m.compose(p.set(x, gY + trunkH + scaleR * 0.65, z), q, s.set(scaleR, scaleR * 0.85, scaleR));
    crown.setMatrixAt(k, m);
    crown.setColorAt(k, greens[Math.floor(r * 4) % 4]);

    m.compose(p.set(x, gY + trunkH * 0.5, z), q, s.set(1, trunkH, 1));
    trunks.setMatrixAt(k, m);
  }
  crown.instanceMatrix.needsUpdate = true;
  if (crown.instanceColor) crown.instanceColor.needsUpdate = true;
  trunks.instanceMatrix.needsUpdate = true;
  crown.castShadow = trunks.castShadow = true;
  crown.frustumCulled = trunks.frustumCulled = false;

  const g = new THREE.Group();
  g.add(crown, trunks);
  return g;
}

/* ================= 12. 嘉定 / 上海远景城市天际线剪影 ================= */

function buildShanghaiDistantSkyline(THREE, groundAt, hash01) {
  const cx = 660, cz = 610;
  const count = 72;
  const towers = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.25 }),
    count
  );
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  // 大气透视低饱和灰蓝都市建筑群，自然融入远景地平线雾
  const palette = [
    new THREE.Color(0x8899ad),
    new THREE.Color(0x97a8bc),
    new THREE.Color(0x7c8ea3),
    new THREE.Color(0xa2b1c4),
  ];

  for (let k = 0; k < count; k++) {
    const r1 = hash01(k, 71);
    const r2 = hash01(k, 83);
    const r3 = hash01(k, 97);
    // 集中在东/南/北三侧远景（半径 1050m ~ 1550m），营造现代大都市郊区赛场空间感
    const ang = (k / count) * Math.PI * 2 + (r1 - 0.5) * 0.08;
    const dist = 1080 + r2 * 480;
    const x = cx + Math.cos(ang) * dist;
    const z = cz + Math.sin(ang) * dist;
    const gY = groundAt ? groundAt(x, z) : 0;

    const w = 18 + r1 * 28;
    const d = 18 + r3 * 26;
    const h = 38 + Math.pow(r2, 1.6) * 145; // 错落高层建筑群

    q.setFromAxisAngle(up, r3 * Math.PI);
    m.compose(v.set(x, gY + h * 0.5 - 1.5, z), q, s.set(w, h, d));
    towers.setMatrixAt(k, m);
    towers.setColorAt(k, palette[k % palette.length]);
  }
  towers.instanceMatrix.needsUpdate = true;
  if (towers.instanceColor) towers.instanceColor.needsUpdate = true;
  towers.frustumCulled = false;

  const g = new THREE.Group();
  g.add(towers);
  return g;
}

/* ================= 赛道导出配置与装饰入口 ================= */

export default {
  id: "shanghai",
  options: {
    cloudCover: 0.36,
    sunElevation: 30,     // 黄金下午斜阳：让白色膜结构顶棚、红色双翼连桥与人工湖呈现层次光影
    sunAzimuth: 52,
    customGrandstands: true,
    customPit: true,
    customTrees: true,    // 彻底关闭默认圆锥假树，使用真实江南阔叶园林乔木 + 灌木带
    customBoards: true,
    boardPalette: [0xc81d25, 0xf4f5f7, 0x1d4e89, 0xeeb932, 0x168065],
  },
  decorate(ctx) {
    if (!ctx || !ctx.THREE) return;
    const {
      THREE, group, pts, N, nor, tan, hw, kerbFlag, cumDist, curvS,
      roadElev, indexAtDistance, groundAt, quadSegmentsGeometry, hash01,
    } = ctx;

    // 共享高清程序化贴图（避免重复创建）
    const crowdTex = makeCrowdTexture(THREE);
    const winTex = makeWindowFacadeTexture(THREE, "#183658", true);

    // 1. 标志性主看台 A（三段大跨度弧形斜拉索白色膜顶 + 观众席 + VIP 包厢）
    group.add(buildMainGrandstandA(THREE, pts, nor, tan, hw, roadElev, indexAtDistance, crowdTex, winTex));

    // 2. 标志性“双翼”空中新闻中心与贵宾连桥（s=115m / 265m）+ 后直道天桥（s=4180m）
    group.add(buildShanghaiSkyBridge(THREE, pts, nor, tan, hw, roadElev, indexAtDistance, 115, true, winTex));
    group.add(buildShanghaiSkyBridge(THREE, pts, nor, tan, hw, roadElev, indexAtDistance, 265, true, winTex));
    group.add(buildShanghaiSkyBridge(THREE, pts, nor, tan, hw, roadElev, indexAtDistance, 4180, false, winTex));

    // 3. 现代化 F1 维修区大楼（10 车队车库）+ 赛事控制塔 + LED 电子排名塔
    group.add(buildShanghaiPitComplex(THREE, pts, nor, tan, hw, roadElev, indexAtDistance, winTex));

    // 4. 上赛特色围场人工湖 + 江南现代水榭车队生活区
    group.add(buildPaddockLakeAndPavilions(THREE, groundAt, winTex));

    // 5. 标志性荷叶形索膜结构副看台（T1-T2 螺线弯 & T14 末端发夹弯）
    group.add(buildLotusGrandstands(THREE, pts, nor, tan, hw, groundAt, indexAtDistance, crowdTex));

    // 6. 弯道外侧上海大奖赛彩绘铺装缓冲区
    if (quadSegmentsGeometry && kerbFlag && curvS) {
      group.add(buildRunoffAprons(THREE, pts, nor, N, hw, kerbFlag, curvS, cumDist, quadSegmentsGeometry, groundAt));
    }

    // 7. 弯道外侧红白蓝 TecPro 防撞墙 + 安全围网立柱
    if (kerbFlag && curvS) {
      group.add(buildTecProAndCatchFences(THREE, pts, nor, tan, N, hw, kerbFlag, curvS, groundAt));
    }

    // 8. 高清赛事广告板
    group.add(buildShanghaiSponsorBoards(THREE, pts, nor, tan, N, hw, curvS, groundAt));

    // 9. 重刹区 150m / 100m / 50m 距离提示牌
    group.add(buildBrakeMarkers(THREE, pts, nor, tan, hw, roadElev, indexAtDistance));

    // 10. 高杆泛光灯塔 + 发车区赛事彩旗阵
    group.add(buildFloodlightsAndFlags(THREE, pts, nor, tan, hw, groundAt, indexAtDistance));

    // 11. 真实江南多团阔叶园林乔木群（香樟/梧桐）+ 低矮景观灌木带（彻底替代默认圆锥树）
    const shanghaiExclude = (x, z) =>
      Math.hypot(x - 640, z - 845) < 120 ||
      (x > 460 && x < 910 && z > 900 && z < 1145);
    group.add(buildRealisticBroadleafPark(ctx, {
      offsetMin: 18,
      offsetSpan: 115,
      count: 420,
      rMin: 2.5,
      rSpan: 2.6,
      step: 3,
      keepProb: 0.62,
      margin: 15,
      palette: [0x2d6a36, 0x3b7d3e, 0x4b8c45, 0x24582f, 0x578f42],
      exclude: shanghaiExclude,
    }));
    group.add(buildLowShrubs(ctx, {
      offsetMin: 12,
      offsetSpan: 42,
      count: 220,
      step: 5,
      palette: [0x3b7434, 0x4f883e, 0x2f602b],
      exclude: shanghaiExclude,
    }));

    // 12. 嘉定 / 上海远景城市天际线剪影
    group.add(buildShanghaiDistantSkyline(THREE, groundAt, hash01));
  },
};
