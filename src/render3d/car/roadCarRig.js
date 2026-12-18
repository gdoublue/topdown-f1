import * as THREE from "three";
import { canRollOnWheels } from "../../car/crash.js";
import { contactFloor } from "../track/props.js";

// 轮心以车模的实际装配位置为准。左右取平均，消除导出网格的毫米级不对称。
export function bindRoadWheels(u, spins) {
  u.spinNodes = spins;
  u.hubs = spins.map(spin => spin.parent);
  u.steerNodes = u.hubs.filter(hub => hub.position.x > 0);
  const rear = u.hubs.filter(hub => hub.position.x < 0);
  const [fl, fr] = u.steerNodes, [rl, rr] = rear;
  const frontX = (fl.position.x + fr.position.x) / 2;
  const rearX = (rl.position.x + rr.position.x) / 2;
  u.wheelSupport = {
    frontX, rearX, wheelbase: frontX - rearX,
    frontZ: Math.abs(fl.position.z - fr.position.z) / 2,
    rearZ: Math.abs(rl.position.z - rr.position.z) / 2,
  };
}

// 两个车轴的胎径可以不同，制动抱死时按同一比例降低轮速。
export function rollRoadWheels(spins, car, dt) {
  const lockSlow = (car.braking && (car.skidI || 0) > 0.42)
    ? Math.max(0.18, 1 - (car.skidI - 0.42) * 1.35)
    : 1;
  for (const spin of spins) {
    const p = spin.parent.position;
    const key = p.x > 0 ? (p.z > 0 ? "fl" : "fr") : (p.z > 0 ? "rl" : "rr");
    const distance = ((car.speed || 0) * lockSlow + (car.wheelSlip?.[key] || 0)) * dt;
    spin.rotation.z = (spin.rotation.z - distance / spin.parent.userData.radius) % (Math.PI * 2);
  }
}

// 由道路姿态的局部 XZ 平面投到已索引的沥青、路肩和草地三角形上。
// 跨层桥面不参与贴地，沿用当前车身支撑面。
function localFloor(m, x, z) {
  const wx = m[12] + m[0] * x + m[8] * z;
  const wz = m[14] + m[2] * x + m[10] * z;
  const y = m[13] + m[1] * x + m[9] * z;
  const dy = (contactFloor(wx, wz) - y) / m[5];
  return Math.abs(dy) < 1.5 ? dy : -0.004;
}

export function syncRoadSuspension(root, car, dt, tune) {
  const { body, hubs, contactShadow } = root.userData;
  // 俯仰与侧倾只作用于簧载车身，四个轮心各自跟随路面。
  const roll = -Math.sign(car.steer || 0) * Math.min(tune.maxRoll, (car.gLat || 0) * tune.rollPerG);
  const pitch = THREE.MathUtils.clamp((car.accel || 0) * tune.pitchGain, -tune.dive, tune.squat);
  const response = -Math.expm1(-dt * tune.response);
  body.rotation.x += (roll - body.rotation.x) * response;
  body.rotation.z += (pitch - body.rotation.z) * response;

  if (!canRollOnWheels(car)) {
    for (const hub of hubs) hub.position.y = hub.userData.radius;
    return;
  }
  root.updateMatrix();
  const m = root.matrix.elements;
  for (const hub of hubs) {
    const p = hub.position;
    // 轮胎受载压缩几毫米，避免多边形胎面滚动时露出亮缝。
    const travel = THREE.MathUtils.clamp(localFloor(m, p.x, p.z), -0.15, 0.15);
    p.y = travel + hub.userData.radius - 0.004;
  }
  const pos = contactShadow.geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, localFloor(m, pos.getX(i), pos.getZ(i)) + 0.004);
  }
  pos.needsUpdate = true;
}
