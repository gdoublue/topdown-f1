import { AI_CONFIGS, applyCarConfig } from "../game/ai.js";
import { createCar, nearestIndex, updateRoadProfile } from "../car/physics.js";
import { surfaceAt } from "../track/surface.js";
import { currentTrack, currentTrackId, indexAtDistance, switchTrack } from "../track/geometry.js";
import { TRACKS } from "../track/tracks.js";
import { RACE_LAPS, setRaceLaps } from "../config.js";
import { race } from "../game/race.js";
import { resetCamera } from "../game/camera.js";
import { clearEffects } from "../game/effects.js";
import { snapCamera3D, lookInMotion } from "../render3d/camera3d.js";
import { SPECTATOR_CAMERAS } from "../render3d/cameraModes.js";
import { prepareCarAudio, prepareAudio, silenceAudio, updateAudio, updateTracksideAudio } from "../game/audio.js";
import { HZ, clock } from "./timeline.js";
import { makeSampler } from "./playback.js";
import { bindLook, bindStandings, bindTrackside } from "./controls.js";

const el = id => document.getElementById("replay" + id);

export function createPlayer(data, graphics, imported) {
  const { meta } = data;
  const models = meta.cars.map(c => AI_CONFIGS.find(cfg => cfg.id === c.id));
  if (!TRACKS.some(t => t.id === meta.trackId) || models.some(c => !c)) {
    throw new Error("本版本缺少该回放使用的赛道或车型");
  }
  const sample = makeSampler(data);
  const saved = { track: currentTrackId, laps: RACE_LAPS, state: race.state, camera: graphics.getCamera3DId() };
  const listeners = new AbortController();
  const on = (target, type, fn) => target.addEventListener(type, fn, { signal: listeners.signal });
  const seekBar = el("Seek"), eventList = el("Event"), camera = el("Camera");
  const end = meta.frames - 1;
  let cars, focus = Math.max(0, meta.player), position = 0, last = 0;
  let playing = true, audible = false, snap = true, redraw = false;
  let standings, releaseLook, trackside, lastFrame = -1;
  const cameraLabel = document.createElement("small");
  const identity = { player: meta.player, imported, fixed: false };

  function dispose() {
    listeners.abort();
    releaseLook?.();
    trackside?.dispose();
    standings?.dispose();
    silenceAudio();
    clearEffects();
    graphics.setCameraMode3D(saved.camera);
    if (currentTrackId !== saved.track) switchTrack(saved.track);
    setRaceLaps(saved.laps);
    race.state = saved.state;
    el("Marks").replaceChildren();
    for (const select of [camera, eventList]) select.replaceChildren();
  }
  function play(on) {
    playing = on;
    last = 0;
    el("Play").textContent = on ? "暂停" : position >= end ? "重播" : "播放";
    if (!on) silenceAudio();
  }
  function seek(frame) {
    position = Math.max(0, Math.min(end, frame));
    last = 0;
    resetTimeline();
    play(playing && position < end);
  }
  // 跨段时清空上一个时刻的发动机和声波历史。只换视角时沿用同一批声源。
  function resetTimeline() {
    snap = true;
    if (audible && playing) silenceAudio();
  }
  function toggle() {
    if (position >= end) seek(0);
    play(!playing);
  }
  function select(index) {
    if (!cars[index]) return;
    focus = index;
    const r = meta.cars[focus];
    el("Subject").textContent = "#" + r.number + " " + (r.name || models[focus].team);
    if (identity.fixed) redraw = true;
    else snap = true;
  }
  function changeCamera() {
    identity.fixed = camera.value === "trackside";
    graphics.resetLookDirection3D(true);
    trackside.show(identity.fixed);
    if (!identity.fixed) graphics.setCameraMode3D(camera.value);
    snap = true;
  }
  function render(ts) {
    if (!playing && !snap && !redraw && !lookInMotion()) return;
    const viewDt = last ? Math.min(.25, (ts - last) / 1000) : 1 / HZ;
    const dt = playing && last ? viewDt * Number(el("Rate").value) : 0;
    last = ts;
    const next = Math.min(end, position + dt * HZ);
    if (meta.cuts.some(f => f > position && f <= next)) resetTimeline();
    position = next;
    sample(cars, position);
    for (const c of cars) {
      // 跳转时按录像里程定位，在立交上下层重合处仍能找到正确路段。
      const near = nearestIndex(c.x, c.y, snap || dt > .25 ? indexAtDistance(c.raceDist) : c.nearIdx);
      c.nearIdx = c.idx = near.i;
      c.trackS = near.s;
      c.surf = surfaceAt(near, c.x, c.y);
      updateRoadProfile(c);
      if (c.pit) c.surf = 0;
    }
    const c = cars[focus];
    const station = trackside.current;
    if (snap) {
      clearEffects();
      if (!station) {
        resetCamera(c);
        snapCamera3D(c);
      }
    }
    const step = snap ? 1 / HZ : Math.min(.12, dt);
    graphics.render3D(cars, focus, step, { viewDt, trackside: station });
    if (audible && playing) {
      if (station) updateTracksideAudio(cars, station, dt, snap);
      else if (!c.ghostHidden) updateAudio(c, null, step, true, cars, graphics.getAudioView3D());
      else silenceAudio();
    }
    const frame = Math.floor(position);
    if (station) trackside.draw(cars, focus, ts, snap || redraw);
    if (snap || redraw || frame !== lastFrame) standings.update(focus);
    lastFrame = frame;
    const caption = station ? "· 固定 CAM " + station.number : "· 60 Hz";
    if (cameraLabel.textContent !== caption) cameraLabel.textContent = caption;
    seekBar.value = String(frame);
    el("Time").textContent = clock(position / HZ);
    el("Telemetry").textContent = c.ghostHidden ? "该车暂时不在场" :
      Math.round(Math.abs(c.speed) * 3.6) + " km/h  ·  " +
      (c.finished ? "已完赛" : "第 " + Math.min(c.lap, meta.laps) + "/" + meta.laps + " 圈");
    snap = redraw = false;
    if (playing && position >= end) play(false);
  }
  function shortcuts(e) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.code === "KeyV") {
      camera.selectedIndex = (camera.selectedIndex + 1) % camera.options.length;
      changeCamera();
    } else if (e.target.tagName === "SELECT" || e.target === seekBar) return;
    else if (e.code === "Space") toggle();
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight") seek(position + (e.key === "ArrowLeft" ? -10 : 10) * HZ);
    else if (/^[1-9]$/.test(e.key)) select(Number(e.key) - 1);
    else if (e.key === "[" || e.key === "]") select((focus + (e.key === "[" ? -1 : 1) + cars.length) % cars.length);
    else return;
    e.preventDefault();
  }
  try {
    if (meta.trackId !== currentTrackId) switchTrack(meta.trackId);
    setRaceLaps(meta.laps);
    race.state = "racing";
    // 独立车组只读回放数据，不复用联机实体，不推进物理、计圈或联网。
    cars = meta.cars.map((r, i) => Object.assign(applyCarConfig(createCar(i), models[i]), {
      number: r.number, seat: r.seat, driverCode: r.code, nickname: r.name, isRemote: true, isPlayer: false,
    }));
    graphics.preloadCars(cars, () => {}).then(() => { snap = true; }).catch(err => console.warn("[replay]", err));
    prepareCarAudio(cars);
    trackside = bindTrackside(on, () => { redraw = true; });
    releaseLook = bindLook(on, graphics, trackside);
    standings = bindStandings(on, cars, identity, meta.laps, select);
    graphics.setCameraMode3D("chase");
    const title = document.createElement("span");
    title.textContent = (meta.highlights ? "超车高光" : "比赛回放") + " · " + currentTrack.name;
    el("Title").replaceChildren(title, cameraLabel);
    seekBar.max = String(end);
    el("End").textContent = clock(end / HZ);
    el("Rate").value = "1";
    el("Sound").textContent = "声音关";
    el("Sound").setAttribute("aria-pressed", "false");
    SPECTATOR_CAMERAS.forEach(c => camera.add(new Option(c.label, c.id)));
    eventList.hidden = !meta.events.length;
    eventList.add(new Option("超车时刻", ""));
    for (const ev of meta.events) {
      const other = meta.cars[ev.other];
      const stamp = clock((ev.original ?? ev.frame) / HZ);
      eventList.add(new Option(stamp + "  超越 #" + other.number + " " + other.name, String(ev.frame)));
      const mark = document.createElement("i");
      mark.style.left = (ev.frame / end * 100) + "%";
      el("Marks").appendChild(mark);
    }
    on(camera, "change", changeCamera);
    on(eventList, "change", () => {
      if (!eventList.value) return;
      select(meta.player);
      seek(Number(eventList.value) - 10 * HZ);
      eventList.value = "";
      play(true);
    });
    on(el("Play"), "click", toggle);
    on(el("Next"), "click", () => seek(position + 10 * HZ));
    on(el("Back"), "click", () => seek(position - 10 * HZ));
    on(el("Sound"), "click", () => {
      audible = !audible;
      el("Sound").textContent = audible ? "声音开" : "声音关";
      el("Sound").setAttribute("aria-pressed", String(audible));
      if (audible) prepareAudio();
      else silenceAudio();
    });
    on(seekBar, "input", () => seek(Number(seekBar.value)));
    on(el("Viewer"), "keydown", shortcuts);
    on(window, "resize", () => { snap = true; });
    on(document, "visibilitychange", () => { if (document.hidden) play(false); });
    select(focus);
    play(true);
    return { render, dispose };
  } catch (err) {
    dispose();
    throw err;
  }
}
