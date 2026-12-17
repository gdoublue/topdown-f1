import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { loftRings } from "./shared.js";

// 方向盘局部坐标，以下裁片尺寸用 mm。手腕是手掌与活动袖口共用的关节。
const wrists = [-1, 1].map(s => new THREE.Vector3(-66, -46, 150 * s).multiplyScalar(0.001));
const FOREARM = 270;

// 展开一圈截面，接缝藏在手心。镜像时同时翻转三角形绕序，左右手共用一张裁片图。
function ringsAlong(rows, segments, section) {
  return rows.map((row, i) => Array.from({ length: segments + 1 }, (_, j) => {
    const a = (j / segments - 0.5) * Math.PI * 2;
    return section(row, Math.cos(a), Math.sin(a), i);
  }));
}

function fabric(rings, top, bottom) {
  const segments = rings[0].length - 1;
  const g = loftRings(rings, false);
  // 每圈的首尾点位置重合但 UV 不同。封住指尖与袖管，两端沿用边缘法线。
  const last = (rings.length - 1) * (segments + 1);
  const index = Array.from(g.index.array);
  for (let j = 1; j < segments - 1; j++) {
    index.push(0, j, j + 1, last, last + j + 1, last + j);
  }
  g.setIndex(index);
  const uv = [];
  for (let i = 0; i < rings.length; i++) {
    const v = THREE.MathUtils.lerp(bottom, top, i / (rings.length - 1));
    for (let j = 0; j <= segments; j++) uv.push(j / segments, 1 - v / 512);
  }
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  return g.scale(0.001, 0.001, 0.001);
}

// 从手背外侧连续放样至拇指尖。每一圈按指根、食指、虎口、拇指关节、掌根和腕部
// 的顺序给出 XY 控制点，虎口处收进握把内侧，避免拇指与掌心之间出现拼接边。
export function createGloves() {
  const profile = [
    // z    指根     食指     虎口     近节      大鱼际    腕背      腕内     掌根
    [181, -16, 7, -17, 17, -23, 21, -32, 15, -38, 4, -43,-11, -35,-17, -23,-10],
    [179,  -1, 9,  -6, 31, -21, 35, -42, 21, -54,-3, -63,-28, -48,-40, -20,-31],
    [173,  13, 9,   4, 39, -18, 43, -44, 25, -61, 0, -73,-36, -54,-56, -13,-39],
    [165,  20, 8,  10, 42, -17, 46, -45, 29, -65, 0, -79,-39, -57,-63, -11,-43],
    [156,  18, 7,   6, 43, -17, 46, -44, 31, -68, 0, -82,-40, -58,-66, -11,-44],
    [148,   3, 5,   1, 39, -16, 45, -42, 30, -70, 0, -84,-41, -57,-65, -14,-44],
    [140, -14, 5,  -9, 34, -16, 41, -40, 27, -69, 2, -81,-39, -56,-61, -20,-39],
    [133, -19, 6, -17, 28, -23, 35, -40, 24, -65, 7, -74,-32, -54,-52, -24,-32],
    [127, -22, 8, -22, 22, -30, 29, -42, 25, -63,12, -66,-23, -52,-38, -28,-23],
    [122, -25, 9, -26, 21, -34, 27, -46, 28, -61,14, -59, -9, -47,-19, -29,-12],
    [117, -26,11, -29, 23, -38, 31, -49, 29, -58,15, -54,  1, -43, -6, -31, -3],
    [112, -25,13, -28, 24, -38, 31, -48, 28, -54,15, -50,  5, -40,  0, -29,  3],
    [107, -24,14, -27, 24, -36, 29, -46, 25, -50,15, -47,  6, -37,  2, -27,  5],
    [101, -23,13, -26, 22, -34, 27, -42, 24, -46,14, -43,  7, -34,  2, -26,  5],
    [ 96, -24,12, -26, 20, -33, 24, -40, 21, -43,13, -40,  6, -33,  3, -26,  6],
    [ 93, -26,12, -28, 17, -33, 20, -38, 18, -40,12, -38,  7, -33,  5, -28,  7],
    [ 91, -30,12, -31, 14, -33, 15, -35, 14, -36,12, -35, 10, -33,  9, -31, 10],
  ];
  const palm = fabric(profile.map(([z, ...xy]) => {
    const points = Array.from({ length: 8 }, (_, i) => new THREE.Vector3(xy[2 * i], xy[2 * i + 1], z));
    return new THREE.CatmullRomCurve3(points, true, "catmullrom", 0.45).getPoints(32).map(p => p.toArray());
  }), 286, 2);

  // 四指沿侧柄外缘绕到拨片一侧，指节的法截面随弯曲方向转动。
  const fingers = [[37, 12], [14, 11.8], [-8, 11.1], [-28, 10]].map(([y, r], finger) => {
    const bend = [
      [-22, 158, 0.65], [-10, 166, 0.98], [3, 168, 1.04], [14, 165, 1],
      [23, 159, 0.96], [28, 150, 0.96], [28, 138, 0.95], [24, 126, 0.94],
      [16, 119, 0.96], [7, 117, 0.98], [-2 + finger, 117, 0.96],
      [-7 + finger, 118, 0.75], [-10 + finger, 119, 0.16],
    ];
    return fabric(ringsAlong(bend, 12, ([x, z, size], c, s, i) => {
      const a = bend[Math.max(i - 1, 0)], b = bend[Math.min(i + 1, bend.length - 1)];
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const offset = r * size * s / Math.hypot(dx, dz);
      return [x + offset * dz, y + c * r * size, z - offset * dx];
    }), 291, 355);
  });

  const right = mergeGeometries([palm, ...fingers]);
  const left = right.clone().scale(1, 1, -1);
  const index = left.index.array;
  for (let i = 0; i < index.length; i += 3) {
    [index[i], index[i + 1]] = [index[i + 1], index[i]];
  }
  return mergeGeometries([left, right]);
}

// 袖管沿 +X 从肘到腕，袖口外翻、收紧带和腕口褶边均为实体截面。
export function createSleeve() {
  return fabric(ringsAlong([
    [-FOREARM - 36, 15], [-FOREARM, 46], [-190, 44], [-140, 40], [-112, 38],
    [-102, 40], [-98, 43], [-94, 44], [-91, 43], [-77, 42],
    [-60, 40], [-48, 38], [-45, 39], [-42, 38], [-39, 35],
    [-34, 33], [-29, 34], [-24, 33], [-19, 31], [-13, 32],
    [-9, 30], [-3, 31], [2, 30], [10, 24], [15, 13],
  ], 24, ([x, r], c, s) => {
    const fold = x < -110 ? 0.9 * Math.cos(x * 0.12 + 4 * s) : 0;
    return [x, c * (r + fold), -s * (r + fold) * 0.92];
  }), 359, 510);
}

const forward = new THREE.Vector3(1, 0, 0);
const direction = new THREE.Vector3();

// 在车身坐标里解算前臂。肘沿座舱两侧前后滑动，定长求解，避免打满时拉伸袖口。
export function poseSleeves(sleeves, wheel) {
  const length = FOREARM * 0.001;
  for (let i = 0; i < sleeves.length; i++) {
    const arm = sleeves[i];
    const wrist = arm.position.copy(wrists[i]).applyQuaternion(wheel.quaternion).add(wheel.position);
    const lift = Math.max(0, wrist.y - wheel.position.y);
    const dy = wrist.y - (0.436 + 0.5 * lift);
    const dz = wrist.z - Math.sign(wrists[i].z) * 0.133;
    direction.set(Math.sqrt(Math.max(0, length * length - dy * dy - dz * dz)), dy, dz);
    arm.quaternion.setFromUnitVectors(forward, direction.normalize());
  }
}

// 同一车队共用织物贴图。接缝、滚边和防滑胶印直接贴在弯曲的裁片上。
function gloveTexture(color) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const c = canvas.getContext("2d");
  const team = color.getStyle(), white = "#ededdf", rubber = "#14181f";
  c.fillStyle = "#282d36";
  c.fillRect(0, 0, 512, 512);
  function patch(fill, points) {
    c.fillStyle = fill;
    c.beginPath();
    for (const [x, y] of points) c.lineTo(x, y);
    c.closePath();
    c.fill();
  }
  function seam(y, width, ink, stitch = false) {
    c.fillStyle = ink;
    if (stitch) {
      for (let x = 0; x < 512; x += 7) c.fillRect(x, y, 4, width);
    } else c.fillRect(0, y, 512, width);
  }

  // 手背的护垫延伸至拇指，内掌和指腹留黑。
  seam(0, 289, "#252a33");
  patch(team, [[26, 0], [392, 0], [365, 76], [281, 128], [159, 159], [67, 112]]);
  patch(rubber, [[40, 0], [252, 0], [172, 52], [64, 75]]);
  patch(white, [[175, 3], [304, 3], [255, 17], [153, 74], [96, 86], [111, 66]]);
  patch("#1e222a", [[306, 9], [386, 4], [371, 92], [290, 125], [259, 119]]);
  for (const x of [160, 177, 194]) {
    patch(rubber, [[x + 44, 44], [x + 55, 44], [x, 96], [x - 9, 99]]);
  }
  // 虎口的防滑补强片与拇指的双折线。
  patch(rubber, [[0, 127], [166, 126], [233, 143], [309, 179], [375, 287], [0, 287]]);
  patch(team, [[142, 90], [253, 113], [317, 152], [304, 221], [254, 262], [161, 256], [109, 154]]);
  patch(white, [[271, 116], [319, 152], [306, 215], [277, 239], [292, 207], [300, 159]]);
  patch("#1a1d24", [[75, 94], [187, 137], [208, 162], [197, 179], [118, 162]]);
  for (const y of [180, 190]) seam(y, 3, "#0c101895");
  for (let y = 125; y < 230; y += 5) {
    c.fillStyle = "#f4eed399";
    c.fillRect(330, y, 2, 3);
  }
  seam(289, 67, "#30333a");
  for (const y of [295, 299, 303]) seam(y, 2, rubber);
  seam(321, 28, team);
  for (const y of [318, 339, 346]) seam(y, 3, "#11141b");
  // 手套腕带的双道包边与护袖。
  seam(358, 152, "#20242b");
  seam(358, 19, rubber);
  seam(380, 1, "#797b7d", true);
  seam(396, 4, rubber);
  seam(403, 5, white);
  seam(410, 59, team);
  seam(434, 4, rubber);
  seam(462, 3, rubber);
  patch(rubber, [[38, 420], [184, 420], [246, 451], [310, 451], [359, 421], [476, 421], [476, 463], [39, 463]]);
  for (const y of [455, 475]) seam(y, 1, "#eae8de66", true);
  for (let i = 0; i < 3; i++) {
    const x = 218 + i * 23;
    patch(white, [[x, 429], [x + 15, 429], [x + 32, 416], [x + 17, 416]]);
  }
  const weave = document.createElement("canvas");
  weave.width = weave.height = 4;
  const tile = weave.getContext("2d");
  tile.fillStyle = "#00000018";
  tile.fillRect(0, 0, 2, 1.5);
  tile.fillRect(2, 2, 2, 1.5);
  c.fillStyle = c.createPattern(weave, "repeat");
  c.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// 幽灵透明度属于单车，贴图按涂装复用。最后一辆同色车离场时释放自定义配色。
const fabrics = new Map();
export function createGloveMaterial(color) {
  const key = color.getHex();
  if (!fabrics.has(key)) fabrics.set(key, { map: gloveTexture(color), users: 0 });
  const fabric = fabrics.get(key);
  fabric.users++;
  const mat = new THREE.MeshStandardMaterial({ map: fabric.map, roughness: 0.91 });
  function release() {
    mat.removeEventListener("dispose", release);
    if (--fabric.users === 0) {
      fabric.map.dispose();
      fabrics.delete(key);
    }
  }
  mat.addEventListener("dispose", release);
  return mat;
}
