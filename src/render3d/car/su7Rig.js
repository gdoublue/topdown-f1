import * as THREE from "three";
import { syncRoadSuspension } from "./roadCarRig.js";

// 原车模把每根轴的两只轮胎合成一个网格，四个刹车总成也共用一个网格。
// 按车身坐标分区，只拆索引，保留原始顶点和 UV。包围盒只统计该轮引用的顶点。
function splitWheels(mesh, parts) {
  const { attributes, index } = mesh.geometry;
  const pos = attributes.position;
  const buckets = [[], [], [], []];
  const v = new THREE.Vector3();
  for (let i = 0, n = index?.count ?? pos.count; i < n; i += 3) {
    const a = index ? index.getX(i) : i;
    const b = index ? index.getX(i + 1) : i + 1;
    const c = index ? index.getX(i + 2) : i + 2;
    v.set(pos.getX(a) + pos.getX(b) + pos.getX(c),
      pos.getY(a) + pos.getY(b) + pos.getY(c),
      pos.getZ(a) + pos.getZ(b) + pos.getZ(c)).multiplyScalar(1 / 3).applyMatrix4(mesh.matrixWorld);
    buckets[(v.x < 0 ? 2 : 0) + (v.z < 0 ? 1 : 0)].push(a, b, c);
  }
  buckets.forEach((indices, i) => {
    if (!indices.length) return;
    const geo = new THREE.BufferGeometry();
    for (const name in attributes) geo.setAttribute(name, attributes[name]);
    geo.setIndex(indices);
    geo.boundingBox = new THREE.Box3();
    for (const id of indices) geo.boundingBox.expandByPoint(v.fromBufferAttribute(pos, id));
    geo.boundingSphere = geo.boundingBox.getBoundingSphere(new THREE.Sphere());
    const part = new THREE.Mesh(geo, mesh.material);
    part.name = mesh.name;
    part.castShadow = true;
    part.applyMatrix4(mesh.matrixWorld);
    parts[i] = part;
  });
  mesh.removeFromParent();
}

// 只在预加载时装配一次，实例共享拆分后的几何体。车头朝 +X，轮轴沿 Z。
export function makeSu7Template(scene) {
  const box = new THREE.Box3().setFromObject(scene);
  const center = box.getCenter(new THREE.Vector3());
  const scale = 5.05 / (box.max.x - box.min.x);
  const wheels = [], brakes = [];
  const tireBounds = new THREE.Box3();
  scene.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = true;
    if (/^Wheel/i.test(o.name)) {
      wheels.push(o);
      // 旋转后的内饰等零件的包围盒角点可能远低于胎面，零高度只取真实轮胎顶点。
      tireBounds.expandByObject(o, true);
    } else if (/^ShaChe/i.test(o.name)) brakes.push(o);
  });
  if (tireBounds.isEmpty()) throw new Error("SU7 车模缺少轮胎");
  scene.scale.setScalar(scale);
  scene.position.set(-center.x, -tireBounds.min.y, -center.z).multiplyScalar(scale);
  const rig = new THREE.Group(), body = new THREE.Group();
  body.name = "su7Body";
  body.add(scene);
  rig.add(body);
  rig.updateMatrixWorld(true);

  const tires = [], calipers = [];
  for (const mesh of wheels) splitWheels(mesh, tires);
  for (const mesh of brakes) splitWheels(mesh, calipers);
  tires.forEach((tire, i) => {
    const hub = new THREE.Group(), spin = new THREE.Group();
    box.setFromObject(tire);
    box.getCenter(hub.position);
    hub.userData.radius = (box.max.y - box.min.y) * 0.5;
    hub.name = "su7Hub";
    spin.name = "su7Spin";
    rig.add(hub);
    hub.add(spin);
    spin.attach(tire);
    // 卡钳随轮心上下移动和转向，独立于轮胎自转。
    if (calipers[i]) hub.attach(calipers[i]);
  });
  return rig;
}

const SUSPENSION = {
  maxRoll: 0.055, rollPerG: 0.028, pitchGain: 0.0018, dive: 0.036, squat: 0.028, response: 11,
};

export function syncSu7Suspension(root, car, dt) {
  syncRoadSuspension(root, car, dt, SUSPENSION);
}
