import * as THREE from "three";
import { brakeLoad } from "../../car/handling.js";
import { pts, currentTrack } from "../../track/geometry.js";
import { roadCockpitFor } from "./roadCockpit.js";

// 仪表贴在原车屏幕上。每个车型缓存一套，只有当前驾驶员能看见并刷新它。
const displays = new Map();

function panel([center, normal, w, h], width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.minFilter = THREE.LinearFilter;
  map.generateMipmaps = false;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map, toneMapped: false, fog: false }));
  const out = new THREE.Vector3(...normal).normalize();
  const right = new THREE.Vector3(0, 1, 0).cross(out).normalize();
  face.setRotationFromMatrix(new THREE.Matrix4().makeBasis(right, out.clone().cross(right), out));
  face.position.set(...center).addScaledVector(out, 0.002);
  return face;
}

function label(c, text, x, y, size, color = "#f4fbff") {
  c.fillStyle = color;
  c.font = "600 " + size + "px Arial, sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(text, x, y);
}

function drawCluster(map, car, sport, display) {
  const speed = Math.round(Math.abs(car.speed || 0) * 3.6);
  const brake = brakeLoad(car);
  const gas = car.isRemote ? Number(!!car.inUp) : car.throttlePress || 0;
  const bar = Math.round(400 * (brake ? -brake : gas));
  const gear = car.speed < 0 ? "R" : "D", lap = car.lap || 1;
  if (display.speed === speed && display.gear === gear && display.lap === lap && display.bar === bar) return;
  display.speed = speed;
  display.gear = gear;
  display.lap = lap;
  display.bar = bar;
  const c = map.image.getContext("2d");
  const h = map.image.height, mid = h / 2;
  const accent = sport ? "#69bcff" : "#56e5cf";
  const background = c.createRadialGradient(256, mid, 10, 256, mid, 245);
  background.addColorStop(0, sport ? "#12325c" : "#0d242b");
  background.addColorStop(1, "#03070d");
  c.fillStyle = background;
  c.fillRect(0, 0, 512, h);
  if (sport) {
    for (let k = 0; k <= 48; k++) {
      const a = Math.PI * (0.74 + 1.52 * k / 48);
      c.strokeStyle = k / 48 < speed / 504 ? accent : "#476384";
      c.lineWidth = 3;
      c.beginPath();
      const r = k % 4 ? 96 : 90;
      c.moveTo(256 + r * Math.cos(a), mid + r * Math.sin(a));
      c.lineTo(256 + 103 * Math.cos(a), mid + 103 * Math.sin(a));
      c.stroke();
    }
  }
  label(c, speed, 256, mid - 11, 80);
  label(c, "km/h", 256, mid + 39, 22, "#aac8d9");
  label(c, gear, 99, mid, 46, accent);
  label(c, "LAP", 414, mid - 23, 19, "#aac8d9");
  label(c, lap, 414, mid + 13, 37);
  c.fillStyle = "#263746";
  c.fillRect(56, h - 11, 400, 5);
  c.fillStyle = brake ? "#ff594b" : accent;
  c.fillRect(56, h - 11, Math.abs(bar), 5);
  map.needsUpdate = true;
}

function drawRoute(map, car, sport, display) {
  const canvas = map.image, c = canvas.getContext("2d");
  const w = canvas.width, h = canvas.height;
  if (display.route?.track !== pts) {
    const bounds = new THREE.Box2().setFromPoints(pts);
    const size = bounds.getSize(new THREE.Vector2());
    const scale = Math.min((w - (sport ? 30 : 52)) / size.x, (h - 118) / size.y);
    const center = bounds.getCenter(new THREE.Vector2());
    const x = w / 2 - center.x * scale, y = (h + (sport ? -25 : 21)) / 2 - center.y * scale;
    const path = new Path2D();
    for (const p of pts) path.lineTo(x + p.x * scale, y + p.y * scale);
    if (!currentTrack.linear) path.closePath();
    display.route = { track: pts, path, scale, x, y };
  }
  const { path, scale, x, y } = display.route;
  const px = Math.round(x + car.x * scale), py = Math.round(y + car.y * scale);
  if (display.route.px === px && display.route.py === py) return;
  display.route.px = px;
  display.route.py = py;
  c.fillStyle = "#09121e";
  c.fillRect(0, 0, w, h);
  c.fillStyle = "#142334";
  c.fillRect(0, 0, w, 44);
  label(c, currentTrack.name || currentTrack.id, w / 2, 23, sport ? 16 : 22);
  c.strokeStyle = "#1d3042";
  c.lineWidth = 1;
  c.beginPath();
  for (let j = 0; j < w; j += 32) { c.moveTo(j, 44); c.lineTo(j, h); }
  for (let j = 44; j < h; j += 32) { c.moveTo(0, j); c.lineTo(w, j); }
  c.stroke();
  c.lineJoin = "round";
  c.strokeStyle = sport ? "#79baff" : "#70dbcf";
  c.lineWidth = 5;
  c.stroke(path);
  c.fillStyle = "#ff653e";
  c.strokeStyle = "#fff";
  c.lineWidth = 3;
  c.beginPath();
  c.arc(px, py, 7, 0, Math.PI * 2);
  c.fill();
  c.stroke();
  map.needsUpdate = true;
}

export function installRoadCockpit(root, car) {
  const u = root.userData, spec = roadCockpitFor(car.livery);
  const sport = car.livery === "yangwang";
  let display = displays.get(spec);
  if (!display) {
    const group = new THREE.Group();
    group.add(panel(spec.cluster, 512, sport ? 218 : 156),
      panel(spec.console, sport ? 192 : 480, sport ? 288 : 294));
    display = { group, next: 0, nextMap: 0 };
    displays.set(spec, display);
  }
  const screens = display.group.clone();
  screens.visible = false;
  const glass = [];
  u.body.traverse(m => { if (m.userData.cabinGlass) glass.push(m); });
  u.body.add(screens);
  u.cabin = {
    spec, sport, screens, glass, display,
    wheel: u.body.getObjectByName("steeringWheel"),
    axis: new THREE.Vector3(1, -spec.rake, 0).normalize(),
  };
}

export function setRoadDriverView(root, car, blend) {
  const u = root.userData;
  const { spec, wheel, axis, screens, glass, sport, display } = u.cabin;
  root.visible = u.lastAlpha > 0.02;
  const inside = root.visible && blend > 0.68;
  if (inside !== screens.visible) {
    for (const pane of glass) pane.visible = !inside;
    screens.visible = inside;
    display.next = display.nextMap = 0;
    if (!inside) wheel.quaternion.identity();
  }
  if (!inside) return;
  wheel.quaternion.setFromAxisAngle(axis, u.steerVis * spec.ratio);
  const now = performance.now();
  if (now >= display.next) {
    drawCluster(screens.children[0].material.map, car, sport, display);
    display.next = now + 1000 / 30;
  }
  if (now >= display.nextMap) {
    drawRoute(screens.children[1].material.map, car, sport, display);
    display.nextMap = now + 100;
  }
}
