import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { loftRings, mergeBucket } from "./shared.js";

// 方向盘坐标，+X 为转轴，-X 朝向车手，+Z 为右侧。零件以 mm 建模，合并时换算成 m。
export const BUTTONS = [
  // 横向位置、高度、颜色、键帽印字
  [-94, 42, 0xff4335, "N"], [94, 42, 0x7aff8e, "P"],
  [-115, 51, 0xffcc29, "OT"], [115, 51, 0x7ad6ff, "DRS"],
  [-94, -20, 0x59acff, "R"], [94, -20, 0xffc327, "+"],
];
export const LED_COUNT = 15;
const ledY = 62;
const ledZ = i => (i - (LED_COUNT - 1) / 2) * 10.2;

function carbonShell() {
  // 中部向下收腰。轮辐间的开口让四指能够从握把后侧穿过。
  const half = [
    [0, 74], [74, 74], [84, 72], [124, 65], [140, 60], [148, 54],
    [151, 45], [150, -37], [147, -46], [140, -50], [100, -57],
    [71, -64], [62, -65], [0, -65],
  ];
  const outline = [...half, ...half.slice(1, -1).reverse().map(([z, y]) => [-z, y])];
  const plate = new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(z, y)));
  const parts = [];
  for (const s of [-1, 1]) {
    const hole = new THREE.Path();
    hole.moveTo(s * 110, 32);
    hole.lineTo(s * 130, 40);
    hole.lineTo(s * 132, -36);
    hole.lineTo(s * 109, -32);
    hole.closePath();
    plate.holes.push(hole);
    // 双曲面握把向两端加厚，在食指和小指处形成支承。
    const grip = [[-51, 10], [-45, 16], [-38, 18], [-29, 17], [-13, 16],
      [9, 16], [27, 17], [42, 19], [52, 15], [57, 9]];
    parts.push(loftRings(grip.map(([y, r]) => Array.from({ length: 16 }, (_, i) => {
      const a = i * Math.PI / 8;
      return [Math.cos(a) * (r + 3), y, s * (139 + r * Math.sin(a))];
    })), true, true, true));
    parts.push(new RoundedBoxGeometry(6, 77, 49, 1, 3)
      .rotateY(s * 0.25).translate(41, 4, s * 104));
  }
  const shell = new THREE.ExtrudeGeometry(plate, {
    depth: 24, bevelSize: 3, bevelThickness: 3, bevelSegments: 3,
  }).rotateY(-Math.PI / 2).translate(12, 0, 0);
  const shaft = new THREE.CylinderGeometry(23, 19, 200, 16).rotateZ(Math.PI / 2).translate(110, 0, 0);
  const frame = mergeBucket([shell, shaft, ...parts]).scale(0.001, 0.001, 0.001);
  // 和座舱复用同一卷碳纤维，按实物尺寸斜铺。
  const p = frame.attributes.position;
  const uv = new THREE.BufferAttribute(new Float32Array(p.count * 2), 2);
  for (let i = 0; i < p.count; i++) {
    uv.setXY(i, (p.getZ(i) + p.getY(i)) * 0.72, (p.getY(i) - p.getZ(i)) * 0.72 + p.getX(i));
  }
  frame.setAttribute("uv", uv);
  return frame;
}

// 盘面硬件合为一个带顶点色的网格。仅字样和刻度使用印刷贴图，其余位置采样白色。
function controls() {
  const parts = [];
  const black = 0x101319, edge = 0x5d646d, alloy = 0xb4b7b8;
  function add(g, color, u = 32, v = 96, size = 0) {
    const geo = g.index ? g.toNonIndexed() : g;
    const { position, uv } = geo.attributes;
    const rgb = new THREE.Color(color);
    const tint = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
    for (let i = 0; i < position.count; i++) {
      tint.setXYZ(i, rgb.r, rgb.g, rgb.b);
      uv.setXY(i, (u + size * (uv.getX(i) - 0.5)) / 512, 1 - (v + size * (0.5 - uv.getY(i))) / 128);
    }
    geo.setAttribute("color", tint);
    parts.push(geo);
  }
  // 键槽、压环、键帽共用旋转体截面。d 沿盘面法线向车手量取。
  function turned(z, y, color, profile, segments = 24) {
    const shape = profile.map(([r, d]) => new THREE.Vector2(r, d));
    add(new THREE.LatheGeometry(shape, segments).rotateZ(Math.PI / 2).translate(0, y, z), color);
  }
  function bezel(w, h, y, depth, r, color) {
    add(new RoundedBoxGeometry(2 * r, h, w, 2, r).translate(r - depth, y, 0), color);
  }
  bezel(164, 85, 10, 18.5, 3, black);
  bezel(159, 82, 10, 20, 2, edge);
  bezel(157, 80, 10, 21.5, 1.8, black);
  bezel(160, 15, ledY, 18, 2.5, black);
  for (let i = 0; i < LED_COUNT; i++) {
    turned(ledZ(i), ledY, edge, [[4.7, 17.8], [4.4, 18.7], [3.8, 18.7], [3.6, 18]], 16);
  }
  BUTTONS.forEach(([z, y, color], i) => {
    turned(z, y, black, [[12, 14.8], [11, 17], [10.8, 20], [9.8, 21], [7, 21]]);
    turned(z, y, alloy, [[10.9, 18], [10.9, 19.2], [10, 20.3], [9.5, 20.3]]);
    turned(z, y, color, [[8.3, 20], [8.3, 24], [7.9, 25.2], [7, 25.8]]);
    add(new THREE.CircleGeometry(7.05, 24).rotateY(-Math.PI / 2).translate(-25.8, y, z),
      color, 32 + i * 64, 32, 62);
  });
  for (const s of [-1, 1]) {
    // 拇指滚轮的轴线与按键垂直。
    add(new RoundedBoxGeometry(6, 25, 22, 1, 3).translate(-16, 11, s * 95), black);
    const knurl = Array.from({ length: 13 }, (_, i) => new THREE.Vector2(i % 2 ? 6.2 : 7, (i - 6) * 1.4));
    add(new THREE.LatheGeometry(knurl, 16).rotateX(Math.PI / 2).translate(-17, 11, s * 95), edge);
    add(new THREE.CylinderGeometry(7.3, 7.3, 2.4, 16, 1, true)
      .rotateX(Math.PI / 2).translate(-17, 11, s * 95), alloy);
    for (const [z, y] of [[84, 63], [79, -43], [31, -54]]) {
      turned(s * z, y, black, [[4.4, 14.9], [4.2, 16.1], [0, 16.1]], 12);
      turned(s * z, y, alloy, [[3.2, 16.1], [3, 17], [1.6, 17], [1.4, 16.2]], 12);
    }
  }
  for (const [z, color, angle] of [[-53, 0xffbc1c, -0.73], [0, 0xff4539, 0.3], [53, 0x4fcaff, 1.16]]) {
    const y = -49;
    turned(z, y, black, [[17.8, 14.8], [17.4, 17], [16.8, 17.6], [10, 17.6]]);
    add(new THREE.RingGeometry(10, 17, 36).rotateY(-Math.PI / 2).translate(-17.7, y, z),
      0xffffff, 448, 64, 126);
    turned(z, y, color, [[11.3, 17], [11.3, 23], [10.7, 24], [8.8, 24]]);
    turned(z, y, 0x303640, [[9.1, 23], [9.1, 26], [8, 27], [0, 27]]);
    add(new RoundedBoxGeometry(5, 20, 7, 1, 1.5).translate(-27, 0, 0)
      .rotateX(angle).translate(0, y, z), black);
    add(new THREE.BoxGeometry(0.8, 8, 2.3).translate(-29.4, 5, 0)
      .rotateX(angle).translate(0, y, z), 0xffffff);
  }
  return mergeGeometries(parts).scale(0.001, 0.001, 0.001);
}

// LCD 和 15 个凸透镜使用同一张动态贴图。顶端 32 行给灯带，余下 256 行给屏幕。
function instruments() {
  const lcd = new THREE.PlaneGeometry(150, 75).rotateY(-Math.PI / 2).translate(-21.7, 10, 0);
  const uv = lcd.attributes.uv;
  for (let j = 0; j < uv.count; j++) uv.setY(j, uv.getY(j) * 256 / 288);
  const parts = [lcd];
  for (let i = 0; i < LED_COUNT; i++) {
    const lens = new THREE.SphereGeometry(3.85, 16, 5, 0, Math.PI * 2, 0, Math.PI / 2)
      .scale(1, 0.48, 1).rotateZ(Math.PI / 2);
    const { position, uv } = lens.attributes;
    for (let j = 0; j < uv.count; j++) {
      uv.setXY(j, (32 + i * 32 + position.getZ(j) * 3.6) / 512, 1 - (16 - position.getY(j) * 3.6) / 288);
    }
    parts.push(lens.translate(-18.4, ledY, ledZ(i)));
  }
  return mergeGeometries(parts).scale(0.001, 0.001, 0.001);
}

export function createSteeringWheelGeometry() {
  return { frame: carbonShell(), controls: controls(), face: instruments() };
}
