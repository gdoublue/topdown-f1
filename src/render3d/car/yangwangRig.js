import * as THREE from "three";
import { syncRoadSuspension } from "./roadCarRig.js";

// U9 的 MAT_Tire_Hub 是轮毂。外胎和胎壁由多块 Wheel 网格拼成，前后胎径也不同。
const ROLLING = /Hub|Wheel|Disk/i;
const CALIPER = /Tire_Brake/i;
const TREAD = /Wheel/i;

// 在预加载时测量一次。车身单独保留单位变换，悬挂动作不传给轮组。
export function makeYangwangTemplate(scene) {
  const rig = new THREE.Group(), body = new THREE.Group(), model = new THREE.Group();
  body.name = "u9Body";
  rig.add(body);
  body.add(model);
  model.rotation.y = Math.PI / 2;
  model.add(scene);
  const box = new THREE.Box3().setFromObject(model);
  const center = box.getCenter(new THREE.Vector3());
  const scale = 5.05 / (box.max.x - box.min.x);
  model.scale.setScalar(scale);
  model.position.set(-center.x * scale, 0, -center.z * scale);
  rig.updateMatrixWorld(true);

  const wheels = Array.from({ length: 4 }, () => ({
    tire: new THREE.Box3(), rotating: [], calipers: [],
  }));
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const rotates = materials.some(m => ROLLING.test(m.name));
    if (!rotates && !materials.some(m => CALIPER.test(m.name))) return;
    box.setFromObject(mesh, true);
    box.getCenter(center);
    const wheel = wheels[(center.x < 0 ? 2 : 0) + (center.z < 0 ? 1 : 0)];
    if (materials.some(m => TREAD.test(m.name))) wheel.tire.union(box);
    (rotates ? wheel.rotating : wheel.calipers).push(mesh);
  });

  if (wheels.some(w => w.tire.isEmpty())) throw new Error("U9 车模缺少外胎");
  model.position.y = -Math.min(...wheels.map(w => w.tire.min.y));
  rig.updateMatrixWorld(true);
  for (const { tire, rotating, calipers } of wheels) {
    const hub = new THREE.Group(), spin = new THREE.Group();
    spin.name = "u9Spin";
    tire.getCenter(hub.position);
    hub.position.y += model.position.y;
    hub.userData.radius = (tire.max.y - tire.min.y) / 2;
    rig.add(hub);
    hub.add(spin);
    // 卡钳随转向和悬挂运动，刹车盘随轮胎自转。
    for (const mesh of calipers) hub.attach(mesh);
    for (const mesh of rotating) spin.attach(mesh);
  }
  return rig;
}

const SUSPENSION = {
  maxRoll: 0.042, rollPerG: 0.022, pitchGain: 0.0015, dive: 0.030, squat: 0.024, response: 12,
};

export function syncYangwangSuspension(root, car, dt) {
  syncRoadSuspension(root, car, dt, SUSPENSION);
}
