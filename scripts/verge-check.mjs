// node --test scripts/verge-check.mjs
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import * as G from "../src/track/geometry.js";
import { TRACKS } from "../src/track/tracks.js";
import { BANK_EXTENSION, KERB_WIDTH, kerbAt, surfaceAt } from "../src/track/surface.js";
import { pitHeight, pitLocal, pitOpening, pitWorld } from "../src/track/pitLane.js";
import { FORMULA, TRUCK, ROAD_EV, SPORT_EV } from "../src/car/handling.js";
import { syncCarPose } from "../src/render3d/car/shared.js";
import {
  buildGround, buildKerbs, contactFloor, prepareGroundSampler, sampleGroundMeshY,
} from "../src/render3d/track/props.js";

function setup(id) {
  G.switchTrack(id);
  prepareGroundSampler();
  return buildGround(null);
}

function point(i, side, d) {
  const offset = side * (G.hw[i] + d);
  return {
    x: G.pts[i].x + G.nor[i].x * offset,
    z: G.pts[i].y + G.nor[i].y * offset,
    height: G.roadElev(i, side * (G.hw[i] + Math.min(d, BANK_EXTENSION))) + 0.05,
  };
}

for (const { id } of TRACKS) {
  test(id + " 两侧草肩贴合路面、路缘和维修道外沿，紧弯没有翻面", () => {
    const ground = setup(id);
    const { index, attributes } = ground.children.at(-1).geometry;
    const pos = attributes.position;
    for (let k = 0; k < index.count; k += 3) {
      const a = index.getX(k), b = index.getX(k + 1), c = index.getX(k + 2);
      const area = (pos.getZ(b) - pos.getZ(a)) * (pos.getX(c) - pos.getX(a))
        - (pos.getX(b) - pos.getX(a)) * (pos.getZ(c) - pos.getZ(a));
      assert.ok(area > 0, "草肩三角形翻面 " + k / 3);
    }

    const pit = G.pitLane;
    for (const side of [-1, 1]) {
      for (let i = 0; i < (G.isLinear ? G.N - 1 : G.N); i++) {
        const j = (i + 1) % G.N;
        const edge = kerbAt(i, side) ? KERB_WIDTH : 0;
        for (const d of [edge + 0.01, edge + 0.7]) {
          const a = point(i, side, d), b = point(j, side, d);
          const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2;
          if (side === pit?.side && (pitOpening(pit, G.cumDist[i]) || pitOpening(pit, G.cumDist[j]))) {
            const { u } = pitLocal(pit, x, z);
            if (u >= pit.start && u <= pit.end) continue;
          }
          const delta = sampleGroundMeshY(x, z) - (a.height + b.height) / 2;
          assert.ok(Math.abs(delta) < 0.015, [side, i, d, delta].join(", "));
        }
      }
    }
    for (const r of pit.rows) {
      const p = pitWorld(pit, r.u, r.outer + 0.01);
      const dy = sampleGroundMeshY(p.x, p.y) - pitHeight(pit, r, r.outer) - 0.05;
      assert.ok(Math.abs(dy) < 0.006, "维修道 " + r.u + " m 处高差 " + dy);
    }
    if (G.isLinear) {
      for (const i of [0, G.N - 1]) {
        const p = G.pts[i], d = i === 0 ? -0.1 : 0.1;
        assert.ok(Math.abs(sampleGroundMeshY(p.x + G.tan[i].x * d, p.y + G.tan[i].y * d) - 0.05) < 0.005);
      }
    }
  });
}

test("左右轮分别压路缘和草地时，车身中心来回越界不会切换整车高度", () => {
  setup("dragstrip");
  buildKerbs();
  const i = G.indexAtDistance(1750);
  for (const [chassis, body] of [["formula", FORMULA], ["truck", TRUCK], ["roadEV", ROAD_EV], ["sportEV", SPORT_EV]]) {
    const root = new THREE.Group();
    if (body === ROAD_EV || body === SPORT_EV) root.userData.wheelSupport = body;
    const car = { perf: { chassis }, angle: 0, nearIdx: i, trackS: G.cumDist[i], x: G.pts[i].x };
    for (const side of [-1, 1]) {
      let prev;
      for (let step = -20; step <= 60; step++) {
        const d = G.hw[i] + KERB_WIDTH + (20 - Math.abs(step - 20)) / 100;
        car.y = G.pts[i].y + side * d;
        car.surf = surfaceAt({ i, d, s: car.trackS }, car.x, car.y);
        syncCarPose(root, car, 1 / 30);
        if (prev != null) assert.ok(Math.abs(car.visY - prev) < 0.001, chassis);
        prev = car.visY;
        for (const lat of [-body.rearZ, body.rearZ]) {
          const tire = root.localToWorld(new THREE.Vector3(body.rearX, 0, lat));
          const gap = tire.y - contactFloor(tire.x, tire.z);
          assert.ok(gap >= -0.001 && gap < 0.007, chassis + " 后轮离地 " + gap);
        }
      }
    }
  }
});
