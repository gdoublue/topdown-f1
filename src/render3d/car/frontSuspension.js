import * as THREE from "three";
import { FORMULA } from "../../car/handling.js";
import { loftRings, makeSuperSection, mergeBucket } from "./shared.js";

// 轮心局部坐标：x 向前，y 向上，d 从轮心往车身内侧。连杆与支座共用罩口位置，内部球铰不外露。
const upper = { x: 0, y: 0.145, d: 0.192, rx: 0.057, ry: 0.021 };
const lower = { x: 0, y: -0.035, d: 0.185, rx: 0.054, ry: 0.020 };
const push = { x: -0.012, y: 0.019, d: 0.185, rx: 0.031, ry: 0.018 };
const track = { x: 0.098, y: -0.032, d: 0.187, rx: 0.030, ry: 0.017 };

// 轮眉与支撑翼片。支撑根部包住上叉臂座，中段避开旋转的胎侧，顶部展宽接入轮眉。
function wheelBrow(radius, side, distant) {
  const edge = FORMULA.frontW * 0.5;
  const z = d => -side * (edge + d);
  const arc = [];
  const steps = distant ? 10 : 28;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = 0.34 + t * 1.40;
    const pt = (h, d) => [(radius + h) * Math.cos(a), (radius + h) * Math.sin(a), z(d)];
    const tip = -0.062 - t * 0.015;
    const h = 0.018 + 0.003 * t;
    arc.push([
      pt(h, 0.022), pt(h + 0.002, 0.027), pt(h + 0.012, 0.027), pt(h + 0.015, 0.020),
      pt(h + 0.018, tip + 0.006), pt(h + 0.017, tip), pt(h + 0.012, tip), pt(h + 0.009, tip + 0.008),
    ]);
  }
  const stay = [
    // 高度、中心 x、半弦长、相对胎侧的间距、厚度
    [0.132, -0.004, 0.083, -0.006, 0.042],
    [0.174, -0.006, 0.073, 0.001, 0.039],
    [0.206, -0.013, 0.045, 0.009, 0.023],
    [0.247, -0.018, 0.032, 0.010, 0.015],
    [0.328, -0.021, 0.030, 0.010, 0.013],
    [0.362, -0.019, 0.036, 0.008, 0.016],
    [radius + 0.025, -0.014, 0.047, 0.003, 0.023],
  ].map(([y, x, w, d, thick]) => [
    [x - w, y, z(d + thick * 0.28)], [x - w * 0.75, y, z(d + thick * 0.12)],
    [x + w * 0.53, y, z(d)], [x + w * 0.92, y, z(d + thick * 0.15)],
    [x + w, y, z(d + thick * 0.46)], [x + w * 0.88, y, z(d + thick * 0.87)],
    [x + w * 0.48, y, z(d + thick)], [x - w * 0.78, y, z(d + thick * 0.62)],
    [x - w, y, z(d + thick * 0.49)],
  ]);
  return [loftRings(arc, true, true, true), loftRings(stay, true, true, true)];
}

function oval(side, x, y, rx, ry, profile, segments = 20) {
  return loftRings(profile.map(([d, scale]) => Array.from({ length: segments }, (_, i) => {
    const a = i * Math.PI * 2 / segments;
    return [x + rx * scale * Math.cos(a), y + ry * scale * Math.sin(a), -side * d];
  })), true, false, true);
}

// 只给近车保留风道内壁、支座密封圈和内六角紧固件。合并到一份带顶点色的网格。
export function frontUpright(radius, side) {
  const details = [];
  function trim(geo, hex) {
    const color = new THREE.Color(hex);
    const count = geo.attributes.position.count;
    const colors = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    for (let i = 0; i < count; i++) colors.setXYZ(i, color.r, color.g, color.b);
    details.push(geo.setAttribute("color", colors));
  }
  // 贴着轮辋内口的制动鼓罩，卷边下方让出轮辋自转间隙。
  const drum = (profile, n) => new THREE.LatheGeometry(
    profile.map(([r, d]) => new THREE.Vector2(r, d)), n,
  ).rotateX(-side * Math.PI / 2);
  const carbon = [...wheelBrow(radius, side, false), drum([
    [0.183, -0.11], [0.188, 0.101], [0.192, 0.132], [0.199, 0.149], [0.204, 0.154],
    [0.204, 0.157], [0.200, 0.160], [0.191, 0.161], [0.188, 0.158], [0.181, 0.158],
    [0.176, 0.163], [0.162, 0.166], [0.086, 0.165], [0, 0.163],
  ], 48)];
  trim(drum([[0.211, 0.151], [0.211, 0.155], [0.206, 0.159], [0.202, 0.158]], 48), 0x0c0e11);
  trim(drum([[0.191, 0.159], [0.189, 0.160], [0.181, 0.160], [0.179, 0.159]], 48), 0x161a21);

  // 支座的碳纤维肩部过渡到金属压边与深色防尘套。收口略高于杆端，转向时不露出端面。
  for (const { x, y, d, rx, ry } of [upper, lower, push, track]) {
    carbon.push(oval(side, x, y, rx, ry, [
      [0.156, 1.48], [d - 0.012, 1.32], [d + 0.004, 1.14], [d + 0.008, 1.04], [d + 0.008, 0.96],
    ]));
    trim(oval(side, x, y, rx, ry, [[d + 0.007, 1.03], [d + 0.010, 1], [d + 0.010, 0.91]]), 0x454952);
    trim(oval(side, x, y, rx, ry, [[d + 0.009, 0.96], [d + 0.012, 0.92], [d + 0.013, 0.78]]), 0x0b0e13);
  }
  for (const [x, y, d] of [[-0.010, 0.193, 0.186], [-0.090, 0.108, 0.1657]]) {
    trim(oval(side, x, y, 0.007, 0.007, [[d - 0.004, 1], [d + 0.0016, 1], [d + 0.002, 0.70]], 16), 0x23262b);
    trim(oval(side, x, y, 0.005, 0.005, [[d + 0.001, 1], [d + 0.0025, 0.85]], 16), 0x858180);
    trim(oval(side, x, y, 0.0023, 0.0023, [[d + 0.002, 1], [d + 0.0028, 1]], 6), 0x0c0e12);
  }

  // 朝前开口的刹车冷却风道。外壳贴合鼓罩，进气唇折回到内壁，分流片埋在唇口后面。
  const section = (x, bottom, top, center, w) =>
    makeSuperSection(x, bottom, top, w, w * 0.88, 0.5, 1.10, 16).map(([a, b, c]) => [a, b, -side * (center + c)]);
  const lip = section(0.226, 0.036, 0.119, 0.199, 0.026);
  carbon.push(loftRings([
    section(0.027, 0.034, 0.092, 0.153, 0.013),
    section(0.079, 0.014, 0.129, 0.168, 0.027),
    section(0.127, 0.012, 0.137, 0.189, 0.037),
    section(0.167, 0.019, 0.135, 0.197, 0.033),
    section(0.219, 0.030, 0.125, 0.199, 0.031),
    section(0.227, 0.031, 0.124, 0.199, 0.030), lip,
  ], true, true));
  const intake = loftRings([lip, section(0.180, 0.039, 0.115, 0.199, 0.024)], true, false, true);
  intake.index.array.reverse(); // 内壁及后端面朝向进气口
  intake.computeVertexNormals();
  trim(intake, 0x080b10);
  for (const y of [0.064, 0.091]) {
    carbon.push(new THREE.BoxGeometry(0.042, 0.0025, 0.054).translate(0.201, y, -side * 0.199));
  }
  return {
    carbon, details: mergeBucket(details),
    distant: [...wheelBrow(radius, side, true), drum([[0.185, -0.11], [0.190, 0.165], [0.162, 0.20], [0, 0.20]], 20)],
  };
}

// 内侧安装点（x 相对前轴）、轮端支座、同一支座内的前后偏移、翼弦、厚度。
const links = [
  [ 0.192, 0.368, 0.075, upper,  0.010, 0.062, 0.019],
  [-0.227, 0.344, 0.097, upper, -0.010, 0.058, 0.018],
  [ 0.157, 0.280, 0.080, lower,  0.010, 0.055, 0.017],
  [-0.215, 0.262, 0.085, lower, -0.010, 0.057, 0.017],
  [ 0.036, 0.405, 0.069, push,   0,     0.036, 0.019],
  [ 0.223, 0.286, 0.076, track,  0,     0.035, 0.014],
];

// 沿局部 +Z 放样单位长度翼型。前缘圆，后缘薄，靠近铰点时截面收窄并增厚。
function linkGeometry() {
  const rings = [[0, 1, 1], [0.76, 0.96, 1], [0.94, 0.82, 1.12], [1, 0.68, 1.20]];
  const geo = loftRings(rings.map(([z, w, h]) => Array.from({ length: 12 }, (_, i) => {
    const a = i * Math.PI / 6;
    return [0.5 * w * Math.cos(a), 0.48 * h * Math.sin(a) * (1 + 0.38 * Math.cos(a)), z];
  })), true, true, true);
  const { position } = geo.attributes;
  const uv = new THREE.BufferAttribute(new Float32Array(position.count * 2), 2);
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, position.getX(i) * 0.055, position.getZ(i) * 0.50);
  }
  return geo.setAttribute("uv", uv);
}

const linkGeo = linkGeometry();
export function createFrontSuspension(chassis, wheels, material) {
  const mesh = new THREE.InstancedMesh(linkGeo, material, links.length * 2);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.castShadow = mesh.receiveShadow = true;
  // 转向和车身俯仰都会改变实例位置，包围球覆盖前轴的全部行程。
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(FORMULA.frontX, 0.36, 0), FORMULA.frontZ + 0.2);
  syncFrontSuspension(mesh, chassis, wheels);
  return mesh;
}

const forward = new THREE.Vector3(1, 0, 0);
const start = new THREE.Vector3(), span = new THREE.Vector3();
const chord = new THREE.Vector3(), normal = new THREE.Vector3();
const matrix = new THREE.Matrix4();

// 车身和转向节都是整车根节点的子节点。在整车坐标系中对齐两端，隔离轮胎自转。
export function syncFrontSuspension(mesh, chassis, wheels) {
  let index = 0;
  for (const { group, front } of wheels.steer) {
    if (!front) continue;
    const side = Math.sign(group.position.z);
    for (const [x, y, z, joint, offset, width, height] of links) {
      start.set(FORMULA.frontX + x, y, side * z).applyQuaternion(chassis.quaternion).add(chassis.position);
      span.set(joint.x + offset, joint.y, -side * joint.d)
        .applyQuaternion(group.quaternion).add(group.position).sub(start);
      normal.crossVectors(span, forward).normalize();
      chord.crossVectors(normal, span).normalize();
      matrix.makeBasis(chord.multiplyScalar(width), normal.multiplyScalar(height), span).setPosition(start);
      mesh.setMatrixAt(index++, matrix);
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
}
