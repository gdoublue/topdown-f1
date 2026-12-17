import assert from "node:assert/strict";
import * as THREE from "three";
import { prepareRoadCockpit, roadCockpitFor } from "../../src/render3d/car/roadCockpit.js";
import { aimMirror } from "../../src/render3d/mirrors.js";

// 使用各车型测试已加载的实际网格。换模型后即使车身能加载，也要能找到镜片和方向盘。
export function checkRoadCockpit(template, livery) {
  const rig = prepareRoadCockpit(template.clone(true), livery);
  const spec = roadCockpitFor(livery);
  const wheel = rig.getObjectByName("steeringWheel");
  assert.ok(wheel.children.some(m => m.geometry.index.count > 0));
  assert.ok(rig.getObjectsByProperty("isMesh", true).some(m => m.userData.cabinGlass));
  const eye = new THREE.Vector3(...spec.eye);
  const camera = new THREE.PerspectiveCamera();
  assert.deepEqual(spec.faces.map(m => m.side), [-1, 1, 0]);
  for (const { side, pose, geometry } of spec.faces) {
    const uv = geometry.attributes.uv;
    const bounds = new THREE.Box2();
    for (let i = 0; i < uv.count; i++) bounds.expandByPoint(new THREE.Vector2().fromBufferAttribute(uv, i));
    assert.ok(bounds.containsPoint(new THREE.Vector2(0.5, 0.5)));
    assert.ok(bounds.getSize(new THREE.Vector2()).x > 0.8);
    aimMirror(camera, pose, eye);
    const dir = camera.getWorldDirection(new THREE.Vector3());
    assert.ok(dir.x < -0.94 && dir.y < 0 && dir.y > -0.09);
    assert.ok(side ? dir.z * side > 0.18 : Math.abs(dir.z) < 1e-5);
  }
}
