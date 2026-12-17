// node --test scripts/su7-check.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { makeSu7Template, syncSu7Suspension } from "../src/render3d/car/su7Rig.js";
import { registerSkidSurface } from "../src/render3d/track/props.js";
import { checkRoadCockpit } from "./lib/check-road-cockpit.mjs";

// 直接解码游戏内的压缩车模。只测几何，去掉需要浏览器解码的车漆贴图。
const url = new URL("../public/models/su7/sm_car.gltf", import.meta.url);
const data = JSON.parse(await readFile(url, "utf8"));
data.materials = data.materials.map(({ name }) => ({ name }));
const bytes = await readFile(new URL(data.buffers[0].uri, url));
data.buffers[0].uri = "data:application/octet-stream;base64," + bytes.toString("base64");
globalThis.ProgressEvent ??= class extends Event {};
const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(data, "");
const template = makeSu7Template(scene);

test("SU7 分离方向盘和车窗，三块镜片覆盖同侧后方与正后方", () => {
  checkRoadCockpit(template, "su7ultra");
});

function tireBottom(hub) {
  const tire = hub.getObjectByName("su7Spin").children[0];
  const { attributes, index } = tire.geometry;
  const p = new THREE.Vector3();
  let bottom = Infinity;
  for (const id of index.array) {
    bottom = Math.min(bottom, p.fromBufferAttribute(attributes.position, id).applyMatrix4(tire.matrixWorld).y);
  }
  return bottom;
}

test("SU7 以真实胎底为零点，每个轮组绕自己的轴线转动", () => {
  const rig = template.clone(true);
  const hubs = rig.children.filter(o => o.name === "su7Hub");
  assert.equal(hubs.length, 4);
  rig.updateMatrixWorld(true);
  for (const hub of hubs) {
    assert.ok(Math.abs(tireBottom(hub)) < 0.001);
    const caliper = hub.getObjectByName("ShaChe");
    assert.equal(caliper.parent, hub);
    if (hub.position.x > 0) hub.rotation.y = 0.41;
    for (let i = 0; i < 16; i++) {
      hub.getObjectByName("su7Spin").rotation.z = i * Math.PI / 8;
      hub.updateMatrixWorld(true);
      assert.ok(Math.abs(tireBottom(hub)) < 0.002);
    }
  }
});

test("SU7 单轮压上路肩时，制动点头和过弯侧倾不带离其他轮胎", () => {
  const rig = template.clone(true);
  const body = rig.getObjectByName("su7Body");
  const hubs = rig.children.filter(o => o.name === "su7Hub");
  const contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(5.9, 3.2, 4, 4).rotateX(-Math.PI / 2));
  rig.userData = { body, hubs, contactShadow };
  const step = new THREE.PlaneGeometry(0.8, 0.8).rotateX(-Math.PI / 2).translate(1.5, 0.05, 0.8);
  registerSkidSurface(step);
  for (const accel of [-14, 12]) {
    syncSu7Suspension(rig, { steer: 0.5, gLat: 1.2, accel }, 0.5);
    rig.updateMatrixWorld(true);
    assert.ok(body.rotation.x < 0 && body.rotation.z * accel > 0);
    for (const hub of hubs) {
      const height = hub.position.x > 0 && hub.position.z > 0 ? 0.05 : 0;
      const gap = tireBottom(hub) - height;
      assert.ok(gap <= 0 && gap > -0.007);
    }
  }
});
