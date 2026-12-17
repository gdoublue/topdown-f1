// node --test scripts/yangwang-check.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { bindRoadWheels, rollRoadWheels } from "../src/render3d/car/roadCarRig.js";
import { makeYangwangTemplate, syncYangwangSuspension } from "../src/render3d/car/yangwangRig.js";
import { registerSkidSurface } from "../src/render3d/track/props.js";
import { checkRoadCockpit } from "./lib/check-road-cockpit.mjs";

// 保留游戏 GLB 的实际网格和材质名，跳过需要浏览器解码的贴图。
const bytes = await readFile(new URL("../public/models/u9/u9.glb", import.meta.url));
const loader = new GLTFLoader();
loader.register(({ json }) => {
  json.materials = json.materials.map(({ name }) => ({ name }));
  return { name: "geometryOnly" };
});
const { scene } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), "");
const template = makeYangwangTemplate(scene);

test("U9 分离方向盘和车窗，三块镜片覆盖同侧后方与正后方", () => {
  checkRoadCockpit(template, "yangwang");
});

function instance() {
  const rig = template.clone(true);
  const u = rig.userData;
  u.body = rig.getObjectByName("u9Body");
  bindRoadWheels(u, rig.getObjectsByProperty("name", "u9Spin"));
  u.contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(5.9, 3.2, 4, 4).rotateX(-Math.PI / 2));
  return rig;
}

test("U9 按外胎实测前后轮滚动半径，卡钳跟随转向但不自转", () => {
  const { hubs, steerNodes, spinNodes } = instance().userData;
  assert.equal(hubs.length, 4);
  assert.equal(steerNodes.length, 2);
  rollRoadWheels(spinNodes, { speed: 20 }, 0.05);
  for (const spin of spinNodes) {
    const hub = spin.parent;
    const front = hub.position.x > 0;
    const radius = hub.userData.radius;
    assert.ok(Math.abs(radius - (front ? 0.369 : 0.388)) < 0.003);
    assert.equal(steerNodes.includes(hub), front);
    assert.ok(Math.abs(spin.rotation.z * radius + 1) < 1e-6);
    assert.ok(hub.children.some(m => m.material?.name === "MAT_Tire_Brake"));
    assert.ok(spin.children.some(m => m.material?.name === "MAT_Tire_Disk"));
  }
});

test("U9 加速、重刹带转向及单轮压路肩时，旋转一周的胎面保持贴地", () => {
  const rig = instance();
  const { body, hubs, spinNodes, steerNodes } = rig.userData;
  for (const hub of steerNodes) hub.rotation.y = 0.13;
  const step = new THREE.PlaneGeometry(0.85, 0.85).rotateX(-Math.PI / 2).translate(1.36, 0.05, 0.87);
  const box = new THREE.Box3();
  for (const accel of [12, -13]) {
    if (accel < 0) registerSkidSurface(step);
    syncYangwangSuspension(rig, { accel, steer: 0.41, gLat: 1.2 }, 0.5);
    assert.ok(body.rotation.z * accel > 0 && body.rotation.x < 0);
    for (let frame = 0; frame < 36; frame++) {
      for (const spin of spinNodes) spin.rotation.z = frame * Math.PI / 18;
      rig.updateMatrixWorld(true);
      for (const hub of hubs) {
        const height = accel < 0 && hub.position.x > 0 && hub.position.z > 0 ? 0.05 : 0;
        const gap = box.setFromObject(hub, true).min.y - height;
        assert.ok(gap <= 0 && gap > -0.007, `胎底离地 ${gap * 1000} mm`);
      }
    }
  }
});
