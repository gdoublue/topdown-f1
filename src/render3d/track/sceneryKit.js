// 真实赛道写实 3D 景观共享组件库（零外部资源依赖，全程序化高清贴图 + GPU InstancedMesh）
// 供上海、斯帕、蒙扎、银石、红牛环等真实赛道组合调用，虚拟赛道（dragstrip / stadiumring）不受影响。

/* ================= 1. 程序化高清 Canvas 贴图 ================= */

export function makeBrakeMarkerTexture(THREE, label, accent = "#c81d25") {
  const cv = document.createElement("canvas");
  cv.width = 160; cv.height = 80;
  const c = cv.getContext("2d");
  c.fillStyle = "#12151b";
  c.fillRect(0, 0, 160, 80);
  c.strokeStyle = "#f4f6f9";
  c.lineWidth = 5;
  c.strokeRect(4, 4, 152, 72);
  c.fillStyle = accent;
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

export function makeCrowdTexture(THREE, seatPalette = ["#c8232c", "#1d4e89", "#e5e8ee"]) {
  const cv = document.createElement("canvas");
  cv.width = 512; cv.height = 256;
  const c = cv.getContext("2d");
  c.fillStyle = "#3a404c";
  c.fillRect(0, 0, 512, 256);

  const clothes = [
    "#e11d25", "#f8fafc", "#1e3a8a", "#facc15", "#0f172a",
    "#0ea5e9", "#fb923c", "#cbd5e1", "#16a34a", "#dc2626",
  ];
  let seed = 4219 + seatPalette.length * 131;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const rows = 16;
  const rowH = 256 / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    c.fillStyle = "rgba(12,15,20,0.45)";
    c.fillRect(0, y, 512, 3);
    c.fillStyle = seatPalette[Math.floor(r / 3) % seatPalette.length];
    c.globalAlpha = 0.75;
    c.fillRect(0, y + 3, 512, rowH - 4);
    c.globalAlpha = 1.0;

    for (let ax = 64; ax < 512; ax += 128) {
      c.fillStyle = "#565e6d";
      c.fillRect(ax - 4, y, 8, rowH);
    }
    for (let x = 4; x < 508; x += 6) {
      if ((x % 128) > 58 && (x % 128) < 70) continue;
      if (rnd() > 0.74) continue;
      c.fillStyle = clothes[Math.floor(rnd() * clothes.length)];
      c.fillRect(x, y + 5 + rnd() * 2, 4, rowH - 7);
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

export function makeWindowFacadeTexture(THREE, tint = "#173252", warmGlow = true) {
  const cv = document.createElement("canvas");
  cv.width = 256; cv.height = 128;
  const c = cv.getContext("2d");
  const grad = c.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, tint);
  grad.addColorStop(0.55, "#244c76");
  grad.addColorStop(1, "#0f2036");
  c.fillStyle = grad;
  c.fillRect(0, 0, 256, 128);

  c.fillStyle = "rgba(255,255,255,0.08)";
  for (let i = -64; i < 320; i += 44) {
    c.beginPath();
    c.moveTo(i, 0); c.lineTo(i + 20, 0);
    c.lineTo(i - 28, 128); c.lineTo(i - 48, 128);
    c.closePath();
    c.fill();
  }
  if (warmGlow) {
    for (let x = 8; x < 248; x += 32) {
      if ((x * 7) % 5 < 3) {
        c.fillStyle = "rgba(255, 224, 168, 0.22)";
        c.fillRect(x + 2, 20, 26, 86);
      }
    }
  }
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

export function makeBannerTexture(THREE, title, subtitle, bg = "#b81d24", accent = "#f2c94c", fg = "#ffffff") {
  const cv = document.createElement("canvas");
  cv.width = 1024; cv.height = 160;
  const c = cv.getContext("2d");
  c.fillStyle = bg;
  c.fillRect(0, 0, 1024, 160);

  c.fillStyle = accent;
  c.fillRect(0, 0, 1024, 10);
  c.fillRect(0, 150, 1024, 10);
  for (const sx of [34, 54, 944, 964]) {
    c.beginPath();
    c.moveTo(sx, 18); c.lineTo(sx + 14, 18);
    c.lineTo(sx + 2, 142); c.lineTo(sx - 12, 142);
    c.closePath();
    c.fill();
  }

  c.fillStyle = fg;
  c.font = "900 48px system-ui, -apple-system, sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(title, 512, 64);

  c.fillStyle = fg;
  c.globalAlpha = 0.86;
  c.font = "700 25px system-ui, -apple-system, sans-serif";
  c.fillText(subtitle, 512, 118);
  c.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeSponsorTexture(THREE, cfg) {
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
  c.font = "900 42px system-ui, -apple-system, sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(cfg.text, 256, 50);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeLeaderboardTexture(THREE, gpTitle = "GRAND PRIX", headerBg = "#c81d25") {
  const cv = document.createElement("canvas");
  cv.width = 256; cv.height = 640;
  const c = cv.getContext("2d");
  c.fillStyle = "#0b0e14";
  c.fillRect(0, 0, 256, 640);

  c.fillStyle = headerBg;
  c.fillRect(0, 0, 256, 74);
  c.fillStyle = "#ffffff";
  c.font = "900 26px system-ui, sans-serif";
  c.textAlign = "center";
  c.fillText(gpTitle, 128, 34);
  c.font = "700 17px system-ui, sans-serif";
  c.fillStyle = "#ffd166";
  c.fillText("LIVE TIMING", 128, 60);

  const rows = [
    ["1", "VER", "#3671c6", "1:18.4"],
    ["2", "LEC", "#e8002d", "+0.14"],
    ["3", "NOR", "#ff8000", "+0.29"],
    ["4", "HAM", "#27f4d2", "+0.46"],
    ["5", "PIA", "#ff8000", "+0.68"],
    ["6", "RUS", "#27f4d2", "+0.82"],
    ["7", "SAI", "#e8002d", "+1.05"],
    ["8", "ALO", "#229971", "+1.24"],
    ["9", "ZHO", "#52e252", "+1.41"],
    ["10", "PER", "#3671c6", "+1.59"],
  ];

  rows.forEach(([pos, code, col, gap], idx) => {
    const y = 86 + idx * 54;
    c.fillStyle = idx % 2 === 0 ? "#141923" : "#10141c";
    c.fillRect(8, y, 240, 48);
    c.fillStyle = col;
    c.fillRect(46, y + 6, 7, 36);
    c.fillStyle = idx < 3 ? "#ffd166" : "#e2e8f0";
    c.font = "900 22px system-ui, sans-serif";
    c.textAlign = "center";
    c.fillText(pos, 26, y + 32);
    c.fillStyle = "#ffffff";
    c.font = "800 23px system-ui, sans-serif";
    c.textAlign = "left";
    c.fillText(code, 62, y + 32);
    c.fillStyle = "#94a3b8";
    c.font = "600 18px monospace";
    c.textAlign = "right";
    c.fillText(gap, 240, y + 31);
  });

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeGravelTexture(THREE, baseColor = "#c4b69c") {
  const cv = document.createElement("canvas");
  cv.width = 256; cv.height = 256;
  const c = cv.getContext("2d");
  c.fillStyle = baseColor;
  c.fillRect(0, 0, 256, 256);

  // FIA 沙砾缓冲区特有的平行耙痕条纹
  for (let y = 0; y < 256; y += 8) {
    c.fillStyle = y % 16 === 0 ? "rgba(0,0,0,0.09)" : "rgba(255,255,255,0.06)";
    c.fillRect(0, y, 256, 3);
  }
  // 细密鹅卵石颗粒噪点
  let seed = 8821;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 3600; i++) {
    const x = rnd() * 256, y = rnd() * 256;
    const v = rnd();
    c.fillStyle = v > 0.6 ? "rgba(255,248,236,0.28)" : (v < 0.3 ? "rgba(62,54,44,0.26)" : "rgba(135,122,102,0.22)");
    c.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* ================= 2. 真实生态植被生成器（彻底替代单圆锥默认假树） ================= */

function isClearOfTrack(x, z, pts, hw, N, margin = 15, stride = 4) {
  for (let j = 0; j < N; j += stride) {
    const dx = pts[j].x - x, dz = pts[j].y - z;
    const minR = (hw[j] || 7) + margin;
    if (dx * dx + dz * dz < minR * minR) return false;
  }
  return true;
}

/**
 * 真实三层叠塔式欧洲云杉 / 阿尔卑斯冷杉针叶林（InstancedMesh，4 draw calls）
 * 用于：斯帕阿登森林、红牛环施蒂利亚山林
 */
export function buildRealisticSpruceForest(ctx, cfg) {
  const { THREE, pts, N, nor, hw, groundAt, hash01 } = ctx;
  const {
    offsetMin = 24,
    offsetSpan = 140,
    count = 650,
    hMin = 8,
    hSpan = 10,
    step = 2,
    keepProb = 0.72,
    margin = 14,
    palette = [0x1f4526, 0x28542e, 0x183820, 0x315f35, 0x224b29],
    exclude = null,
    seedShift = 0,
  } = cfg;

  const spots = [];
  for (let i = 0; i < N && spots.length < count; i += step) {
    for (const side of [1, -1]) {
      if (spots.length >= count) break;
      const r = hash01(i + seedShift, side * 13);
      if (r > keepProb) continue;
      const off = ((hw[i] || 7) + offsetMin + hash01(i + seedShift, side * 17) * offsetSpan) * side;
      const jx = (hash01(i + seedShift, side * 19) - 0.5) * 24;
      const jz = (hash01(i + seedShift, side * 23) - 0.5) * 24;
      const x = pts[i].x + nor[i].x * off + jx;
      const z = pts[i].y + nor[i].y * off + jz;
      if (exclude && exclude(x, z)) continue;
      if (!isClearOfTrack(x, z, pts, hw, N, margin, 4)) continue;
      const th = hMin + hash01(i + seedShift, side * 29) * hSpan;
      spots.push([x, z, r, th]);
    }
  }
  if (!spots.length) return new THREE.Group();

  const n = spots.length;
  const coneGeo = new THREE.ConeGeometry(1, 1, 7);
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const tier1 = new THREE.InstancedMesh(coneGeo, mat, n);
  const tier2 = new THREE.InstancedMesh(coneGeo, mat, n);
  const tier3 = new THREE.InstancedMesh(coneGeo, mat, n);
  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.18, 0.34, 1, 6),
    new THREE.MeshLambertMaterial({ color: 0x4c3522 }),
    n
  );

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const colors = palette.map(c => new THREE.Color(c));
  const darkTint = new THREE.Color();

  for (let k = 0; k < n; k++) {
    const [x, z, r, th] = spots[k];
    const gY = groundAt ? groundAt(x, z) : 0;
    const baseW = th * (0.26 + r * 0.08);
    const trunkH = th * 0.24;
    const col = colors[Math.floor(r * colors.length) % colors.length];
    q.setFromAxisAngle(up, r * Math.PI * 2);

    // 树干
    m.compose(v.set(x, gY + trunkH * 0.5 - 0.2, z), q, s.set(1, trunkH + 0.4, 1));
    trunks.setMatrixAt(k, m);

    // 下层宽冠（略暗）
    m.compose(v.set(x, gY + trunkH + th * 0.22, z), q, s.set(baseW * 1.05, th * 0.44, baseW * 1.05));
    tier1.setMatrixAt(k, m);
    darkTint.copy(col).multiplyScalar(0.86);
    tier1.setColorAt(k, darkTint);

    // 中层冠
    q.setFromAxisAngle(up, r * Math.PI * 2 + 0.6);
    m.compose(v.set(x, gY + trunkH + th * 0.46, z), q, s.set(baseW * 0.80, th * 0.38, baseW * 0.80));
    tier2.setMatrixAt(k, m);
    tier2.setColorAt(k, col);

    // 顶层尖冠（向阳略亮）
    q.setFromAxisAngle(up, r * Math.PI * 2 + 1.3);
    m.compose(v.set(x, gY + trunkH + th * 0.68, z), q, s.set(baseW * 0.50, th * 0.32, baseW * 0.50));
    tier3.setMatrixAt(k, m);
    darkTint.copy(col).multiplyScalar(1.12);
    tier3.setColorAt(k, darkTint);
  }

  for (const im of [tier1, tier2, tier3, trunks]) {
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.castShadow = true;
    im.frustumCulled = false;
  }
  const g = new THREE.Group();
  g.add(tier1, tier2, tier3, trunks);
  return g;
}

/**
 * 真实多球团有机树冠阔叶乔木（橡树 / 梧桐 / 香樟 / 山毛榉，每棵树 3 团交错树冠 + 树干）
 * 用于：上海江南园林、蒙扎皇家公园古树林、银石英伦橡树簇
 */
export function buildRealisticBroadleafPark(ctx, cfg) {
  const { THREE, pts, N, nor, hw, groundAt, hash01 } = ctx;
  const {
    offsetMin = 20,
    offsetSpan = 100,
    count = 360,
    rMin = 2.6,
    rSpan = 2.8,
    step = 3,
    keepProb = 0.60,
    margin = 14,
    palette = [0x2d6a36, 0x3b7d3e, 0x498944, 0x255a30, 0x568e42],
    exclude = null,
    seedShift = 0,
  } = cfg;

  const spots = [];
  for (let i = 0; i < N && spots.length < count; i += step) {
    for (const side of [1, -1]) {
      if (spots.length >= count) break;
      const r = hash01(i + seedShift, side * 31);
      if (r > keepProb) continue;
      const off = ((hw[i] || 7) + offsetMin + hash01(i + seedShift, side * 37) * offsetSpan) * side;
      const jx = (hash01(i + seedShift, side * 41) - 0.5) * 20;
      const jz = (hash01(i + seedShift, side * 43) - 0.5) * 20;
      const x = pts[i].x + nor[i].x * off + jx;
      const z = pts[i].y + nor[i].y * off + jz;
      if (exclude && exclude(x, z)) continue;
      if (!isClearOfTrack(x, z, pts, hw, N, margin, 4)) continue;
      spots.push([x, z, r, hash01(i + seedShift, side * 47)]);
    }
  }
  if (!spots.length) return new THREE.Group();

  const n = spots.length;
  const icoGeo = new THREE.IcosahedronGeometry(1, 1);
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const cMain = new THREE.InstancedMesh(icoGeo, mat, n);
  const cSubA = new THREE.InstancedMesh(icoGeo, mat, n);
  const cSubB = new THREE.InstancedMesh(icoGeo, mat, n);
  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.20, 0.36, 1, 6),
    new THREE.MeshLambertMaterial({ color: 0x58402d }),
    n
  );

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const colors = palette.map(c => new THREE.Color(c));
  const tmpC = new THREE.Color();

  for (let k = 0; k < n; k++) {
    const [x, z, r, r2] = spots[k];
    const gY = groundAt ? groundAt(x, z) : 0;
    const rad = rMin + r * rSpan;
    const trunkH = 2.4 + r2 * 2.6;
    const ang = r * Math.PI * 2;
    const col = colors[Math.floor(r * colors.length) % colors.length];

    q.setFromAxisAngle(up, ang);
    m.compose(v.set(x, gY + trunkH * 0.5 - 0.2, z), q, s.set(1, trunkH + 0.5, 1));
    trunks.setMatrixAt(k, m);

    // 主冠
    m.compose(v.set(x, gY + trunkH + rad * 0.72, z), q, s.set(rad, rad * 0.80, rad));
    cMain.setMatrixAt(k, m);
    cMain.setColorAt(k, col);

    // 偏心侧冠 A（塑造自然非对称树冠）
    const oxA = Math.cos(ang) * rad * 0.48, ozA = Math.sin(ang) * rad * 0.48;
    q.setFromAxisAngle(up, ang + 1.1);
    m.compose(v.set(x + oxA, gY + trunkH + rad * 0.52, z + ozA), q, s.set(rad * 0.74, rad * 0.64, rad * 0.74));
    cSubA.setMatrixAt(k, m);
    tmpC.copy(col).multiplyScalar(0.90);
    cSubA.setColorAt(k, tmpC);

    // 偏心侧冠 B
    const oxB = Math.cos(ang + 2.3) * rad * 0.44, ozB = Math.sin(ang + 2.3) * rad * 0.44;
    q.setFromAxisAngle(up, ang + 2.4);
    m.compose(v.set(x + oxB, gY + trunkH + rad * 0.62, z + ozB), q, s.set(rad * 0.68, rad * 0.60, rad * 0.68));
    cSubB.setMatrixAt(k, m);
    tmpC.copy(col).multiplyScalar(1.08);
    cSubB.setColorAt(k, tmpC);
  }

  for (const im of [cMain, cSubA, cSubB, trunks]) {
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.castShadow = true;
    im.frustumCulled = false;
  }
  const g = new THREE.Group();
  g.add(cMain, cSubA, cSubB, trunks);
  return g;
}

/**
 * 意大利地中海细高柏树群（纺锤形轮廓）——蒙扎皇家公园特色
 */
export function buildMediterraneanCypresses(ctx, cfg) {
  const { THREE, pts, N, nor, hw, groundAt, hash01 } = ctx;
  const { offsetMin = 18, offsetSpan = 55, count = 140, step = 6, exclude = null } = cfg;
  const spots = [];
  for (let i = 0; i < N && spots.length < count; i += step) {
    for (const side of [1, -1]) {
      if (spots.length >= count) break;
      const r = hash01(i, side * 59);
      if (r > 0.45) continue;
      const off = ((hw[i] || 7) + offsetMin + hash01(i, side * 61) * offsetSpan) * side;
      const x = pts[i].x + nor[i].x * off + (hash01(i, side * 67) - 0.5) * 10;
      const z = pts[i].y + nor[i].y * off + (hash01(i, side * 71) - 0.5) * 10;
      if (exclude && exclude(x, z)) continue;
      if (!isClearOfTrack(x, z, pts, hw, N, 13, 4)) continue;
      spots.push([x, z, r]);
    }
  }
  if (!spots.length) return new THREE.Group();

  const n = spots.length;
  const body = new THREE.InstancedMesh(
    new THREE.ConeGeometry(1, 1, 7),
    new THREE.MeshLambertMaterial({ color: 0xffffff }),
    n
  );
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const cols = [new THREE.Color(0x234a2b), new THREE.Color(0x2c5732), new THREE.Color(0x1d3f24)];

  for (let k = 0; k < n; k++) {
    const [x, z, r] = spots[k];
    const gY = groundAt ? groundAt(x, z) : 0;
    const h = 9.5 + r * 6.5;
    const w = 1.05 + r * 0.45;
    q.setFromAxisAngle(up, r * Math.PI * 2);
    m.compose(v.set(x, gY + h * 0.52, z), q, s.set(w, h, w));
    body.setMatrixAt(k, m);
    body.setColorAt(k, cols[k % cols.length]);
  }
  body.instanceMatrix.needsUpdate = true;
  if (body.instanceColor) body.instanceColor.needsUpdate = true;
  body.castShadow = true;
  body.frustumCulled = false;

  const g = new THREE.Group();
  g.add(body);
  return g;
}

/**
 * 低矮灌木丛 / 英伦树篱点缀（增加近地植被层次感）
 */
export function buildLowShrubs(ctx, cfg) {
  const { THREE, pts, N, nor, hw, groundAt, hash01 } = ctx;
  const {
    offsetMin = 12,
    offsetSpan = 38,
    count = 220,
    step = 5,
    palette = [0x3b6e32, 0x4b7d39, 0x2f5e2c],
    exclude = null,
  } = cfg;
  const spots = [];
  for (let i = 0; i < N && spots.length < count; i += step) {
    for (const side of [1, -1]) {
      if (spots.length >= count) break;
      const r = hash01(i, side * 89);
      if (r > 0.5) continue;
      const off = ((hw[i] || 7) + offsetMin + hash01(i, side * 97) * offsetSpan) * side;
      const x = pts[i].x + nor[i].x * off;
      const z = pts[i].y + nor[i].y * off;
      if (exclude && exclude(x, z)) continue;
      if (!isClearOfTrack(x, z, pts, hw, N, 10, 4)) continue;
      spots.push([x, z, r]);
    }
  }
  if (!spots.length) return new THREE.Group();

  const bushes = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshLambertMaterial({ color: 0xffffff }),
    spots.length
  );
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const cols = palette.map(c => new THREE.Color(c));

  for (let k = 0; k < spots.length; k++) {
    const [x, z, r] = spots[k];
    const gY = groundAt ? groundAt(x, z) : 0;
    const rad = 1.2 + r * 1.4;
    q.setFromAxisAngle(up, r * Math.PI * 2);
    m.compose(v.set(x, gY + rad * 0.35, z), q, s.set(rad * 1.35, rad * 0.62, rad * 1.15));
    bushes.setMatrixAt(k, m);
    bushes.setColorAt(k, cols[k % cols.length]);
  }
  bushes.instanceMatrix.needsUpdate = true;
  if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;
  bushes.frustumCulled = false;

  const g = new THREE.Group();
  g.add(bushes);
  return g;
}

/* ================= 3. 真实 FIA 赛道基础设施组件 ================= */

/** 弯道外侧 FIA 沙砾缓冲区（Gravel Traps） */
export function buildGravelTraps(ctx, baseColor = "#c8ba9f", width = 6.2) {
  const { THREE, N, hw, kerbFlag, curvS, quadSegmentsGeometry, groundAt } = ctx;
  if (!quadSegmentsGeometry || !kerbFlag || !curvS) return new THREE.Group();
  const group = new THREE.Group();
  const tex = makeGravelTexture(THREE, baseColor);
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.94,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });

  for (const side of [1, -1]) {
    const segPairs = [];
    for (let i = 0; i < N; i++) {
      if (kerbFlag[i] !== 1) continue;
      if (side * curvS[i] > -0.0032) continue;
      segPairs.push([i, (i + 1) % N]);
    }
    if (!segPairs.length) continue;
    const geo = quadSegmentsGeometry(
      segPairs,
      i => side * (hw[i] + 1.55 + width),
      i => side * (hw[i] + 1.55),
      0.048,
      null,
      10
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

/** 弯道外侧 TecPro 防撞墙 + 安全围网立柱 */
export function buildTecProAndCatchFences(ctx, hexPalette = [0xc81d25, 0xf4f6f9, 0x1d4e89], extraOff = 6.8) {
  const { THREE, pts, nor, tan, N, hw, kerbFlag, curvS, groundAt } = ctx;
  const spots = [];
  for (let i = 0; i < N; i += 2) {
    if (kerbFlag[i] !== 1) continue;
    const k = curvS[i];
    if (Math.abs(k) < 0.0045) continue;
    const side = k > 0 ? -1 : 1;
    const off = hw[i] + extraOff;
    const x = pts[i].x + nor[i].x * side * off;
    const z = pts[i].y + nor[i].y * side * off;
    const gY = groundAt ? groundAt(x, z) : 0;
    spots.push({ x, y: gY, z, rotY: -Math.atan2(tan[i].y, tan[i].x) });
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
  const palette = hexPalette.map(c => new THREE.Color(c));

  for (let k = 0; k < spots.length; k++) {
    const sp = spots[k];
    q.setFromAxisAngle(up, sp.rotY);
    m.compose(v.set(sp.x, sp.y + 0.58, sp.z), q, s);
    blocks.setMatrixAt(k, m);
    blocks.setColorAt(k, palette[k % palette.length]);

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

/** 高清赛事广告板 */
export function buildTrackSponsorBoards(ctx, styles) {
  const { THREE, pts, nor, tan, N, hw, curvS, groundAt } = ctx;
  const group = new THREE.Group();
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
    if (Math.abs(curvS[i]) > 1 / 280 || (i % 39 !== 0)) continue;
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
    if (k >= 42) break;
  }
  return group;
}

/** 重刹区 150 / 100 / 50 刹车距离提示牌 */
export function buildTrackBrakeMarkers(ctx, zones, accent = "#c81d25") {
  const { THREE, pts, nor, tan, hw, roadElev, indexAtDistance } = ctx;
  const group = new THREE.Group();
  const labels = ["150", "100", "50"];
  const mats = labels.map(l => new THREE.MeshStandardMaterial({
    map: makeBrakeMarkerTexture(THREE, l, accent),
    roughness: 0.55,
    metalness: 0.05,
  }));
  const postMat = new THREE.MeshStandardMaterial({ color: 0x30343d, roughness: 0.65, metalness: 0.4 });
  const boardGeo = new THREE.BoxGeometry(0.10, 0.90, 1.65);
  const postGeo = new THREE.CylinderGeometry(0.045, 0.05, 1.25, 6);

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

/** 跨赛道广告天桥 */
export function buildTrackOverpassBridge(ctx, sPos, cfg) {
  const { THREE, pts, nor, hw, roadElev, indexAtDistance } = ctx;
  const i = indexAtDistance(sPos);
  const p = pts[i], n = nor[i];
  const baseY = roadElev(i, 0);
  const span = hw[i] + 9.5;
  const {
    title = "GRAND PRIX",
    subtitle = "FIA FORMULA 1",
    bg = "#13294b",
    accent = "#e11d25",
    fg = "#ffffff",
    pillarColor = 0x303642,
    deckColor = 0xdfe4ec,
  } = cfg;

  const group = new THREE.Group();
  const pillarMat = new THREE.MeshStandardMaterial({ color: pillarColor, roughness: 0.5, metalness: 0.45 });
  const deckMat = new THREE.MeshStandardMaterial({ color: deckColor, roughness: 0.4, metalness: 0.35 });

  for (const side of [1, -1]) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(1.8, 12.5, 2.2), pillarMat);
    col.position.set(side * span, 5.8, 0);
    col.castShadow = true;
    group.add(col);
  }
  const deckW = span * 2 + 2.6;
  const deck = new THREE.Mesh(new THREE.BoxGeometry(deckW, 2.7, 3.2), deckMat);
  deck.position.set(0, 10.6, 0);
  deck.castShadow = true;
  group.add(deck);

  const bTex = makeBannerTexture(THREE, title, subtitle, bg, accent, fg);
  const bMat = new THREE.MeshStandardMaterial({ map: bTex, roughness: 0.42, metalness: 0.12 });
  for (const zSign of [1, -1]) {
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(deckW - 2.4, 2.3), bMat);
    plane.position.set(0, 10.6, zSign * 1.66);
    if (zSign < 0) plane.rotation.y = Math.PI;
    group.add(plane);
  }

  group.position.set(p.x, baseY, p.y);
  group.rotation.y = Math.atan2(-n.y, n.x);
  return group;
}

/** 现代 F1 维修区大楼 + 赛事控制塔 + LED 电子排名塔 */
export function buildCircuitPitComplex(ctx, cfg) {
  const { THREE, pts, nor, tan, hw, roadElev, indexAtDistance } = ctx;
  const {
    pitSide = 1,             // +1 沿 +nor，-1 沿 -nor
    sCenter = 35,
    sScore = -40,
    gpTitle = "GRAND PRIX",
    bodyColor = 0xd8dee6,
    roofColor = 0x1e242e,
    accentColor = 0xc81d25,
    headerBg = "#c81d25",
    podiumOverhang = false,  // 蒙扎标志性伸出赛道上方的悬挑领奖台
    wingRoof = false,        // 银石标志性折线飞翼屋顶
  } = cfg;

  const group = new THREE.Group();
  const winTex = makeWindowFacadeTexture(THREE, "#183658", true);
  const pitMid = indexAtDistance(sCenter);
  const p = pts[pitMid], n = nor[pitMid], t = tan[pitMid];
  const baseY = roadElev(pitMid, pitSide * (hw[pitMid] + 4.2));

  const complex = new THREE.Group();
  const len = 136;

  const wallMat = new THREE.MeshStandardMaterial({ color: 0xe2e6ec, roughness: 0.78 });
  const darkMat = new THREE.MeshStandardMaterial({ color: roofColor, roughness: 0.58, metalness: 0.32 });
  const bodyMat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.45, metalness: 0.32 });
  const accentMat = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.40, metalness: 0.25 });
  const glassMat = new THREE.MeshStandardMaterial({ map: winTex, roughness: 0.16, metalness: 0.65 });

  // 局部坐标：+x 沿赛道切线，z = pitSide * dist 指向维修区纵深
  const d = pitSide;

  // 维修区护墙 + 指挥台
  const pitWall = new THREE.Mesh(new THREE.BoxGeometry(len, 1.15, 0.45), wallMat);
  pitWall.position.set(0, 0.58, 0);
  pitWall.castShadow = true;
  complex.add(pitWall);

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(len, 0.18, 0.48), accentMat);
  stripe.position.set(0, 1.08, 0);
  complex.add(stripe);

  for (const px of [-34, 0, 34]) {
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.18, 2.2), darkMat);
    canopy.position.set(px, 3.05, d * 1.4);
    complex.add(canopy);
    const desk = new THREE.Mesh(new THREE.BoxGeometry(8.0, 1.2, 1.3), darkMat);
    desk.position.set(px, 0.62, d * 1.2);
    complex.add(desk);
  }

  // 维修区沥青通道
  const apron = new THREE.Mesh(
    new THREE.BoxGeometry(len + 10, 0.12, 11.5),
    new THREE.MeshStandardMaterial({ color: 0x323741, roughness: 0.85 })
  );
  apron.position.set(0, 0.04, d * 6.0);
  apron.receiveShadow = true;
  complex.add(apron);

  // 维修区主楼
  const bldZ = d * 17.5;
  const bldLen = 126;
  const body = new THREE.Mesh(new THREE.BoxGeometry(bldLen, 10.2, 13.5), bodyMat);
  body.position.set(0, 5.1, bldZ);
  body.castShadow = true;
  body.receiveShadow = true;
  complex.add(body);

  // 10 间车队车库
  const teamColors = [
    0x1e3a8a, 0xdc2626, 0x0ea5e9, 0xf97316, 0x15803d,
    0x2563eb, 0x22c55e, 0x64748b, 0xb91c1c, 0x0284c7,
  ];
  const bayW = bldLen / 10;
  const bayDark = new THREE.MeshStandardMaterial({ color: 0x101319, roughness: 0.9 });
  const bayLightMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xdbeafe, emissiveIntensity: 0.8 });

  for (let k = 0; k < 10; k++) {
    const bx = -bldLen * 0.5 + (k + 0.5) * bayW;
    const recess = new THREE.Mesh(new THREE.BoxGeometry(bayW - 2.0, 3.5, 0.6), bayDark);
    recess.position.set(bx, 1.8, bldZ - d * 6.6);
    complex.add(recess);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(bayW - 3.0, 0.22, 0.3), bayLightMat);
    lamp.position.set(bx, 3.45, bldZ - d * 6.8);
    complex.add(lamp);
    const header = new THREE.Mesh(
      new THREE.BoxGeometry(bayW - 0.8, 0.85, 0.45),
      new THREE.MeshStandardMaterial({ color: teamColors[k], roughness: 0.45 })
    );
    header.position.set(bx, 4.15, bldZ - d * 6.85);
    complex.add(header);
  }

  // 二层玻璃观赛幕墙
  const glass = new THREE.Mesh(new THREE.BoxGeometry(bldLen - 2.0, 3.5, 0.4), glassMat);
  glass.position.set(0, 7.4, bldZ - d * 6.82);
  complex.add(glass);

  // 屋顶造型
  if (wingRoof) {
    // 银石标志性折线飞翼屋顶（The Wing）
    for (let w = 0; w < 3; w++) {
      const seg = new THREE.Mesh(new THREE.BoxGeometry(bldLen / 3 + 4, 0.7, 21), bodyMat);
      seg.position.set((w - 1) * (bldLen / 3), 11.4 + (w === 1 ? 1.8 : 0), bldZ - d * 1.4);
      seg.rotation.z = w === 0 ? 0.09 : (w === 2 ? -0.09 : 0);
      seg.castShadow = true;
      complex.add(seg);
    }
    const trim = new THREE.Mesh(new THREE.BoxGeometry(bldLen + 8, 0.45, 0.5), accentMat);
    trim.position.set(0, 10.6, bldZ - d * 11.8);
    complex.add(trim);
  } else {
    const roof = new THREE.Mesh(new THREE.BoxGeometry(bldLen + 5, 0.65, 18.5), darkMat);
    roof.position.set(0, 10.5, bldZ - d * 1.0);
    roof.castShadow = true;
    complex.add(roof);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(bldLen + 5.2, 0.35, 0.4), accentMat);
    trim.position.set(0, 10.6, bldZ - d * 10.3);
    complex.add(trim);
  }

  // 蒙扎标志性伸出赛道上方的悬挑领奖台
  if (podiumOverhang) {
    const podArm = new THREE.Mesh(new THREE.BoxGeometry(10.5, 1.1, 14.0), bodyMat);
    podArm.position.set(-18, 8.8, d * 5.2);
    podArm.castShadow = true;
    complex.add(podArm);
    const podDeck = new THREE.Mesh(new THREE.BoxGeometry(11.0, 0.5, 6.2), accentMat);
    podDeck.position.set(-18, 9.5, -d * 1.6);
    complex.add(podDeck);
  }

  // 赛事控制塔
  const towerX = -42;
  const towerCore = new THREE.Mesh(new THREE.BoxGeometry(8.0, 20.5, 8.0), bodyMat);
  towerCore.position.set(towerX, 10.25, bldZ - d * 2.0);
  towerCore.castShadow = true;
  complex.add(towerCore);

  const ctrlRoom = new THREE.Mesh(new THREE.BoxGeometry(11.2, 4.2, 10.6), glassMat);
  ctrlRoom.position.set(towerX, 19.2, bldZ - d * 3.0);
  complex.add(ctrlRoom);

  const ctrlRoof = new THREE.Mesh(new THREE.BoxGeometry(12.4, 0.55, 11.8), accentMat);
  ctrlRoof.position.set(towerX, 21.6, bldZ - d * 3.0);
  complex.add(ctrlRoof);

  const off = pitSide * (hw[pitMid] + 4.2);
  complex.position.set(p.x + n.x * off, baseY, p.y + n.y * off);
  complex.rotation.y = -Math.atan2(t.y, t.x);
  group.add(complex);

  // LED 电子排名塔
  const iScore = indexAtDistance(sScore);
  const pS = pts[iScore], nS = nor[iScore], tS = tan[iScore];
  const sOff = pitSide * (hw[iScore] + 9.2);
  const scoreGroup = new THREE.Group();
  const baseCol = new THREE.Mesh(new THREE.BoxGeometry(2.5, 4.2, 2.5), darkMat);
  baseCol.position.y = 2.1;
  scoreGroup.add(baseCol);

  const lbTex = makeLeaderboardTexture(THREE, gpTitle, headerBg);
  const lbMat = new THREE.MeshStandardMaterial({
    map: lbTex,
    emissive: 0xffffff,
    emissiveMap: lbTex,
    emissiveIntensity: 0.40,
    roughness: 0.28,
  });
  const screen = new THREE.Mesh(new THREE.BoxGeometry(3.1, 13.0, 3.1), [lbMat, lbMat, darkMat, darkMat, lbMat, lbMat]);
  screen.position.y = 10.8;
  screen.castShadow = true;
  scoreGroup.add(screen);

  const crown = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.75, 3.5), accentMat);
  crown.position.y = 17.6;
  scoreGroup.add(crown);

  scoreGroup.position.set(pS.x + nS.x * sOff, roadElev(iScore, sOff), pS.y + nS.y * sOff);
  scoreGroup.rotation.y = -Math.atan2(tS.y, tS.x) + Math.PI * 0.25;
  group.add(scoreGroup);

  return group;
}

/** 写实带顶棚观众看台（支持任意弯角与直道部署） */
export function buildCircuitGrandstands(ctx, specs, theme = {}) {
  const { THREE, pts, nor, tan, hw, groundAt, indexAtDistance } = ctx;
  const {
    seatPalette = ["#c8232c", "#1d4e89", "#e5e8ee"],
    roofColor = 0xe8edf4,
    accentColor = 0xc81d25,
    wallColor = 0xadb5c0,
  } = theme;

  const group = new THREE.Group();
  const crowdTex = makeCrowdTexture(THREE, seatPalette);
  const crowdMat = new THREE.MeshStandardMaterial({ map: crowdTex, roughness: 0.82 });
  const roofMat = new THREE.MeshStandardMaterial({ color: roofColor, roughness: 0.42, metalness: 0.2 });
  const wallMat = new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.84 });
  const accentMat = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.45, metalness: 0.2 });

  for (const sp of specs) {
    const i = indexAtDistance(sp.s);
    const p = pts[i], n = nor[i], t = tan[i];
    const side = sp.side; // +1 or -1 along nor
    const off = hw[i] + (sp.off ?? 24);
    const x = p.x + n.x * side * off;
    const z = p.y + n.y * side * off;
    const gY = groundAt ? groundAt(x, z) : 0;
    const L = sp.len ?? 56;
    const d = side; // +d 远离赛道，-d 朝向赛道

    const stand = new THREE.Group();

    const base = new THREE.Mesh(new THREE.BoxGeometry(L, 2.0, 15), wallMat);
    base.position.set(0, 1.0, d * 2.0);
    base.castShadow = true;
    base.receiveShadow = true;
    stand.add(base);

    const bowl = new THREE.Mesh(new THREE.PlaneGeometry(L - 1.2, 15.5), crowdMat);
    bowl.rotation.x = d > 0 ? Math.PI * 0.31 : -Math.PI * 0.31;
    if (d > 0) bowl.rotation.y = Math.PI;
    bowl.position.set(0, 6.2, d * 2.2);
    stand.add(bowl);

    const rear = new THREE.Mesh(new THREE.BoxGeometry(L, 12.0, 4.5), wallMat);
    rear.position.set(0, 6.0, d * 9.2);
    rear.castShadow = true;
    stand.add(rear);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(L + 2.5, 0.55, 17.5), roofMat);
    roof.position.set(0, 13.0, d * 2.6);
    roof.rotation.x = -d * 0.08;
    roof.castShadow = true;
    stand.add(roof);

    const fascia = new THREE.Mesh(new THREE.BoxGeometry(L + 2.6, 0.65, 0.45), accentMat);
    fascia.position.set(0, 13.7, -d * 6.0);
    stand.add(fascia);

    stand.position.set(x, gY - 0.3, z);
    stand.rotation.y = -Math.atan2(t.y, t.x);
    group.add(stand);
  }
  return group;
}

/** 赛场泛光灯塔 + 国旗/赛事彩旗阵 */
export function buildFloodlightsAndFlags(ctx, lightSpots, flagSpots, flagColors) {
  const { THREE, pts, nor, hw, groundAt, indexAtDistance } = ctx;
  const group = new THREE.Group();
  const poleMat = new THREE.MeshStandardMaterial({ color: 0xcbd2dc, roughness: 0.4, metalness: 0.6 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0x1e242c, roughness: 0.55, metalness: 0.4 });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff8e7, emissiveIntensity: 0.55 });

  const poleGeo = new THREE.CylinderGeometry(0.18, 0.40, 23, 8);
  const headGeo = new THREE.BoxGeometry(4.6, 1.7, 0.7);
  const lampGeo = new THREE.PlaneGeometry(4.2, 1.3);

  for (const ls of lightSpots) {
    const i = indexAtDistance(ls.s);
    const p = pts[i], n = nor[i];
    const x = p.x + n.x * ls.side * (hw[i] + (ls.off ?? 36));
    const z = p.y + n.y * ls.side * (hw[i] + (ls.off ?? 36));
    const gY = groundAt ? groundAt(x, z) : 0;

    const tower = new THREE.Group();
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.y = 11.5;
    pole.castShadow = true;
    tower.add(pole);

    const head = new THREE.Mesh(headGeo, headMat);
    head.position.set(0, 23.2, 0);
    head.rotation.x = 0.35;
    tower.add(head);

    const lamp = new THREE.Mesh(lampGeo, lampMat);
    lamp.position.set(0, 23.1, 0.38);
    lamp.rotation.x = 0.35;
    tower.add(lamp);

    tower.position.set(x, gY, z);
    tower.rotation.y = Math.atan2(p.x - x, p.y - z);
    group.add(tower);
  }

  const fPoleGeo = new THREE.CylinderGeometry(0.05, 0.08, 9.5, 6);
  const flagGeo = new THREE.PlaneGeometry(2.2, 1.3);
  flagSpots.forEach((fs, idx) => {
    const i = indexAtDistance(fs.s);
    const x = pts[i].x + nor[i].x * fs.side * (hw[i] + (fs.off ?? 12.5));
    const z = pts[i].y + nor[i].y * fs.side * (hw[i] + (fs.off ?? 12.5));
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
