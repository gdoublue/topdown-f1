// node --test scripts/contact-check.mjs
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import * as G from "../src/track/geometry.js";
import { barrierLine } from "../src/track/barriers.js";
import { carContact, applyCarContact, CAR_LENGTH, CAR_WIDTH } from "../src/car/contact.js";
import { resolveWallContact } from "../src/car/wallContact.js";
import { nearestIndex, resolveCarCollisions } from "../src/car/physics.js";
import * as fx from "../src/game/effects.js";
import { impactMotion } from "../src/game/impacts.js";
import { impactSample } from "../src/game/impactAudio.js";
import { initEffects3D, updateEffects3D } from "../src/render3d/effects3d.js";

const car = (x, speed, y = 0, angle = 0) => ({ x, y, speed, angle });

test("追尾看相对速度，交换解算顺序后前车仍不被顶加速", () => {
  for (const reverse of [false, true]) {
    const front = car(5.5, 58), rear = car(0, 60);
    const [a, b] = reverse ? [front, rear] : [rear, front];
    const hit = carContact(a, b);
    assert.equal(hit.closing, 2);
    assert.equal(hit.slip, 0);
    applyCarContact(a, b, hit);
    assert.equal(front.speed, 58);
    assert.ok(rear.speed < 60 && rear.speed >= 58);
  }
  const a = car(0, 30), b = car(5.5, 30, 0, Math.PI);
  applyCarContact(a, b, carContact(a, b));
  assert.equal(a.speed, 0);
  assert.equal(b.speed, 0);
  assert.equal(carContact(car(0, 10), car(5.7, 10)), null);
});

test("倒车撞到静止车时，倒车的一方减速，静止车不会被推入倒挡", () => {
  const parked = car(0, 0), backing = car(5.5, -5);
  applyCarContact(parked, backing, carContact(parked, backing), true);
  assert.equal(parked.speed, 0);
  assert.equal(backing.speed, -5);
  applyCarContact(backing, parked, carContact(backing, parked), true);
  assert.ok(backing.speed > -5 && backing.speed <= 0);
  assert.equal(parked.speed, 0);
});

test("偏心侧擦产生横摆，联机只对本车施加冲量", () => {
  const a = { ...car(0, 35), slideV: 2.5 }, b = car(1.6, 22, 1.92);
  const before = { ...b }, h = carContact(a, b);
  assert.equal(h.ny, 1);
  assert.equal(h.closing, 2.5);
  assert.equal(h.slip, 13);
  applyCarContact(a, b, h, true);
  assert.ok(a.contactYaw < 0 && a.slideV < 2.5 && a.speed > 34);
  assert.deepEqual(b, before);
  for (const key of ["retired", "finished", "ghostHidden"]) {
    resolveCarCollisions([a, { ...b, [key]: true }], { addContact: () => assert.fail(key) });
  }
});

test("连续刮擦合并子步、保留峰值，一秒内仅触发一次冲击和多段摩擦", () => {
  fx.clearEffects();
  const a = car(0, 55), b = car(5.5, 30);
  const hit = { ...carContact(a, b), slip: 14 };
  let strikes = 0, rubs = 0;
  for (let i = 0; i < 60; i++) {
    fx.addContact(a, b, { ...hit, closing: i ? 25 : 2 });
    fx.addContact(a, b, hit);
    fx.updateEffects(1 / 60);
    if (!i) {
      assert.ok(fx.impacts[0].strike > 0.8);
      assert.ok(impactMotion(a).x > 0 && impactMotion(b).x < 0);
    }
    for (const h of fx.impacts) {
      strikes += Number(h.strike > 0);
      rubs += Number(h.rub > 0);
    }
  }
  assert.equal(strikes, 1);
  assert.ok(rubs >= 9 && rubs <= 12);
  assert.equal(impactMotion(a), null);
  fx.clearEffects();
});

test("轻触不产生碎片，重撞仅发射一次，重新开局清空碎片和回摆", () => {
  const scene = new THREE.Scene();
  initEffects3D(scene);
  const debris = scene.getObjectByName("collision-debris");
  const a = car(0, 31), b = car(5.5, 30);
  for (const speed of [31, 65]) {
    fx.clearEffects();
    a.speed = speed;
    fx.addContact(a, b, carContact(a, b));
    fx.updateEffects(1 / 60);
    updateEffects3D([], 1 / 60);
    const count = debris.count;
    assert.equal(count > 0, speed === 65);
    updateEffects3D([], 1 / 60);
    assert.equal(debris.count, count);
    assert.ok(debris.instanceMatrix.array.every(Number.isFinite));
  }
  fx.clearEffects();
  updateEffects3D([], 1 / 60);
  assert.equal(debris.count, 0);
  assert.equal(impactMotion(a), null);
});

test("材质共振可区分，各层音频无削波且首尾归零", () => {
  const waveforms = new Set();
  for (const material of ["car", "rail", "concrete", "padding"]) {
    for (const layer of ["hit", "crack", "rub"]) {
      const data = impactSample(48000, material, layer);
      assert.ok(data.every(v => Number.isFinite(v) && Math.abs(v) < 1));
      assert.ok(data[0] === 0 && data.at(-1) === 0);
      assert.ok(data.some(v => Math.abs(v) > 0.03));
      if (layer === "hit") waveforms.add(data.slice(100, 140).join());
    }
  }
  assert.equal(waveforms.size, 4);
});

test("七条赛道逐段检查左右墙，垂直撞墙及斜擦后车头均在墙内", () => {
  for (const id of ["shanghai", "spa", "silverstone", "redbullring", "monza", "dragstrip", "stadiumring"]) {
    G.switchTrack(id);
    for (const side of [-1, 1]) {
      const wall = barrierLine(side);
      for (let i = 0; i < G.N; i++) {
        const a = wall[i], b = wall[(i + 1) % G.N];
        if (a.open) continue;
        const theta = Math.atan2(b.y - a.y, b.x - a.x);
        const nx = -Math.sin(theta) * side, ny = Math.cos(theta) * side;
        for (const angle of [Math.PI / 2, 0.24]) {
          // 从前翼刚触到墙段中点的位置向前、向后各走 0.7 m。
          const yaw = theta + side * angle, ca = Math.cos(yaw), sa = Math.sin(yaw);
          const off = angle === Math.PI / 2 ? 0 : side * CAR_WIDTH / 2;
          const px = (a.x + b.x) / 2 - CAR_LENGTH * ca / 2 + off * sa;
          const py = (a.y + b.y) / 2 - CAR_LENGTH * sa / 2 - off * ca;
          const x = px - ca * 0.7, y = py - sa * 0.7;
          const c = car(px + ca * 0.7, 55, py + sa * 0.7, yaw);
          let hit;
          resolveWallContact(c, x, y, nearestIndex(x, y, i), { addContact: (c, b, h) => { hit = h; } });
          assert.ok(hit && c.speed < 55 && c.speed >= 0, [id, side, i].join("/"));
          assert.ok((c.x - px) * nx + (c.y - py) * ny < 0.02, [id, side, i].join("/"));
        }
      }
    }
  }
});
