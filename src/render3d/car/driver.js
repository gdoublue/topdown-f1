import * as THREE from "three";
import { M, PHYS, effectiveLaps } from "../../config.js";
import { currentTrack } from "../../track/geometry.js";
import { brakeLoad } from "../../car/handling.js";
import { formulaGear } from "../../game/formulaEngine.js";
import { drivenSpeed } from "../../car/grassTraction.js";
import { BUTTONS, LED_COUNT } from "./steeringWheel.js";

function panel(w, h) {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  return cv;
}

function text(c, value, x, y, px, color = "#f6faff") {
  c.textAlign = "center";
  c.font = "bold " + px + "px Arial, sans-serif";
  c.fillStyle = color;
  c.fillText(value, x, y);
}

// 键帽丝印和选择器刻度是固定的，随实体按键一起受光。
function controlPrint() {
  const cv = panel(512, 128);
  const c = cv.getContext("2d");
  c.fillStyle = "#ffffff";
  c.fillRect(0, 0, cv.width, cv.height);
  BUTTONS.forEach(([, , , label], i) => {
    const size = label.length === 1 ? 39 : label.length === 2 ? 27 : 22;
    text(c, label, 32 + i * 64, 32 + size * 0.35, size, "#080a0c");
  });
  c.fillStyle = "#15181d";
  c.fillRect(384, 0, 128, 128);
  c.translate(448, 64);
  for (let i = 0; i < 12; i++) {
    text(c, i || 12, 0, -43, 14);
    c.rotate(Math.PI / 12);
    c.fillStyle = "#a4a8ae";
    c.fillRect(-1.5, -58, 3, 8);
    c.rotate(Math.PI / 12);
  }
  const texture = new THREE.CanvasTexture(cv);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
export const controlPrintMap = controlPrint();

// 全场仅当前车手可见一块屏。固定面板烘焙一次，仅在读数变化时上传贴图。
const base = panel(512, 288), display = panel(512, 288);
const litStrip = panel(512, 32);
const ctx = display.getContext("2d");
export const driverDisplay = new THREE.CanvasTexture(display);
driverDisplay.colorSpace = THREE.SRGBColorSpace;
driverDisplay.generateMipmaps = false;
driverDisplay.minFilter = THREE.LinearFilter;

function paintPanel() {
  const c = base.getContext("2d");
  const glass = c.createLinearGradient(0, 32, 0, 288);
  glass.addColorStop(0, "#18232c");
  glass.addColorStop(0.46, "#080e13");
  glass.addColorStop(1, "#050a0e");
  c.fillStyle = glass;
  c.fillRect(0, 0, 512, 288);
  c.fillStyle = "#202d37";
  c.fillRect(179, 32, 154, 256);
  c.fillStyle = "#455561";
  c.fillRect(179, 32, 2, 256);
  c.fillRect(331, 32, 2, 256);
  text(c, "KM/H", 90, 81, 25, "#abd6e9");
  text(c, "LAP", 422, 81, 25, "#abd6e9");
  text(c, "GEAR", 256, 262, 24, "#abd6e9");
  text(c, "BRK", 90, 262, 22, "#ff8a79");
  text(c, "THR", 422, 262, 22, "#64e7a7");
  c.fillStyle = "#293740";
  c.fillRect(19, 200, 142, 25);
  c.fillRect(351, 200, 142, 25);
  // 熄灭和点亮的透镜各烘焙一次，转速变化时只拷贝对应长度的亮灯条。
  paintLights(c, false);
  paintLights(litStrip.getContext("2d"), true);
}

function paintLights(c, lit) {
  for (let i = 0; i < LED_COUNT; i++) {
    const x = 32 + i * 32;
    const color = i < 5 ? "#29f59b" : i < 10 ? "#ff3128" : "#4dbaff";
    const lens = c.createRadialGradient(x - 2, 13, 2, x, 16, 15);
    lens.addColorStop(0, lit ? "#fffefa" : "#627079");
    lens.addColorStop(0.52, lit ? color : "#283038");
    lens.addColorStop(1, lit ? color : "#0a0d11");
    c.fillStyle = lens;
    c.fillRect(x - 15, 1, 30, 30);
  }
}

let activeCar, previousGear = 1, lastReadout;
export function updateDriverDisplay(car) {
  if (!activeCar) paintPanel();
  const speed = Math.abs(car.speed || 0);
  const vmax = car.perf?.maxSpeed?.[0] || PHYS.maxSpeed[0];
  const { gear, inGearRpm } = formulaGear(drivenSpeed(car) / Math.max(40, vmax), car === activeCar ? previousGear : 1);
  previousGear = gear;
  activeCar = car;
  const kmh = Math.round(speed / M * 3.6);
  const gearLabel = car.speed < -0.1 ? "R" : gear;
  const lap = Math.min(car.lap || 1, effectiveLaps(currentTrack?.laps));
  const leds = THREE.MathUtils.clamp(Math.round((inGearRpm - 0.68) * 48), 0, LED_COUNT);
  const brake = Math.round(142 * brakeLoad(car));
  const gas = Math.round(142 * (car.isRemote ? Number(!!car.inUp) : car.throttlePress || 0));
  const readout = [kmh, gearLabel, lap, leds, brake, gas].join("/");
  if (readout === lastReadout) return;
  lastReadout = readout;
  ctx.drawImage(base, 0, 0);
  text(ctx, kmh, 90, 170, 75);
  text(ctx, gearLabel, 256, 213, 188);
  text(ctx, lap, 422, 170, 75);
  ctx.fillStyle = "#ff493a";
  ctx.fillRect(19, 200, brake, 25);
  ctx.fillStyle = "#23f584";
  ctx.fillRect(351, 200, gas, 25);
  ctx.fillStyle = "#050a0e";
  for (let i = 1; i < 10; i++) {
    ctx.fillRect(19 + 14.2 * i, 200, 2, 25);
    ctx.fillRect(351 + 14.2 * i, 200, 2, 25);
  }
  if (leds) ctx.drawImage(litStrip, 16, 0, 32 * leds, 32, 16, 0, 32 * leds, 32);
  driverDisplay.needsUpdate = true;
}
