// node --test scripts/kart-check.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import * as THREE from "three";
import { AI_CONFIGS, applyCarConfig, rosterForPlayer } from "../src/game/ai.js";
import { carPreview, getCarStats } from "../src/ui/menu/menuData.js";
import { chassisFor, KART, wheelContacts, wheelYaw } from "../src/car/handling.js";
import { KART_POSE as pose, kartPitchTarget } from "../src/car/kartPose.js";
import * as fx from "../src/game/effects.js";
import { createKartSkidFlames } from "../src/render3d/kartSkid.js";
import { KART_EXHAUST, kartJetPower, kartSkidMeta, snapshotThrottle } from "../src/car/kartEffects.js";
import { carContact, footprint } from "../src/car/contact.js";
import { createCar, stepCar } from "../src/car/physics.js";
import { switchTrack } from "../src/track/geometry.js";
import { kartBodyGeometry, tyreRadius } from "../src/render3d/car/kartBody.js";
import { createDriver, driverGeometry, syncDriver } from "../src/render3d/car/kartDriver.js";
import { setDriverView } from "../src/render3d/car/kart.js";
import { createKartJet, syncKartJet, disposeKartJet } from "../src/render3d/car/kartJet.js";

const cfg = AI_CONFIGS.find(c => c.id === "qq-kart");
const make = () => applyCarConfig(createCar(0), cfg);

test("新手板车按需参赛，车库展示实际的 D 级卡丁车和预览图", () => {
  assert.ok(!rosterForPlayer(AI_CONFIGS, "smooth-cruiser").includes(cfg));
  assert.ok(rosterForPlayer(AI_CONFIGS, cfg.id).includes(cfg));
  const stats = getCarStats(cfg);
  assert.equal(stats.grade, "D");
  assert.equal(stats.category, "卡丁车");
  assert.equal(stats.vmax, 218);
  assert.ok(existsSync(new URL("../public/" + carPreview(cfg), import.meta.url)));
  assert.equal(make().driverShort, "小橘子");
  assert.equal(make().number, "8");
});

test("直线赛静止全油门，0–180 km/h 约 4.18 秒，5 秒内突破 200，平跑稳定在 218 km/h", () => {
  switchTrack("dragstrip");
  const car = make(), input = { up: true, steer: 0, brake: 0 };
  const fx = { addSkid() {}, addDust() {} };
  let time180, time200;
  for (let i = 1; i <= 120 * 15; i++) {
    stepCar(car, 1 / 120, input, fx);
    if (car.speed >= 50) time180 ??= i / 120;
    if (car.speed > 200 / 3.6) time200 ??= i / 120;
    assert.ok(car.speed * 3.6 <= 218.001);
  }
  assert.ok(Math.abs(time180 - 4.18) <= 1 / 120, time180);
  assert.ok(time200 > time180 && time200 <= 5, time200);
  assert.ok(Math.abs(car.speed * 3.6 - 218) < .01);
  assert.ok(kartJetPower(car) > .99);
  for (let i=0; i<60; i++) stepCar(car, 1/120, { brake: 2, steer: 0 }, fx);
  assert.ok(car.speed < 200/3.6);
  assert.equal(kartJetPower(car), 0);
});

test("右下单喷口跟随油门开度，轻油、松油和刹车都不喷，各车与联机回放独立", () => {
  const chassis = new THREE.Group();
  const jet = createKartJet(chassis), other = createKartJet(new THREE.Group());
  assert.equal(jet.plume.parent, chassis);
  assert.deepEqual(jet.plume.position.toArray(), [KART_EXHAUST.x, KART_EXHAUST.y, KART_EXHAUST.z]);
  assert.ok(KART_EXHAUST.x < -.95 && KART_EXHAUST.y < .15 && KART_EXHAUST.z > .16);
  const ctx = { stepDt: 1/60, ghostA: 1 };
  const car = { livery: "kart", inUp: true };
  for (const kmh of [0, 32, 180, 200, 218]) {
    car.speed = kmh/3.6;
    for (const gas of [0, .2, .74, .75, .97, 1]) {
      car.throttlePress = gas;
      syncKartJet(jet, car, ctx);
      assert.equal(jet.plume.visible, gas >= .75);
      assert.equal(jet.halo.visible, gas >= .75);
      assert.equal(snapshotThrottle(car), jet.plume.visible);
      assert.equal(kartJetPower({ isRemote: true, inUp: snapshotThrottle(car) }) > 0, jet.plume.visible);
      assert.equal(other.plume.visible, false);
    }
  }
  syncKartJet(other, car, { ...ctx, ghostA: .5 });
  assert.equal(jet.uniforms.alpha.value, 1);
  assert.equal(other.uniforms.alpha.value, .5);
  for (const stop of [{ inUp: false }, { inBrake: 1 }, { braking: true }, { retired: true }, { crash: {} }]) {
    syncKartJet(jet, { ...car, ...stop }, ctx);
    assert.ok(!jet.halo.visible && !jet.plume.visible);
  }
  assert.equal(snapshotThrottle({ livery: "su7", inUp: true, throttlePress: .2 }), true);
  disposeKartJet(jet);
  disposeKartJet(other);
});

test("后轮火焰只沿实际胎印生成，起步空转无需刹车，高速无印不亮，重刹收油时独立点亮", () => {
  switchTrack("dragstrip");
  fx.clearEffects();
  const car = make();
  const flames = createKartSkidFlames();
  function drive(n, throttle, brake = 0) {
    for (let i=0; i<n; i++) {
      stepCar(car, 1/120, { up: !!throttle, steer: 0, throttle, brake }, fx);
      fx.updateEffects(1/120);
    }
    flames.update();
    return flames.mesh.visible;
  }
  assert.equal(drive(54, 1), true);
  assert.equal(car.braking, false);
  assert.ok(car.speed < 10 && kartJetPower(car) > .99);
  assert.equal(drive(820, 1), false);
  assert.ok(car.speed > 200/3.6 && kartJetPower(car) > .99);
  assert.equal(drive(36, .2), false);
  assert.ok(car.speed > 200/3.6 && kartJetPower(car) === 0);
  assert.equal(drive(36, 0, 2), true);
  assert.equal(kartJetPower(car), 0);
  assert.deepEqual(new Set(fx.skids.map(s=>s.kartSide)), new Set([0,1,-1]));
  const remaining = fx.skids.length;
  fx.updateEffects(.2);
  flames.update();
  assert.ok(!flames.mesh.visible && fx.skids.length === remaining);
  fx.clearEffects();
});

test("胎印火焰沿单个打滑后轮的外侧弯曲，草地、前轮和其他车型不点亮", () => {
  const flames = createKartSkidFlames();
  fx.clearEffects();
  const a={x:2,y:1}, b={x:3,y:1}, c={x:4,y:1.3};
  fx.addSkid(a,b,.7,.24,0,0,.3,kartSkidMeta(KART,"fl"));
  fx.addSkid(a,b,.7,.24,0,0,.3,kartSkidMeta(chassisFor({}),"rl"));
  fx.addSkid(a,b,.7,.24,0,0,.3,{style:3});
  flames.update();
  assert.equal(flames.mesh.visible, false);
  for (const [from,to] of [[a,b],[b,c]]) fx.addSkid(from,to,.7,.24,0,0,.3,kartSkidMeta(KART,"rl"));
  flames.update();
  const { drawRange, attributes: { position } } = flames.mesh.geometry;
  assert.equal(drawRange.count,24);
  // 最新段的起点和前一段终点共用法向，火焰外沿不会出现断缝。
  assert.ok(position.getZ(1) > b.y && position.getZ(4) > c.y);
  for (let i=0; i<3; i++) {
    assert.equal(position.getX(i), position.getX(i+9));
    assert.equal(position.getZ(i), position.getZ(i+9));
  }
  fx.clearEffects();
  flames.update();
  assert.equal(flames.mesh.visible,false);
});

test("卡丁车车体、轮胎、胎印和碰撞范围一致", () => {
  const a = Object.assign(make(), { angle: 0, x: 0, y: 0 });
  const body = chassisFor(a), box = footprint(a), hubs = wheelContacts(a);
  assert.equal(body, KART);
  assert.equal(2 * box.length, 2);
  assert.equal(2 * box.width, 1.32);
  assert.ok(Math.abs(body.wheelbase - 1.11) < .001);
  const geo = kartBodyGeometry();
  geo.shell.computeBoundingBox();
  const { min, max } = geo.shell.boundingBox;
  assert.ok(Math.abs(max.x - box.length) < .01 && Math.abs(min.x + box.length) < .01);
  assert.ok(Math.max(-min.z, max.z) <= box.width);
  assert.ok(max.y < .65 && min.y >= .03);
  for (const [axle, wheel] of [[geo.front, hubs.fl], [geo.rear, hubs.rl]]) {
    axle.tyre.computeBoundingBox();
    const { min, max } = axle.tyre.boundingBox;
    assert.ok(Math.abs(min.y + tyreRadius) < .001);
    assert.ok(Math.abs(max.x - min.x - .38) < .001);
    assert.ok(wheel.y + max.z <= box.width + .001);
    assert.ok(Math.abs(wheel.x) + max.x < box.length);
  }
  const b = { ...a, x: 2 * box.length + .01 };
  assert.equal(carContact(a, b), null);
  b.x -= .02;
  assert.ok(carContact(a, b));
  b.x = 0;
  b.y = 2 * box.width + .01;
  assert.equal(carContact(a, b), null);
  b.y -= .02;
  assert.ok(carContact(a, b));
});

test("前轮从左到右转向时，前包围和侧箱留在胎面外侧", () => {
  const pos = kartBodyGeometry().shell.attributes.position;
  for (const side of [-1, 1]) {
    const hubZ = side * KART.frontZ;
    let closest = Infinity;
    for (let n = -12; n <= 12; n++) {
      const yaw = wheelYaw(cfg, KART.lock * n / 12, hubZ);
      const c = Math.cos(yaw), s = Math.sin(yaw);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i) - KART.frontX, z = pos.getZ(i) - hubZ;
        // 前后边界的包围、侧箱和支架，排除伸入轮毂的车轴和悬挂。
        if (Math.abs(x) < tyreRadius * .75 || Math.abs(x) > .30 || Math.abs(z) > .30) continue;
        const lateral = Math.abs(z * c + x * s);
        if (lateral > KART.frontW / 2) continue;
        closest = Math.min(closest, Math.hypot(x * c - z * s, pos.getY(i) - tyreRadius) - tyreRadius);
      }
    }
    assert.ok(closest > .01 && closest < .04, closest);
  }
});

test("按座舱网格检查坐垫、脚舱净空和左右踏板的位置", () => {
  const { seat, shell } = kartBodyGeometry();
  const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const chair = new THREE.Mesh(seat, mat), body = new THREE.Mesh(shell, mat);
  const ray = new THREE.Raycaster();
  function distance(mesh, origin, direction) {
    ray.set(origin, new THREE.Vector3(...direction));
    return ray.intersectObject(mesh, false)[0]?.distance;
  }
  for (const side of [-1, 1]) {
    const joint = ([x,y,z]) => new THREE.Vector3(x,y,side*z);
    const seatY = pose.hip[1] - distance(chair, joint(pose.hip), [0,-1,0]);
    assert.ok(Math.abs(seatY - pose.seatTop) < .001);
    const axis = [Math.cos(pose.bootTilt),Math.sin(pose.bootTilt),0];
    assert.ok(Math.abs(distance(body, joint(pose.boot), axis) - pose.bootRadius) < .001);
    for (let i=1; i<=10; i++) {
      const shin = joint(pose.knee).lerp(joint(pose.ankle),i/10);
      for (const dir of [[0,1,0],[0,-1,0],[0,0,side]]) {
        assert.ok(distance(body,shin,dir) > .055);
      }
    }
  }
});

test("小橘子站立身高为 1.75 米，按坐姿测量坐垫到头顶及帽顶的距离", () => {
  const { ankleHeight, ankle, knee, hip, shoulder, head, seatTop } = pose;
  const distance = (a, b) => new THREE.Vector3(...a).distanceTo(new THREE.Vector3(...b));
  const legs = ankleHeight + distance(ankle, knee) + distance(knee, hip);
  const trunk = Math.hypot(shoulder[0] - hip[0], shoulder[1] - hip[1]);
  const geo = driverGeometry();
  geo.face.computeBoundingBox();
  geo.head.computeBoundingBox();
  const crown = head[1] + geo.face.boundingBox.max.y;
  const hat = head[1] + geo.head.boundingBox.max.y;
  assert.ok(Math.abs(legs + trunk + crown - shoulder[1] - 1.75) < .001);
  assert.ok(Math.abs(crown - seatTop - .893) < .002);
  assert.ok(Math.abs(hat - seatTop - .923) < .002);
  assert.ok(Math.abs(hat - 1.113) < .002);
  assert.ok(Math.abs(crown - pose.eye[1] - .126) < .002);
});

test("小橘子连续转向和刹车时，躯干带动肩膀，腰带和双腿保持在座椅上", () => {
  const root = new THREE.Group(), mat = new THREE.MeshBasicMaterial();
  const driver = createDriver(root, driverGeometry(), mat, mat, mat);
  const seat = new THREE.Vector3(...pose.hip);
  const rest = driver.legs.localToWorld(seat.clone());
  const headAt = () => driver.head.getWorldPosition(new THREE.Vector3());
  const neutral = headAt();
  const positions = driver.torso.geometry.attributes.position;
  let belt = 0, neck = 0;
  for (let i=1; i<positions.count; i++) {
    if (positions.getY(i) < positions.getY(belt)) belt = i;
    if (positions.getY(i) > positions.getY(neck)) neck = i;
  }
  const atRest = i => new THREE.Vector3().fromBufferAttribute(positions, i);
  const posed = i => driver.torso.getVertexPosition(i, new THREE.Vector3());
  for (const turn of [-1, 1]) {
    for (let i=0; i<60; i++) {
      const car = { speed: 40, gLat: 2.3, gLon: i >= 30 ? -2.64 : 1.23 };
      syncDriver(driver, turn, turn*.88, car, 1/60);
      root.updateMatrixWorld(true);
      assert.ok(driver.legs.localToWorld(seat.clone()).distanceTo(rest) < 1e-6);
      assert.ok(posed(belt).distanceTo(atRest(belt)) < 1e-6);
      assert.ok(posed(neck).distanceTo(driver.spine.localToWorld(atRest(neck))) < 1e-6);
      for (const { anchor, upper, lower, wrist, elbow } of driver.arms) {
        if (Math.abs(elbow.position.z) > .24) assert.ok(elbow.position.y > .43);
        const shoulder = driver.spine.localToWorld(anchor.clone());
        assert.ok(upper.getWorldPosition(new THREE.Vector3()).distanceTo(shoulder) < 1e-6);
        const hand = lower.localToWorld(new THREE.Vector3(0,1,0));
        assert.ok(driver.wheel.localToWorld(wrist.clone()).distanceTo(hand) < 1e-6);
        assert.ok(Math.abs(upper.scale.y - pose.upperArm) < 1e-6);
        assert.ok(Math.abs(lower.scale.y - pose.forearm) < 1e-6);
      }
    }
    const head = headAt();
    assert.ok(turn*head.z > .18 && Math.abs(head.z) < .23);
    assert.ok(head.x > neutral.x+.12 && head.x < neutral.x+.17);
  }
  for (let i=0; i<60; i++) syncDriver(driver, 0, 0, { speed: 0, braking: true }, 1/60);
  assert.ok(headAt().distanceTo(neutral) < .004);
});

test("纵向 G 值连续控制前后倾，匀速、停稳以及联机和回放的速度差分均有效", () => {
  const root = new THREE.Group(), mat = new THREE.MeshBasicMaterial();
  const driver = createDriver(root, driverGeometry(), mat, mat, mat);
  function settle(car) {
    for (let i=0; i<60; i++) syncDriver(driver, 0, 0, car, 1/60);
    return driver.head.getWorldPosition(new THREE.Vector3()).x;
  }
  const speed = 32;
  const cruise = settle({ speed, gLon: 0, inUp: true });
  const launch = settle({ speed, gLon: 1.23 });
  const coast = settle({ speed, gLon: -.35 });
  const brake = settle({ speed, gLon: -2.64 });
  assert.ok(cruise - launch > .05 && cruise - launch < .07);
  assert.ok(coast - cruise > .01 && coast - cruise < .025);
  assert.ok(brake - cruise > .10 && brake - cruise < .13);
  assert.ok(Math.abs(settle({ speed: 0, braking: true, gLon: 0 }) - pose.head[0]) < .004);
  for (const gLon of [-2.6, -.6, 0, .8, 1.2]) {
    const remote = { isRemote: true, gLon: 0, accel: gLon * 9.81 };
    assert.ok(Math.abs(kartPitchTarget(remote) - kartPitchTarget({ gLon })) < 1e-7);
  }
  assert.ok(Math.abs(kartPitchTarget({ gLon: -100 })) < .2);
  assert.ok(Math.abs(kartPitchTarget({ gLon: 100 })) < .1);
});

test("原地轻微探身，横向 G 值增大后压肩，反打和回正的节奏与帧率无关", () => {
  const geo = driverGeometry(), mat = new THREE.MeshBasicMaterial();
  function motion(fps) {
    const driver = createDriver(new THREE.Group(), geo, mat, mat, mat);
    const samples = [];
    function hold(turn, speed, gLat, gLon, seconds) {
      for (let i=0; i<fps*seconds; i++) syncDriver(driver, turn, turn*.8, { speed, gLat, gLon }, 1/fps);
      const { x, z } = driver.spine.rotation;
      samples.push(x, z);
      return x;
    }
    const parked = hold(1, 0, 0, 0, .5);
    const gentle = hold(1, 30, .3, 0, .5);
    const hard = hold(1, 30, 2.4, -1.8, .5);
    assert.ok(parked < .05 && gentle > parked && gentle < .2 && hard > .30 && hard < .34);
    assert.ok(hold(-1, 30, 2.4, 1.1, 2/30) > 0);
    assert.ok(driver.head.rotation.y > 0);
    assert.ok(hold(-1, 30, 2.4, 1.1, 10/30) < -.30);
    assert.ok(Math.abs(hold(0, 0, 0, 0, .5)) < .002);
    return samples;
  }
  const reference = motion(120);
  for (const fps of [30, 60]) {
    motion(fps).forEach((angle, i) => assert.ok(Math.abs(angle - reference[i]) < .0002));
  }
});

test("小橘子打满方向时两腕跟盘、肘部不断开，第一人称保留双手和方向盘", () => {
  const shell = new THREE.Group(), mat = new THREE.MeshBasicMaterial();
  // 使用完整骨架和网格，不依赖浏览器绘制表情和帽子贴图。
  const driver = createDriver(shell, driverGeometry(), mat, mat, mat);
  shell.userData.driver = driver;
  shell.position.set(1, .35, -4);
  shell.rotation.set(.04, 2.1, -.03);
  const end = mesh => mesh.localToWorld(new THREE.Vector3(0, 1, 0));
  for (const turn of [0, -.5, -1, .5, 1]) {
    syncDriver(driver, turn, turn * .88, { speed: 45, gLat: 1.7, gLon: -1.8 }, 1 / 60);
    shell.updateMatrixWorld(true);
    assert.equal(driver.wheel.rotation.x, turn * .88);
    if (turn) assert.ok(driver.head.rotation.y * turn < 0);
    for (const { upper, lower, wrist, elbow } of driver.arms) {
      assert.ok(Math.abs(upper.scale.y - pose.upperArm) < 1e-6);
      assert.ok(Math.abs(lower.scale.y - pose.forearm) < 1e-6);
      const hinge = elbow.getWorldPosition(new THREE.Vector3());
      assert.ok(end(upper).distanceTo(hinge) < 1e-6);
      assert.ok(lower.getWorldPosition(new THREE.Vector3()).distanceTo(hinge) < 1e-6);
      assert.ok(end(lower).distanceTo(driver.wheel.localToWorld(wrist.clone())) < 1e-6);
    }
  }
  for (const blend of [0, 1, 0]) {
    setDriverView(shell, cfg, blend);
    assert.equal(driver.head.visible, blend === 0);
    assert.equal(driver.locks.visible, blend === 0);
    assert.ok(shell.visible && driver.wheel.visible && driver.arms.every(a => a.lower.visible));
  }
});
