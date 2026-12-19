import * as THREE from "three";
import { KART } from "../../car/handling.js";
import { contactShadowTexture, createBrakeGlow, disposeBrakeGlow } from "./shared.js";
import { sides, halfPi, mount } from "./kartParts.js";
import { kartBodyGeometry, shellScale, tyreRadius, rearLights, kartPrint, tyrePrint, treadMap } from "./kartBody.js";
import { createDriver, driverGeometry, driverTextures, syncDriver } from "./kartDriver.js";
import { createKartJet, syncKartJet, disposeKartJet } from "./kartJet.js";

export const id = "kart";
export const match = car => car?.livery === id;

function kartShadow() {
  const length = 4.6 * shellScale.x, width = 2.86 * shellScale.z;
  const map = contactShadowTexture((blob, w, h) => {
    const sx = w / length, sz = h / width;
    blob(w / 2, h / 2, 2.21 * shellScale.x * sx, 1.24 * shellScale.z * sz, .86);
    for (const end of sides) {
      blob(w / 2 + end * 1.46 * shellScale.x * sx, h / 2, .68 * shellScale.x * sx, 1.14 * shellScale.z * sz, .58);
      for (const side of sides) {
        const x = w / 2 + (end > 0 ? KART.frontX : KART.rearX) * sx;
        const y = h / 2 + side * (end > 0 ? KART.frontZ : KART.rearZ) * sz;
        const tyreWidth = end > 0 ? KART.frontW : KART.rearW;
        blob(x, y, tyreRadius * 1.1 * sx, tyreWidth * sz, .98);
        blob(x, y, tyreRadius * .6 * sx, tyreWidth * .62 * sz, .92);
      }
    }
  });
  return { map, plane: new THREE.PlaneGeometry(length, width).rotateX(-halfPi) };
}

// 仅首次选车时构造模型和贴图。轮组、转向架、动作和透明度均按实例独立。
let template;
export function create(car) {
  const { body, pilot, shadow, lettering, tread } = template ??= {
    body: kartBodyGeometry(), pilot: { ...driverGeometry(), ...driverTextures() },
    shadow: kartShadow(), lettering: tyrePrint(), tread: treadMap(),
  };
  const root = new THREE.Group(), chassis = new THREE.Group();
  root.add(chassis);
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .355, metalness: .26 });
  const rubber = new THREE.MeshStandardMaterial({
    color: 0x292a2c, map: tread, bumpMap: tread, bumpScale: .0018, roughness: .79,
  });
  const fabric = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .76 });
  const face = new THREE.MeshStandardMaterial({
    map: pilot.open, roughness: .88, emissiveMap: pilot.open, emissive: 0xffffff, emissiveIntensity: .45,
  });
  const capMat = new THREE.MeshStandardMaterial({ map: pilot.capMap, roughness: .8, alphaTest: .35 });
  const lamps = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const brakeMat = new THREE.MeshStandardMaterial({ color: 0xa00f24, emissive: 0x68000a });
  brakeMat.visible = false;
  mount(chassis, body.shell, paint);
  mount(chassis, body.seat, fabric);
  mount(chassis, body.lamps, lamps);
  mount(chassis, body.brakes, brakeMat);
  const brakeGlowObj = createBrakeGlow(chassis, rearLights, {
    light: false, size: .21, coreSize: .105, aspectX: 1.64, aspectY: .62, groundRoot: root,
  });

  const number = new THREE.MeshStandardMaterial({
    map: kartPrint(car.number ?? "8"), roughness: .86, alphaTest: .35,
  });
  const sidewall = new THREE.MeshStandardMaterial({ map: lettering, roughness: .86, alphaTest: .3 });
  mount(chassis, body.decals, number).castShadow = false;

  const wheels = { steer: [], spin: [] };
  for (const front of [true, false]) {
    const geo = front ? body.front : body.rear;
    for (const side of [1, -1]) {
      const group = new THREE.Group(), spin = new THREE.Group();
      group.position.set(front ? KART.frontX : KART.rearX, tyreRadius, side * (front ? KART.frontZ : KART.rearZ));
      root.add(group);
      group.add(spin);
      spin.scale.z = side;
      mount(spin, geo.tyre, rubber);
      mount(spin, geo.rim, paint);
      // 左轮沿 Z 翻面后再翻转贴图的 X 轴，保证两侧胎字均为正向。
      const letters = mount(spin, geo.print, sidewall);
      letters.scale.x = side;
      letters.castShadow = false;
      wheels.steer.push({ group, front });
      wheels.spin.push(spin);
    }
  }
  const driver = createDriver(chassis, pilot, fabric, face, capMat);
  const aoMat = new THREE.MeshBasicMaterial({
    map: shadow.map, transparent: true, depthWrite: false, opacity: .82,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  aoMat.userData.baseAlpha = aoMat.opacity;
  const aoShadow = new THREE.Mesh(shadow.plane, aoMat);
  aoShadow.position.y = .005;
  aoShadow.renderOrder = 1;
  root.add(aoShadow);
  root.userData = {
    chassis, driver, wheels, wheelR: tyreRadius, brakeMat, brakeGlowObj, aoShadow,
    jet: createKartJet(chassis),
    allMats: [paint, rubber, fabric, face, capMat, lamps, brakeMat, number, sidewall, aoMat],
    print: number.map, turn: 0, lastAlpha: null,
  };
  return root;
}

export function sync(root, car, ctx) {
  const u = root.userData;
  u.brakeMat.visible = ctx.braking;
  const dt = Math.min(ctx.dt ?? .016, .05);
  const k = -Math.expm1(-dt * 15);
  const input = car.isRemote ? car.inSteer : (car.steer ?? 0) / .55;
  const turn = THREE.MathUtils.clamp(input || 0, -1, 1);
  u.turn += (turn - u.turn) * k;
  const roll = -Math.sign(turn) * Math.min(.047, (car.gLat || 0) * .021);
  const pitch = THREE.MathUtils.clamp((car.accel || 0) * .0017, -.041, .025);
  u.chassis.rotation.x += (roll - u.chassis.rotation.x) * k;
  u.chassis.rotation.z += (pitch - u.chassis.rotation.z) * k;
  const steering = THREE.MathUtils.clamp(u.steerVis * 3.2 + u.turn * .39 + ctx.kerbKick * .04, -.88, .88);
  syncDriver(u.driver, u.turn, steering, car, dt);
  syncKartJet(u.jet, car, ctx);
}

export function setDriverView(root, car, blend) {
  const { head, locks } = root.userData.driver;
  head.visible = locks.visible = blend < .6;
}

export function dispose(root) {
  root.userData.driver.torso.skeleton.dispose();
  for (const mat of root.userData.allMats) mat.dispose();
  root.userData.print.dispose();
  disposeKartJet(root.userData.jet);
  disposeBrakeGlow(root.userData.brakeGlowObj);
}
