// 上海主直道建筑。局部 X 沿行车方向，Z 指向维修区，单位为米。
import * as T from "three";
import { buildingFrame, buildingParts, curtainGlass, standingSeam, panelMap } from "../buildingParts.js";
import { seatingKit } from "../grandstands.js";
import { buildPitBuilding } from "../pitBuilding.js";
import { shanghaiEdge } from "../../../track/tracks/shanghai.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

function banner(text, bg, fg) {
  return panelMap(1536, 128, c => {
    c.fillStyle = bg;
    c.fillRect(0, 0, 1536, 128);
    c.fillStyle = fg;
    c.font = 'italic 900 87px Arial, "Microsoft YaHei", sans-serif';
    c.textAlign = "center";
    c.fillText(text, 768, 95, 1280);
    for (const x of [32, 61, 90, 1405, 1434, 1463]) {
      c.beginPath();
      c.moveTo(x, 100);
      c.lineTo(x + 32, 28);
      c.lineTo(x + 50, 28);
      c.lineTo(x + 18, 100);
      c.fill();
    }
  });
}

// 每组建筑按材质合批，保留各看台独立的视锥裁剪。
function section(ctx, s, offset = 0) {
  const { pts, tan, nor, roadAt, groundAt } = ctx;
  const { i, f, y, grade } = roadAt(s);
  const p = pts[i], next = pts[(i + 1) % pts.length], n = nor[i];
  const group = new T.Group();
  const x = p.x + (next.x - p.x) * f + n.x * offset;
  const z = p.y + (next.y - p.y) * f + n.y * offset;
  group.position.set(x, offset ? groundAt(x, z) : y, z);
  group.rotation.order = "YXZ";
  group.rotation.y = -Math.atan2(tan[i].y, tan[i].x);
  if (!offset) group.rotation.z = Math.atan(grade);
  ctx.group.add(group);
  const buckets = new Map();
  function add(mat, geo) {
    if (!buckets.has(mat)) buckets.set(mat, []);
    buckets.get(mat).push(geo.index ? geo.toNonIndexed() : geo);
  }
  function box(mat, x, y, z, w, h, d, tilt = 0) {
    add(mat, new T.BoxGeometry(w, h, d).rotateX(tilt).translate(x, y, z));
  }
  function line(mat, a, b, radius) {
    const start = new T.Vector3(...a), delta = new T.Vector3(...b).sub(start);
    const g = new T.CylinderGeometry(radius, radius, delta.length(), 8);
    const mid = start.addScaledVector(delta, 0.5);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), delta.normalize()));
    add(mat, g.translate(mid.x, mid.y, mid.z));
  }
  function finish() {
    for (const [mat, parts] of buckets) {
      const m = new T.Mesh(mergeGeometries(parts), mat);
      m.castShadow = !mat.map;
      m.receiveShadow = true;
      group.add(m);
    }
  }
  return { box, line, add, finish, group };
}

function batchSections(ctx, batchStart) {
  const modules = ctx.group.children.slice(batchStart);
  const combined = new Map();
  for (const part of modules) {
    part.updateMatrix();
    for (const mesh of part.children) {
      const material = mesh.material;
      if (!combined.has(material)) combined.set(material, []);
      combined.get(material).push(mesh.geometry.applyMatrix4(part.matrix));
    }
    ctx.group.remove(part);
  }
  for (const [material, parts] of combined) {
    const mesh = new T.Mesh(mergeGeometries(parts), material);
    mesh.castShadow = !material.map;
    mesh.receiveShadow = true;
    ctx.group.add(mesh);
  }
}

export function buildStands(ctx, windows) {
  const mat = (color, map = null, metalness = 0) =>
    new T.MeshStandardMaterial({ color, map, metalness, roughness: 0.56 });
  const concrete = mat(0x888886), steel = mat(0x868e96, null, 0.42);
  const white = mat(0xe6e4dc), red = mat(0xb40d1c), charcoal = mat(0x242831);
  const canopyMat = mat(0xf3f1e8);
  canopyMat.side = T.DoubleSide;
  const tier = seatingKit([0x26537c,0xc2cccb,0xa92c31,0x962629]);
  const suite = curtainGlass(), roof = standingSeam(0xc3c6c8);
  const glass = mat(0xffffff, windows, 0.18);
  const club = mat(0xffffff, banner("SHANGHAI   /   上海国际赛车场", "#a80819", "#ffffff"));
  const bridgeSign = mat(0xffffff, banner("SHANGHAI     上海", "#b10e1d", "#ffffff"));

  windows.repeat.set(1, 1);


  // 分区座席和包厢朝向赛道，中央通道在上下两层间连续对齐。
  for (let k=0;k<10;k++) {
    const s = -136+k*34;
    const frame = buildingFrame(ctx,s,-1,0);
    frame.rotation.z = -Math.atan(ctx.roadAt(s).grade);
    ctx.group.add(frame);
    const b = buildingParts(frame);
    const { box, beam, front, quad } = b;
    tier(frame,b,{width:33.92,y:2.1,z:16,depth:14,rise:7.4,section:k,rows:18,blocks:2,portal:false});
    tier(frame,b,{width:33.92,y:13.1,z:32,depth:15,rise:10,section:k+2,rows:21,blocks:2});
    box(0x777b7c,0,-0.59,22.39,34.03,5.3,14.89);
    box(0x323b41,0,3.25,30.42,34.03,12.75,2.2);
    box(0x414a50,0,5.25,23,34,0.67,15.85,-Math.atan2(7.4,14));
    box(0x454e54,0,10.83,39.2,34,4.47,16.55);
    box(0x49525b,0,17.44,39.5,34,0.84,18.24,-Math.atan2(10,15));
    box(0x485462,0,11.4,47.95,34,29.2,1.52);
    front(suite,0,11.1,30.15,34,3.21,0,0,2.5,1);
    box(0xd6d8d9,0,12.84,30.5,34,0.5,3.2);
    front(club,0,12.53,28.85,33.96,1.22);
    box(0xd4d6d3,0,9.53,30,34,0.41,2);
    for (let j=-4;j<=4;j++) box(0x6d7a80,j*3.93,10.88,30.02,0.088,2.39,0.27);
    for (let j=0;j<2;j++) box(0x373e42,0,1.3+j*0.25,14.88,34,0.11,0.084);
    // 侧墙一直延伸到斜梁底部，封闭最外端剖面。
    if (k===0 || k===9) {
      const x=k===0 ? 16.96 : -16.96;
      for (let j=0;j<20;j++) {
        const t=(j+0.5)/20;
        box(0x838a8d,x,2+3.7*t,16+t*14,0.24,7.4*t,0.72);
        box(0x858a90,x,13+5*t,32+t*15,0.24,10*t,0.77);
      }
    }
    const roofY = z => 29.8 - 0.0036*(z-22)**2;
    for (let j=0;j<9;j++) {
      const z=12+j*4.5, a=roofY(z), d=roofY(z+4.5);
      box(0xafb5b7,0,(a+d)/2,z+2.25,34.07,0.31,Math.hypot(4.5,d-a)+0.042,Math.atan2(a-d,4.5));
      quad(roof,[-17,a+0.17,z],[17,a+0.17,z],[17,d+0.17,z+4.5],[-17,d+0.17,z+4.5],0,0,8,1);
      box(0x555f66,0,a-0.23,z,34,0.24,0.18);
      for (const x of [-7,10]) {
        beam(0x525e66,[x,a-0.2,z],[x,d-1.63,z+4.5],0.21);
        beam(0x707d84,[x,a-1.63,z],[x,d-0.2,z+4.5],0.16);
        beam(0x55636b,[x,a-1.63,z],[x,d-1.63,z+4.5],0.25);
      }
    }
    box(0xb40d1c,0,roofY(12)-0.45,12,34.05,1.1,0.62);
    box(0xe6e4dc,0,roofY(12)+0.16,12,34.05,0.16,0.8);
    for (const x of [-7,10]) {
      beam(0xf3f1e8,[x,0,51],[x,38,42],0.77);
      for (const z of [52,28,12]) beam(0x616b72,[x,38,42],[x,roofY(z),z],0.15);
      for (const z of [17,30]) box(0xfff3de,x,roofY(z)-1.8,z,8.25,0.15,0.37,0,0,b.light);
    }
    b.finish();
  }
  ctx.group.add(buildPitBuilding(ctx,{
    gpTitle:"SHANGHAI",accentColor:0xb31b2b,roofColor:0xc6cccd,
  }));

  // 两座跨线建筑，连续变化的桥身截面和外挑弧形檐口。
  for (const distance of [51, 211]) {
    const { box, line, add, finish, group } = section(ctx, distance);
    group.userData.overhead = new T.Box3(new T.Vector3(-12, 15, -39), new T.Vector3(12, 26, 39));
    for (const z of [-31, 36]) {
      add(red, new T.CylinderGeometry(3.4, 4.1, 27, 32).translate(0, 10, z));
      for (const y of [5, 15, 18, 24]) add(white, new T.CylinderGeometry(4.2, 4.2, 0.46, 32).translate(0, y, z));
      line(steel, [0, 23, z], [0, 34, z], 0.12);
    }
    for (let j = -12; j < 12; j++) {
      const z = (j + 0.5) * 3.25, a = z / 39;
      const w = 19 - 7 * a * a;
      const y = 19 - 2.8 * a * a;
      const tilt = Math.atan(5.6 * a / 39);
      box(steel, 0, y, z, w, 1.7, 3.36, tilt);
      box(glass, 0, y + 3.2, z, w - 0.3, 4.9, 3.37, tilt);
      box(white, 0, y + 5.9, z, w + 4.5, 0.74, 3.36, tilt);
      box(red, 0, y + 5.38, z, w + 3.5, 0.32, 3.36, tilt);
      box(charcoal, 0, y - 1, z, w - 2, 0.42, 3.36, tilt);
      for (const sign of [-1, 1]) {
        const x = sign * w / 2;
        box(white, x, y + 3, z, 0.22, 5.25, 0.18);
        line(steel, [x, y + 4, z], [x + sign * 2, y + 5.8, z], 0.12);
      }
    }
    for (const sign of [-1, 1]) box(bridgeSign, sign * 9.69, 20.55, 0, 0.45, 3.42, 39);
    finish();
  }

  // 赛道工作站位于防护网外，编号仅用于游戏内辨认路段。
  const orange = mat(0xe25816);
  const stations = [[400, -1], [830, -1], [1535, -1], [1745, 1], [2125, 1], [2370, -1],
    [2678, 1], [3160, 1], [3550, -1], [4050, -1], [4690, -1], [5080, 1]];
  const stationStart = ctx.group.children.length;
  const numbers = mat(0xffffff, panelMap(192 * 4, 128 * 3, c => {
    c.fillStyle = "#1b2022";
    c.fillRect(0, 0, c.canvas.width, c.canvas.height);
    c.font = "bold 110px Arial";
    c.fillStyle = "#fff";
    c.textAlign = "center";
    stations.forEach((_, j) => c.fillText(String(j + 1).padStart(2, "0"),
      192 * (j % 4) + 96, Math.floor(j / 4) * 128 + 104));
  }));
  stations.forEach(([s, side], j) => {
    const i = ctx.indexAtDistance(s);
    const { dist } = shanghaiEdge(s, ctx.LAP_LENGTH, ctx.hw[i], ctx.curvS[i], side);
    const { box, line, add, finish } = section(ctx, s, side * (dist + 4.2));
    box(concrete, 0, 0.42, 0, 4.5, 2.35, 2.85);
    box(white, 0, 2, 0, 4.3, 1, 2.65);
    box(orange, 0, 2.34, 0, 4.34, 0.29, 2.7);
    box(charcoal, 0, 3.28, 0, 4.05, 1.56, 2.45);
    box(steel, 0, 4.15, 0, 5.3, 0.14, 3.52);
    box(white, 0, 4.3, 0, 5.36, 0.18, 3.6);
    for (const x of [-2.1, 0, 2.1]) {
      for (const z of [-1.29, 1.29]) box(white, x, 3.3, z, 0.095, 1.65, 0.085);
    }
    line(steel, [1.9, 4.3, 0], [1.9, 6.1, 0], 0.036);
    const plate = new T.PlaneGeometry(1.44, 0.96);
    const uv = plate.attributes.uv;
    for (let k = 0; k < uv.count; k++) {
      uv.setXY(k, (uv.getX(k) + j % 4) / 4, (uv.getY(k) + 2 - Math.floor(j / 4)) / 3);
    }
    add(numbers, plate.rotateY(-Math.PI / 2).translate(-2.09, 3.25, 0));
    finish();
  });
  batchSections(ctx, stationStart);

  // 副看台伞面从中心低点向扇贝状外缘展开。
  const parasols = [505, 543, 580, 616, 653, 689, 4600, 4642, 4684, 4726, 4768, 4804];
  for (const [k,s] of parasols.entries()) {
    const { box, line, add, finish } = section(ctx, s, -38);
    box(concrete, 0, 0, 0, 40, 4.4, 17);
    box(concrete, 0, 4.9, -8.5, 40, 9.8, 1);
    const frame = buildingFrame(ctx,s,-1,38);
    frame.position.y=ctx.groundAt(frame.position.x,frame.position.z);
    ctx.group.add(frame);
    const b=buildingParts(frame);
    tier(frame,b,{width:39.45,y:2.22,z:-7.8,depth:15.7,rise:7.51,section:k,rows:19,blocks:4,portal:false});
    b.box(0x535c64,0,5.42,0,39.81,0.58,17.4,-Math.atan2(7.51,15.7));
    b.finish();
    for (const x of [-10, 10]) {
      const canopy = new T.CylinderGeometry(11.2, 0.75, 3.4, 48, 6, true);
      const pos = canopy.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const r = Math.hypot(pos.getX(i), pos.getZ(i)) / 11.2;
        const a = Math.atan2(pos.getX(i), pos.getZ(i));
        pos.setY(i, 13.4 + 3.4 * Math.sqrt(r) + 0.23 * r * Math.cos(12 * a));
      }
      canopy.computeVertexNormals();
      add(canopyMat, canopy.translate(x, 0, 0));
      line(steel, [x, 2, 0], [x, 17.4, 0], 0.28);
      for (let j = 0; j < 12; j++) {
        const a = j * Math.PI / 6;
        line(steel, [x, 13.6, 0], [x + Math.cos(a) * 11.2, 17, Math.sin(a) * 11.2], 0.085);
      }
    }
    finish();
  }
}
