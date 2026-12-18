// node --test scripts/front-suspension-check.mjs
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { FORMULA } from "../src/car/handling.js";
import { syncFrontWheels } from "../src/render3d/car/shared.js";
import { createFrontSuspension, frontUpright, syncFrontSuspension } from "../src/render3d/car/frontSuspension.js";

const radius = 0.36;

test("前悬架随车身俯仰和两轮独立转向，连杆两端始终留在各自的安装座里", () => {
  const chassis = new THREE.Group();
  const wheels = { steer: [1, -1].map(side => {
    const group = new THREE.Group();
    group.position.set(FORMULA.frontX, radius, side * FORMULA.frontZ);
    return { front: true, group, seals: new THREE.Mesh(frontUpright(radius, side).details) };
  }) };
  const root = { userData: { wheels } };
  const mesh = createFrontSuspension(chassis, wheels, new THREE.MeshBasicMaterial());
  assert.equal(mesh.count, 12);
  const mounts = [];
  for (const turn of [0, 0.5, -0.5, 1, -1]) {
    chassis.rotation.set(turn * 0.035, 0, -turn * 0.025);
    chassis.position.y = -Math.abs(turn) * 0.008;
    syncFrontWheels(root, { wheelAngle: FORMULA.lock * turn }, {});
    syncFrontSuspension(mesh, chassis, wheels);
    for (let i = 0; i < mesh.count; i++) {
      const { group, seals } = wheels.steer[Math.floor(i / 6)];
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(i, matrix);
      assert.ok(matrix.determinant() > 0);
      const a = new THREE.Vector3().applyMatrix4(matrix);
      const b = new THREE.Vector3(0, 0, 1).applyMatrix4(matrix);
      const inner = chassis.worldToLocal(a.clone());
      const outer = group.worldToLocal(b);
      if (!turn) mounts.push({ inner, outer });
      assert.ok(inner.distanceTo(mounts[i].inner) < 1e-6);
      assert.ok(outer.distanceTo(mounts[i].outer) < 1e-6);

      // 从车身端沿杆的中心线射向轮端，应先穿过密封套，再抵达铰点。
      const origin = group.worldToLocal(a);
      const direction = outer.clone().sub(origin);
      const length = direction.length();
      const ray = new THREE.Raycaster(origin, direction.normalize(), 0, length);
      const hit = ray.intersectObject(seals)[0];
      assert.ok(hit && length - hit.distance > 0.005, `第 ${i + 1} 根杆件脱离支座，转向 ${turn}`);
    }
  }
});

test("左右轮的轮眉、风道和支座避开旋转胎壁，远景模型保留间隙", () => {
  for (const side of [-1, 1]) {
    const { carbon, details, distant } = frontUpright(radius, side);
    for (const part of [...carbon, details, ...distant]) {
      const pos = part.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const r = Math.hypot(pos.getX(i), pos.getY(i));
        const d = -side * pos.getZ(i);
        if (r >= radius * 0.63 * 0.96 && r < radius + 0.01) {
          assert.ok(d > FORMULA.frontW * 0.5 + 0.004);
        }
      }
    }
    const ray = new THREE.Raycaster(new THREE.Vector3(0.28, 0.078, -side * 0.199), new THREE.Vector3(-1, 0, 0));
    const hit = ray.intersectObject(new THREE.Mesh(details))[0];
    assert.ok(hit && hit.point.x < 0.21 && hit.point.x > 0.16, "从进气口应看到风道内壁");
  }
});
