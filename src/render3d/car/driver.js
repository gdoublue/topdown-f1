import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { M, PHYS, effectiveLaps } from "../../config.js";
import { currentTrack } from "../../track/geometry.js";
import { brakeLoad } from "../../car/handling.js";
import { formulaGear } from "../../game/formulaEngine.js";
import { mergeBucket } from "./shared.js";

// 局部坐标，转轴为 +X，正对车手的背面法线为 -X。手掌与拇指握在侧柄上。
export function createSteeringWheelGeometry() {
  const frame = [
    new RoundedBoxGeometry(0.034, 0.156, 0.235, 3, 0.015),
    new THREE.CylinderGeometry(0.023, 0.019, 0.215, 12).rotateZ(Math.PI / 2).translate(0.11, 0, 0),
  ];
  const gloves = [], trim = [];
  for (const s of [-1, 1]) {
    frame.push(new RoundedBoxGeometry(0.032, 0.15, 0.038, 2, 0.015).translate(0, 0, s * 0.14));
    for (const y of [-0.059, 0.059]) {
      frame.push(new RoundedBoxGeometry(0.03, 0.034, 0.068, 2, 0.01).translate(0, y, s * 0.119));
    }
    gloves.push(
      new RoundedBoxGeometry(0.077, 0.106, 0.092, 3, 0.034).translate(-0.014, 0, s * 0.151),
      new THREE.SphereGeometry(1, 16, 10).scale(0.021, 0.018, 0.041)
        .rotateX(-s * 0.26).translate(-0.038, 0.008, s * 0.128),
      new RoundedBoxGeometry(0.14, 0.093, 0.074, 3, 0.035)
        .rotateZ(0.76).translate(-0.066, -0.06, s * 0.155),
    );
    trim.push(
      new RoundedBoxGeometry(0.064, 0.082, 0.046, 3, 0.022).translate(-0.022, 0.003, s * 0.16),
      // 拇指侧的缝线沿椭球截面弯曲，两端埋入手套。
      new THREE.SphereGeometry(1, 16, 10, Math.PI * 1.65, Math.PI * 0.7, 1.49, 0.16)
        .scale(0.0217, 0.0186, 0.042).rotateX(-s * 0.26).translate(-0.038, 0.008, s * 0.128),
      new THREE.CylinderGeometry(0.039, 0.039, 0.021, 20)
        .rotateZ(-Math.PI / 2).scale(1, 1.22, 1).rotateZ(0.76).translate(-0.077, -0.069, s * 0.155),
    );
  }
  return {
    frame: mergeBucket(frame), gloves: mergeBucket(gloves), trim: mergeBucket(trim),
    face: new THREE.PlaneGeometry(0.224, 0.14).rotateY(-Math.PI / 2).translate(-0.0175, 0.002, 0),
  };
}

// 全场仅当前车手可见一块屏。固定面板烘焙一次，仅在读数变化时上传贴图。
function panel() {
  const cv = document.createElement("canvas");
  cv.width = 512;
  cv.height = 320;
  return cv;
}
const base = panel(), display = panel();
const ctx = display.getContext("2d");
export const driverDisplay = new THREE.CanvasTexture(display);
driverDisplay.colorSpace = THREE.SRGBColorSpace;
driverDisplay.generateMipmaps = false;
driverDisplay.minFilter = THREE.LinearFilter;

function dot(c, x, y, r, color) {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
}

function text(c, value, x, y, px, color = "#f6faff") {
  c.textAlign = "center";
  c.font = "bold " + px + "px Arial, sans-serif";
  c.fillStyle = color;
  c.fillText(value, x, y);
}

function paintPanel() {
  const c = base.getContext("2d");
  c.fillStyle = "#111419";
  c.fillRect(0, 0, 512, 320);
  c.fillStyle = "#1c1f23";
  for (let y = 0; y < 320; y += 4) {
    for (let x = y % 8; x < 512; x += 8) c.fillRect(x, y, 4, 4);
  }
  for (const x of [32, 480]) {
    for (const y of [22, 296]) {
      dot(c, x, y, 9, "#050609");
      dot(c, x, y, 7, "#898f94");
      dot(c, x, y, 4, "#15181c");
    }
  }
  for (const [x, y, color, label] of [
    [36, 64, "#d53023", "N"], [476, 64, "#5ac36b", "P"],
    [36, 225, "#327cd6", "R"], [476, 225, "#f6c92d", "+"],
  ]) {
    dot(c, x, y, 23, "#525861");
    dot(c, x, y, 21, "#08090a");
    dot(c, x, y, 17, color);
    text(c, label, x, y + 7, 20, "#101015");
  }
  for (const [x, color] of [[125, "#ffcb36"], [256, "#e4433a"], [387, "#4caff7"]]) {
    dot(c, x, 284, 34, "#040508");
    for (let i = 0; i < 16; i++) {
      const a = i * Math.PI / 8;
      dot(c, x + 29 * Math.cos(a), 284 + 29 * Math.sin(a), 2, "#cdd3da");
    }
    dot(c, x, 284, 24, color);
    dot(c, x, 284, 19, "#24262b");
    c.fillStyle = "#f8f7f2";
    c.fillRect(x - 3, 263, 6, 14);
  }
  c.fillStyle = "#363e45";
  c.fillRect(65, 43, 382, 199);
  c.fillStyle = "#070c11";
  c.fillRect(68, 46, 376, 193);
  c.fillStyle = "#18232b";
  c.fillRect(197, 53, 118, 179);
  text(c, "KM/H", 132, 88, 22, "#a9d5ea");
  text(c, "LAP", 380, 88, 22, "#a9d5ea");
  text(c, "GEAR", 256, 218, 19, "#a9d5ea");
  text(c, "BRK", 131, 224, 17, "#fa8579");
  text(c, "THR", 380, 224, 17, "#66edac");
  c.fillStyle = "#263039";
  c.fillRect(79, 180, 105, 19);
  c.fillRect(328, 180, 105, 19);
}

let activeCar, previousGear = 1, lastReadout;
export function updateDriverDisplay(car) {
  if (!activeCar) paintPanel();
  const speed = Math.abs(car.speed || 0);
  const vmax = car.perf?.maxSpeed?.[0] || PHYS.maxSpeed[0];
  const { gear, inGearRpm } = formulaGear(speed / Math.max(40, vmax), car === activeCar ? previousGear : 1);
  previousGear = gear;
  activeCar = car;
  const kmh = Math.round(speed / M * 3.6);
  const gearLabel = car.speed < -0.1 ? "R" : gear;
  const lap = Math.min(car.lap || 1, effectiveLaps(currentTrack?.laps));
  const leds = THREE.MathUtils.clamp(Math.round((inGearRpm - 0.68) * 48), 0, 15);
  const brake = Math.round(105 * brakeLoad(car));
  const gas = Math.round(105 * (car.isRemote ? Number(!!car.inUp) : car.throttlePress || 0));
  const readout = [kmh, gearLabel, lap, leds, brake, gas].join("/");
  if (readout === lastReadout) return;
  lastReadout = readout;
  ctx.drawImage(base, 0, 0);
  text(ctx, kmh, 131, 152, 55);
  text(ctx, gearLabel, 256, 175, 136);
  text(ctx, lap, 380, 152, 55);
  ctx.fillStyle = "#ff493a";
  ctx.fillRect(79, 180, brake, 19);
  ctx.fillStyle = "#23f584";
  ctx.fillRect(328, 180, gas, 19);
  for (let i = 0; i < 15; i++) {
    const x = 256 + (i - 7) * 24;
    const color = i < 5 ? "#29f59b" : i < 10 ? "#ff3128" : "#4dbaff";
    dot(ctx, x, 21, 10, "#030509");
    dot(ctx, x, 21, 8, i < leds ? color : "#353a3e");
    if (i < leds) dot(ctx, x, 20, 4, "#fffceb");
  }
  driverDisplay.needsUpdate = true;
}
