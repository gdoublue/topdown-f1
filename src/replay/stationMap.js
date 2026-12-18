import { pts, N, LAP_LENGTH, currentTrackId, indexAtDistance, isLinear } from "../track/geometry.js";
import { createTrackside } from "./trackside.js";

// 实时观赛与回放各持有独立选区。只在首次打开或换赛道时采样，切图不重复绑定事件。
export function bindStationPicker(panel, surface, on, redraw = () => {}, onToggle = () => {}) {
  const list = panel.querySelector("select"), canvas = panel.querySelector("canvas");
  let trackId, stations, map, active = false;
  const pan = bindStationPan(surface, panel.querySelector(".station-home"), on, redraw);
  function change() {
    if (!active) return;
    pan.select(stations[list.selectedIndex]);
    redraw();
  }
  function choose(index) {
    if (!active) return;
    list.selectedIndex = (index + stations.length) % stations.length;
    change();
  }
  function show(open) {
    if (open && trackId !== currentTrackId) {
      trackId = currentTrackId;
      stations = createTrackside();
      list.replaceChildren(...stations.map(s => new Option(s.number + " · " + s.label + " · " + s.s + " m", s.number)));
      map = createStationMap(canvas, stations);
    }
    active = open;
    panel.hidden = !open;
    pan.select(open ? stations[list.selectedIndex] : null);
    onToggle(open);
  }
  on(list, "change", change);
  on(canvas, "click", e => { if (active) choose(map.pick(e)); });
  return {
    show,
    get current() { return active ? stations[list.selectedIndex] : null; },
    step(delta) { choose(list.selectedIndex + delta); },
    draw(cars, focus, ts, force) { map.draw(cars, focus, list.selectedIndex, ts, force); },
    dispose() {
      show(false);
      list.replaceChildren();
      trackId = stations = map = null;
    },
  };
}

// 实时观赛只在主画布接收拖动，回放使用对话框底层的空白区域。地图、排名和进度条独立交互。
function bindStationPan(surface, home, on, redraw) {
  let station, drag;
  function label() {
    const yaw = station.listener.angle - station.homeAngle;
    const text = yaw === 0 ? "↔ 左右拖动画面" :
      (yaw > 0 ? "向右 " : "向左 ") + Math.max(1, Math.round(Math.abs(yaw) * 180 / Math.PI)) + "° · 回正";
    if (home.textContent !== text) home.textContent = text;
    home.disabled = yaw === 0;
  }
  function end(e) {
    if (!drag || (e?.pointerId != null && e.pointerId !== drag.id)) return;
    const { id } = drag;
    drag = null;
    if (surface.hasPointerCapture(id)) surface.releasePointerCapture(id);
    surface.classList.remove("panning");
  }
  // 仅让转台接管画面内的手势，避免浏览器把松手后的第一次点按当作停止惯性滚动。
  on(surface, "touchstart", e => {
    if (station && e.cancelable) e.preventDefault();
  });
  on(surface, "pointerdown", e => {
    if (!station || drag || !e.isPrimary || e.button !== 0) return;
    surface.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, angle: station.listener.angle, width: surface.clientWidth };
    surface.classList.add("panning");
  });
  on(surface, "pointermove", e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!(e.buttons & 1)) return end(e);
    // 画面随手移动。用按下时的角度和屏幕宽度换算，不受帧率、像素密度和回放倍速影响。
    const dx = drag.x - e.clientX;
    if (Math.abs(dx) < 3 && !drag.moved) return;
    drag.moved = true;
    const offset = drag.angle - station.homeAngle + dx / drag.width * Math.PI / 2;
    const yaw = Math.atan2(Math.sin(offset), Math.cos(offset));
    station.listener.angle = station.homeAngle + (Math.abs(yaw) < .004 ? 0 : yaw);
    label();
    redraw();
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) on(surface, type, end);
  on(window, "blur", end);
  on(document, "visibilitychange", end);
  on(home, "click", () => {
    if (!station) return;
    end();
    station.listener.angle = station.homeAngle;
    label();
    redraw();
  });
  return {
    select(next) {
      end();
      station = next;
      surface.classList.toggle("station-pan", !!station);
      if (station) label();
    },
  };
}

// 场边观赛时能看到车群接近哪个机位。路线和机位只投影一次，不读取跟车相机。
function createStationMap(canvas, stations) {
  const width = 224, height = isLinear ? 46 : 128;
  canvas.width = width * 2;
  canvas.height = height * 2;
  const ctx = canvas.getContext("2d");
  ctx.scale(2, 2);
  const end = isLinear ? indexAtDistance(LAP_LENGTH) : N - 1;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (let i = 0; i <= end; i++) {
    left = Math.min(left, pts[i].x);
    top = Math.min(top, pts[i].y);
    right = Math.max(right, pts[i].x);
    bottom = Math.max(bottom, pts[i].y);
  }
  const scale = Math.min((width - 26) / (right - left), (height - 24) / Math.max(1, bottom - top));
  const x = p => width / 2 + (p.x - (left + right) / 2) * scale;
  const y = p => height / 2 + (p.y - (top + bottom) / 2) * scale;
  const path = new Path2D();
  for (let i = 0; i <= end; i++) path.lineTo(x(pts[i]), y(pts[i]));
  if (!isLinear) path.closePath();
  const pins = stations.map(s => ({ x: x(s.target), y: y(s.target) }));

  function pick(e) {
    const rect = canvas.getBoundingClientRect();
    const px = (e.clientX - rect.left) * width / rect.width;
    const py = (e.clientY - rect.top) * height / rect.height;
    let best = Infinity, index = 0;
    pins.forEach((pin, i) => {
      const d = (pin.x - px) ** 2 + (pin.y - py) ** 2;
      if (d < best) { best = d; index = i; }
    });
    return index;
  }

  function dot(cx, cy, r, fill, stroke, line = 1) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = line;
    ctx.stroke();
  }
  let last = -Infinity, previous = -1, previousAngle;
  function draw(cars, focus, index, ts, force) {
    const { listener, halfWidth } = stations[index];
    if (!force && previous === index && previousAngle === listener.angle && ts - last < 66) return;
    previous = index;
    previousAngle = listener.angle;
    last = ts;
    ctx.clearRect(0, 0, width, height);
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#718aa5";
    ctx.stroke(path);
    for (const pin of pins) dot(pin.x, pin.y, 3.2, "#102744", "#bdd4e8");
    const selected = pins[index];
    const spread = Math.atan(halfWidth);
    ctx.beginPath();
    ctx.moveTo(selected.x, selected.y);
    ctx.arc(selected.x, selected.y, 22, listener.angle - spread, listener.angle + spread);
    ctx.closePath();
    ctx.fillStyle = "#21dbff88";
    ctx.fill();
    ctx.strokeStyle = "#9cfcff";
    ctx.lineWidth = 1.2;
    ctx.stroke();
    dot(selected.x, selected.y, 7, "#21dbff55", "#4aeeff", 2);
    for (const car of cars) {
      if (car !== cars[focus] && !car.ghostHidden) dot(x(car), y(car), 2.8, "white", "#1e3551");
    }
    const car = cars[focus];
    if (!car.ghostHidden) dot(x(car), y(car), 4, "#ffce56", "#382100");
  }
  return { pick, draw };
}
