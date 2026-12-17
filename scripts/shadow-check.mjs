// node --test scripts/shadow-check.mjs
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createShadowController, shadowInView } from "../src/render3d/shadows.js";

test("画外赛车向画内投影时仍可见，向外或平行远离视野时可跳过", () => {
  const camera = new THREE.OrthographicCamera(-10, 10, 8, -8, 1, 100);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(camera.projectionMatrix);
  const center = new THREE.Vector3(16, 0, -10);
  assert.ok(shadowInView(frustum, center, new THREE.Vector3(-1, -0.3, 0)));
  assert.ok(!shadowInView(frustum, center, new THREE.Vector3(1, -0.3, 0)));
  assert.ok(!shadowInView(frustum, center, new THREE.Vector3(0, -1, 0)));
  assert.ok(!shadowInView(frustum, center, new THREE.Vector3(-0.1, -1, 0)));
  assert.ok(shadowInView(frustum, center.setX(12), new THREE.Vector3(1, -1, 0)));
});

test("静止发车格可复用阴影，车手镜面、转向、换场、起步会刷新", () => {
  const controller = createShadowController();
  const camera = new THREE.PerspectiveCamera(55, 2, 0.1, 500);
  const sun = new THREE.DirectionalLight();
  sun.shadow.map = {};
  const car = { speed: 0 };
  const root = new THREE.Group(), body = new THREE.Mesh(), glass = new THREE.Mesh();
  root.userData = { modelId: "f1", headGroup: new THREE.Group(), steerVis: 0, distant: false };
  root.add(body, glass);
  body.castShadow = true;
  root.position.z = 20;
  root.updateMatrixWorld();
  const vehicles = new Map([[car, root]]);
  const refresh = (grid = true, mirrors = false) => controller.update(camera, sun, vehicles, grid, mirrors);
  assert.ok(refresh());
  assert.equal(body.castShadow, false);
  assert.ok(!refresh());
  assert.ok(refresh(true, true));
  assert.ok(body.castShadow && !glass.castShadow);
  root.position.z = -20;
  root.updateMatrixWorld();
  assert.ok(refresh());
  assert.ok(!refresh());
  root.userData.steerVis = 0.2;
  assert.ok(refresh());
  controller.invalidate();
  assert.ok(refresh());
  assert.ok(!refresh());
  camera.position.x = 1;
  assert.ok(refresh());
  car.speed = 0.01;
  assert.ok(refresh());
  assert.ok(refresh(false));
  assert.ok(refresh(false));
});
