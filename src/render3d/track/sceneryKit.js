import { buildPitBuilding } from "./pitBuilding.js";
import { BANK_EXTENSION, KERB_WIDTH } from "../../track/surface.js";
export { buildCircuitGrandstands } from "./grandstands.js";
import { inPitLane } from "./barriers.js";
import { registerSkidSurface, sampleGroundMeshY } from "./props.js";
// 真实赛道写实 3D 景观共享组件库（零外部资源依赖，全程序化高清贴图 + GPU InstancedMesh）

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
  c.fillText(title, 512, 64, 856);

  c.fillStyle = fg;
  c.globalAlpha = 0.86;
  c.font = "700 25px system-ui, -apple-system, sans-serif";
  c.fillText(subtitle, 512, 118, 856);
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

/* ================= 3. 真实 FIA 赛道基础设施组件 ================= */

/** 弯道外侧 FIA 沙砾缓冲区（Gravel Traps） */
export function buildGravelTraps(ctx, baseColor = "#c8ba9f", width = 6.2) {
  const { THREE, N, hw, kerbFlag, curvS, quadSegmentsGeometry } = ctx;
  if (!quadSegmentsGeometry || !kerbFlag || !curvS) return new THREE.Group();
  const group = new THREE.Group();
  const tex = makeGravelTexture(THREE, baseColor);
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.94,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  for (const side of [1, -1]) {
    const segPairs = [];
    for (let i = 0; i < N; i++) {
      if (kerbFlag[i] !== 1) continue;
      if (inPitLane(ctx,side,ctx.cumDist[i])) continue;
      if (side * curvS[i] > -0.0032) continue;
      segPairs.push([i, (i + 1) % N]);
    }
    if (!segPairs.length) continue;
    // 沿草肩的横坡折点分带，保持相同的三角剖分和连续纹理，避免砂石斜切草面。
    for (const [inner, outer] of [[KERB_WIDTH, BANK_EXTENSION], [BANK_EXTENSION, KERB_WIDTH + width]]) {
      const geo = quadSegmentsGeometry(segPairs, i => side * (hw[i] + inner), i => side * (hw[i] + outer), 0);
      const { position: pos, uv } = geo.attributes;
      for (let i = 0; i < pos.count; i++) {
        const distance = i % 2 ? outer : inner;
        pos.setY(i, sampleGroundMeshY(pos.getX(i), pos.getZ(i)) + 0.005);
        uv.setX(i, (distance - KERB_WIDTH) / width);
      }
      geo.computeVertexNormals();
      registerSkidSurface(geo);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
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
    return [sideMat, face];
  });
  const boardGeo = new THREE.BoxGeometry(11.5, 1.05, 0.22);
  // 同一组广告一次提交，每块板的四个窄边也共用一次绘制。
  boardGeo.clearGroups();
  boardGeo.addGroup(0,24,0);
  boardGeo.addGroup(24,12,1);
  const matrices = boardMats.map(()=>[]);
  const transform = new THREE.Object3D();

  let k = 0;
  for (let i = 0; i < N; i += 3) {
    if (Math.abs(curvS[i]) > 1 / 280 || (i % 39 !== 0)) continue;
    const side = k % 2 === 0 ? 1 : -1;
    if (inPitLane(ctx,side,ctx.cumDist[i])) continue;
    const off = hw[i] + 4.6;
    const wx = pts[i].x + nor[i].x * side * off;
    const wz = pts[i].y + nor[i].y * side * off;
    const wy = groundAt ? groundAt(wx, wz) : 0;

    transform.position.set(wx, wy + 0.54, wz);
    transform.rotation.y = -Math.atan2(tan[i].y, tan[i].x);
    transform.updateMatrix();
    matrices[k%matrices.length].push(transform.matrix.clone());
    k++;
    if (k >= 42) break;
  }
  matrices.forEach((list,i)=>{
    if (!list.length) return;
    const boards = new THREE.InstancedMesh(boardGeo,boardMats[i],list.length);
    list.forEach((m,j)=>boards.setMatrixAt(j,m));
    boards.castShadow = true;
    group.add(boards);
  });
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
  bTex.anisotropy = 8;
  const bMat = new THREE.MeshBasicMaterial({ map: bTex, toneMapped: false });
  for (const zSign of [1, -1]) {
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(deckW - 2.4, 2.3), bMat);
    plane.position.set(0, 10.6, zSign * 1.66);
    if (zSign < 0) plane.rotation.y = Math.PI;
    group.add(plane);
  }

  group.userData.overhead = new THREE.Box3(
    new THREE.Vector3(-span-1,9.1,-1.7), new THREE.Vector3(span+1,12.1,1.7)
  );
  group.position.set(p.x, baseY, p.y);
  group.rotation.y = Math.atan2(-n.y, n.x);
  return group;
}

/** 现代 F1 维修区大楼 + 赛事控制塔 + LED 电子排名塔 */
export function buildCircuitPitComplex(ctx, cfg) {
  const { THREE, pts, nor, tan, indexAtDistance } = ctx;
  const { gpTitle="GRAND PRIX", headerBg="#c81d25",
    roofColor=0x1e242e, accentColor=0xc81d25 } = cfg;
  const group = new THREE.Group();
  group.add(buildPitBuilding(ctx,cfg));
  const darkMat = new THREE.MeshStandardMaterial({color:roofColor,roughness:0.58,metalness:0.32});
  const accentMat = new THREE.MeshStandardMaterial({color:accentColor,roughness:0.4,metalness:0.25});

  // LED 电子排名塔
  const iScore = indexAtDistance(ctx.pit.center - ctx.pit.half - 22);
  const pS = pts[iScore], nS = nor[iScore], tS = tan[iScore];
  const sOff = ctx.pit.side * (ctx.pit.front + 4);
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

  const sx = pS.x+nS.x*sOff, sz = pS.y+nS.y*sOff;
  scoreGroup.position.set(sx, sampleGroundMeshY(sx,sz), sz);
  scoreGroup.rotation.y = -Math.atan2(tS.y, tS.x) + Math.PI * 0.25;
  group.add(scoreGroup);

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
