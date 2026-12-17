import * as THREE from "three";

// 实测车模坐标，单位 m。车头 +X，驾驶员在负 Z。镜面和转头目标共用安装点。
function mirrors(center, normal, width, height, middle, middleNormal, middleWidth, middleHeight) {
  const sides = [-1, 1].map(side => ({
    side, center: [center[0], center[1], center[2] * side],
    normal: [normal[0], normal[1], normal[2] * side], width, height,
  }));
  sides.push({ side: 0, center: middle, normal: middleNormal, width: middleWidth, height: middleHeight });
  return sides;
}

const su7 = {
  eye: [-0.062, 1.165, -0.384], fov: 53, dip: 3.5, windshield: 0.65, header: 0.19,
  wheel: [0.387, 0.887, -0.384], rake: 0.405, ratio: 12.2,
  mirrors: mirrors([0.620, 1.003, 0.962], [-0.886, 0.089, -0.455], 0.211, 0.102,
    [0.341, 1.229, 0], [-1, -0.031, 0], 0.266, 0.061),
  cluster: [[0.628, 0.921, -0.384], [-0.976, 0.216, 0], 0.235, 0.071],
  console: [[0.538, 0.909, 0], [-0.988, 0.141, -0.067], 0.350, 0.214],
};
const u9 = {
  eye: [-0.070, 1.103, -0.364], fov: 52, dip: 3.5, windshield: 0.72, header: 0.197,
  wheel: [0.294, 0.864, -0.364], rake: 0.346, ratio: 10.8,
  mirrors: mirrors([0.523, 0.950, 1.038], [-0.944, 0.043, -0.327], 0.227, 0.119,
    [0.359, 1.181, 0], [-0.989, -0.149, 0], 0.232, 0.050),
  cluster: [[0.564, 0.893, -0.365], [-0.918, 0.397, 0], 0.263, 0.112],
  console: [[0.449, 0.835, 0], [-0.589, 0.808, 0], 0.104, 0.156],
};

export function roadCockpitFor(livery) {
  return livery === "su7ultra" ? su7 : livery === "yangwang" ? u9 : null;
}

// 镜片法线决定玻璃轮廓的投影方向。光学法线按左舵眼点单独调校，使两侧覆盖相邻车道。
function mirrorFace(mesh, mount, eye) {
  const center = new THREE.Vector3(...mount.center);
  const normal = new THREE.Vector3(...mount.normal).normalize();
  const right = new THREE.Vector3(0, 1, 0).cross(normal).normalize();
  const up = normal.clone().cross(right);
  const incident = center.clone().sub(eye).normalize();
  const axis = new THREE.Vector3(-1, mount.side ? -0.064 : -0.049, mount.side * 0.22).normalize();
  const orientation = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(-1, 0, 0), axis.sub(incident).normalize());
  const pose = new THREE.Matrix4().makeRotationFromQuaternion(orientation).setPosition(center);
  const inverse = pose.clone().invert();
  const { attributes, index } = mesh.geometry;
  const positions = [], uv = [];
  const v = new THREE.Vector3(), offset = new THREE.Vector3();
  // 仅保留原模型的平整镜片三角形，沿用异形镜壳边界，不盖住边框和转向灯。
  for (let i = 0; i < index.count; i += 3) {
    const start = positions.length;
    for (let k = 0; k < 3; k++) {
      v.fromBufferAttribute(attributes.position, index.getX(i + k)).applyMatrix4(mesh.matrixWorld);
      offset.subVectors(v, center);
      const x = offset.dot(right) / mount.width, y = offset.dot(up) / mount.height;
      if (Math.abs(offset.dot(normal)) > 0.002 || Math.abs(x) > 0.52 || Math.abs(y) > 0.52) break;
      v.addScaledVector(normal, 0.0015).applyMatrix4(inverse);
      positions.push(v.x, v.y, v.z);
      uv.push(0.5 + x, 0.5 + y);
    }
    const j = start / 3 * 2;
    if (positions.length !== start + 9 ||
        (uv[j + 2] - uv[j]) * (uv[j + 5] - uv[j + 1]) <= (uv[j + 4] - uv[j]) * (uv[j + 3] - uv[j + 1])) {
      positions.length = start;
      uv.length = start / 3 * 2;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  return { pose, geometry, side: mount.side, aspect: mount.width / mount.height };
}

// 导出的方向盘与固定仪表台共用网格。只分离完整落在轮圈区域的连通部件，保留拨杆和转向柱。
function extractWheel(mesh, pivot, bounds) {
  const { attributes, index } = mesh.geometry;
  const ids = new Int32Array(attributes.position.count);
  const inside = new Uint8Array(ids.length);
  const vertices = new Map(), v = new THREE.Vector3();
  function find(a) {
    while (a !== ids[a]) a = ids[a] = ids[ids[a]];
    return a;
  }
  for (let i = 0; i < ids.length; i++) {
    v.fromBufferAttribute(attributes.position, i).applyMatrix4(mesh.matrixWorld);
    // UV 接缝两侧是重复顶点，按 0.1 mm 空间精度合并编号。
    const key = [v.x, v.y, v.z].map(n => Math.round(n * 10000)).join();
    ids[i] = vertices.get(key) ?? i;
    vertices.set(key, ids[i]);
    inside[i] = bounds.containsPoint(v);
  }
  const ind = index.array;
  for (let i = 0; i < ind.length; i += 3) {
    const a = find(ind[i]);
    ids[find(ind[i + 1])] = a;
    ids[find(ind[i + 2])] = a;
  }
  for (let i = 0; i < ids.length; i++) if (!inside[i]) inside[find(i)] = 0;
  const fixed = [], moving = [];
  for (const i of ind) (inside[find(i)] ? moving : fixed).push(i);
  if (!moving.length) return;
  function subset(indices) {
    const geo = new THREE.BufferGeometry();
    for (const key in attributes) geo.setAttribute(key, attributes[key]);
    geo.setIndex(indices);
    return geo;
  }
  mesh.geometry = subset(fixed);
  const wheel = new THREE.Mesh(subset(moving), mesh.material);
  wheel.applyMatrix4(mesh.matrixWorld);
  pivot.attach(wheel);
}

// 只在 glTF 预加载时拆分一次。实例克隆后各自转向，镜片几何供同款车型共用。
export function prepareRoadCockpit(rig, livery) {
  const spec = roadCockpitFor(livery), sedan = spec === su7;
  const body = rig.getObjectByName(sedan ? "su7Body" : "u9Body");
  const pivot = new THREE.Group();
  pivot.name = "steeringWheel";
  pivot.position.set(...spec.wheel);
  body.add(pivot);
  rig.updateMatrixWorld(true);
  const box = sedan
    ? new THREE.Box3(new THREE.Vector3(0.295, 0.713, -0.583), new THREE.Vector3(0.495, 1.067, -0.182))
    : new THREE.Box3(new THREE.Vector3(0.201, 0.69, -0.57), new THREE.Vector3(0.423, 1.055, -0.157));
  let door, middle;
  const meshes = [];
  body.traverse(m => {
    if (!m.isMesh) return;
    const mat = m.material.name;
    if (sedan ? m.name === "Glass" : mat === "MAT_Glass") m.userData.cabinGlass = true;
    if (sedan ? m.name === "Object_31006_1" : m.name.startsWith("SM_Base_") && mat === "MAT_Details_MAT.013") door = m;
    if (sedan ? m.name === "interior009" : mat === "MAT_Details_MAT.009") middle = m;
    if (sedan ? m.name === "interior001" : mat === "MAT_Details_INT" || mat === "MAT_Details_MAT.009") meshes.push(m);
  });
  const eye = new THREE.Vector3(...spec.eye);
  spec.faces = spec.mirrors.map(m => mirrorFace(m.side ? door : middle, m, eye));
  for (const mesh of meshes) extractWheel(mesh, pivot, box);
  return rig;
}
