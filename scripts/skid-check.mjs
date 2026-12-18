// node --test scripts/skid-check.mjs
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import * as fx from "../src/game/effects.js";
import { initEffects3D, updateEffects3D } from "../src/render3d/effects3d.js";
import { projectSkid } from "../src/render3d/skidProjection.js";
import {
  asphaltGeometry, prepareGroundSampler, registerPavement, registerSkidSurface,
} from "../src/render3d/track/props.js";
import { switchTrack, pts, tan, nor, roadElev, indexAtDistance } from "../src/track/geometry.js";

function vertices(s) {
  const result = [];
  projectSkid(s, (x, y, z, side, t) => result.push({ x, y, z, side, t }));
  return result;
}

function areaXZ(points) {
  let sum = 0;
  for (let i = 0; i < points.length; i += 3) {
    const a = points[i], b = points[i + 1], c = points[i + 2];
    sum += ((b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z)) / 2;
  }
  return sum;
}

test("横坡和纵坡同时变化时，胎肩和每个小三角形内部都贴在渲染网格上", () => {
  for (const [id, distance] of [["shanghai", 4837], ["spa", 3365], ["stadiumring", 1170]]) {
    switchTrack(id);
    prepareGroundSampler();
    const asphalt = asphaltGeometry();
    registerSkidSurface(asphalt);
    const mesh = new THREE.Mesh(asphalt);
    const ray = new THREE.Raycaster();
    ray.ray.direction.set(0, -1, 0);
    const i = indexAtDistance(distance);
    const point = t => ({
      x: pts[i].x + nor[i].x * 3.7 + tan[i].x * t,
      y: pts[i].y + nor[i].y * 3.7 + tan[i].y * t,
    });
    fx.clearEffects();
    // 故意只给一个轮心高度，让整段跨过网格的横向接缝和对角线。
    fx.addSkid(point(-1.5), point(1.5), 0.9, 0.42, roadElev(i, 3.7));
    const points = vertices(fx.skids[0]);
    assert.ok(points.length > 6, id);
    assert.ok(Math.abs(areaXZ(points) - 3 * 0.42 * 1.08) < 1e-6, id);
    for (let k = 0; k < points.length; k += 3) {
      const tri = points.slice(k, k + 3);
      const center = new THREE.Vector3();
      for (const v of tri) center.add(v);
      center.divideScalar(3);
      for (const p of [...tri, center]) {
        ray.ray.origin.set(p.x, 200, p.z);
        const hit = ray.intersectObject(mesh, false)[0];
        assert.ok(hit && Math.abs(hit.point.y - p.y) < 0.0001, id);
      }
    }
  }
});

function flat(x, height) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute([
    x, height, 0, x, height, 8, 8, height, 8, 8, height, 0,
  ], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return geo;
}

test("路肩和下层铺装分开贴合，跨网格不重复，立交另一层不落印", () => {
  prepareGroundSampler();
  registerPavement(flat(0, 0));
  registerSkidSurface(flat(0, 7));
  registerSkidSurface(flat(4, 0.125));
  fx.clearEffects();
  fx.addSkid({ x: 3, y: 4 }, { x: 5, y: 4 }, 0.9, 0.4);
  const points = vertices(fx.skids[0]);
  assert.ok(Math.abs(areaXZ(points) - 2 * 0.4 * 1.08) < 1e-7);
  for (const p of points) {
    assert.ok(p.y === 0 ? p.x <= 4 : p.y === 0.125 && p.x >= 4);
    assert.ok(Math.abs(p.side - (p.z - 4) / 0.216) < 1e-7);
    assert.ok(Math.abs(p.t - (p.x - 3) / 2) < 1e-7);
  }
});

test("连续追加、回收、换场和清空胎印池时只绘制存活段", () => {
  prepareGroundSampler();
  registerSkidSurface(flat(0, 0));
  fx.clearEffects();
  const scene = new THREE.Scene();
  initEffects3D(scene);
  const mesh = scene.children.find(m => m.material.uniforms.uClock);
  for (let batch = 0; batch < 24; batch++) {
    for (let i = 0; i < 1000; i++) {
      fx.addSkid({ x: 1, y: 4 }, { x: 2, y: 4 }, 0.8, 0.4, 0, 0, 0.5, { heat: batch / 24 });
    }
    fx.updateEffects(0.1);
    updateEffects3D([], 0);
    const { attributes, drawRange: { start, count } } = mesh.geometry;
    assert.equal(count, fx.skids.length * 6);
    assert.ok(start + count <= attributes.position.count);
    for (const [index, s] of [[start, fx.skids[0]], [start + count - 1, fx.skids.at(-1)]]) {
      assert.ok(Math.abs(attributes.aMeta.getZ(index) - s.heat) < 1e-6);
      assert.ok(Math.abs(attributes.aExpiry.getX(index) - mesh.material.uniforms.uClock.value - s.life) < 1e-6);
    }
  }
  const data = mesh.geometry.attributes.position.data, version = data.version;
  fx.updateEffects(1);
  updateEffects3D([], 0);
  assert.equal(data.version, version);
  const beforeExpiry = fx.skids.length;
  // 现有橡胶印寿命为 125 秒，推进到首批过期、末批尚存的时刻。
  fx.updateEffects(123);
  updateEffects3D([], 0);
  assert.ok(fx.skids.length > 0 && fx.skids.length < beforeExpiry);
  assert.equal(mesh.geometry.drawRange.count, fx.skids.length * 6);
  assert.equal(data.version, version);
  prepareGroundSampler();
  registerSkidSurface(flat(0, 0.5));
  updateEffects3D([], 0);
  assert.equal(mesh.geometry.attributes.position.getY(mesh.geometry.drawRange.start), 0.5);
  fx.clearEffects();
  updateEffects3D([], 0);
  assert.equal(mesh.visible, false);
});
