import { rankCars, renderStandings } from "../game/hud.js";
import { bindStationPicker } from "./stationMap.js";

const el = id => document.getElementById("replay" + id);

// 排名行按名次复用，选中车手始终绑定原始车位。触摸滚动列表时不切车。
export function bindStandings(on, cars, identity, maxLaps, select) {
  const list = el("StandingsList"), panel = el("Standings"), toggle = el("Ranking");
  const compact = matchMedia("(max-width: 920px), (max-height: 540px)");
  let reveal = true, previous = -1, previousRank = -1, pressed = null;

  function show(open) {
    panel.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    if (open) {
      reveal = true;
      if (previous >= 0) update(previous);
    }
  }
  function choose(index) {
    select(index);
    if (compact.matches) {
      show(false);
      toggle.focus({ preventScroll: true });
    }
  }
  function update(focus) {
    const sorted = rankCars(cars);
    const rank = sorted.findIndex(x => x.originalIdx === focus);
    const label = "P" + (rank + 1);
    if (el("Rank").textContent !== label) el("Rank").textContent = label;
    if (!panel.hidden) {
      renderStandings(list, el("StandingsHint"), sorted, focus, maxLaps, { replay: identity, fixed: identity.fixed });
      if (reveal || previous !== focus || (!compact.matches && previousRank !== rank && pressed == null)) {
        list.children[rank].scrollIntoView({ block: "nearest" });
        reveal = false;
      }
    }
    previous = focus;
    previousRank = rank;
  }
  on(toggle, "click", () => show(panel.hidden));
  on(compact, "change", () => show(!compact.matches));
  on(list, "pointerdown", e => { pressed = e.target.closest(".standing-row")?.dataset.idx; });
  on(list, "pointercancel", () => { pressed = null; });
  on(list, "click", e => {
    const row = e.target.closest(".standing-row");
    if (row) choose(Number(e.detail && pressed != null ? pressed : row.dataset.idx));
    pressed = null;
  });
  on(list, "keydown", e => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) choose(Number(e.target.dataset.idx));
  });
  toggle.hidden = false;
  show(!compact.matches);
  return {
    update,
    dispose() {
      show(false);
      toggle.hidden = true;
      list.replaceChildren();
      el("Subject").textContent = "";
    },
  };
}

export function bindTrackside(on, redraw) {
  return bindStationPicker(el("StationPanel"), el("Pan"), on, redraw, active => {
    el("RankHint").textContent = active ? "点击查看车手数据" : "点击行切换车手";
    for (const [side, label, key] of [["Left", "上一台", "Q"], ["Right", "下一台", "E"]]) {
      const btn = el(side);
      const text = active ? label : side === "Left" ? "左看" : "右看";
      btn.querySelector("span").textContent = text;
      btn.setAttribute("aria-label", (active ? text + "摄像机" : "按住向" + text) + " (" + key + ")");
      if (active) btn.removeAttribute("aria-pressed");
      else btn.setAttribute("aria-pressed", "false");
    }
  });
}

// 跟车按住左右看，固定机位每次按下只切一台。
export function bindLook(on, graphics, trackside) {
  const sides = { KeyQ: el("Left"), KeyE: el("Right") };
  function set(key, down) {
    if (trackside.current) {
      if (down) trackside.step(key === "KeyQ" ? -1 : 1);
      return;
    }
    if (key === "KeyQ") graphics.setLookLeft3D(down);
    else graphics.setLookRight3D(down);
    sides[key].setAttribute("aria-pressed", String(down));
  }
  function release() {
    for (const key of Object.keys(sides)) set(key, false);
  }
  function keyChange(e) {
    const key = e.code || ("Key" + e.key.toUpperCase());
    if (!Object.hasOwn(sides, key) || (e.type === "keydown" && (e.ctrlKey || e.altKey || e.metaKey))) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) set(key, e.type === "keydown");
  }
  for (const [key, button] of Object.entries(sides)) {
    on(button, "click", e => {
      if (trackside.current && !e.detail) set(key, true);
    });
    on(button, "pointerdown", e => {
      // 与现场观赛相同，触屏拖动后点换台直接响应按下，不等待浏览器合成 click。
      if (e.button !== 0 || !e.isPrimary) return;
      if (!trackside.current) button.setPointerCapture(e.pointerId);
      set(key, true);
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture", "blur"]) {
      on(button, type, () => set(key, false));
    }
    on(button, "contextmenu", e => e.preventDefault());
    for (const type of ["keydown", "keyup"]) on(button, type, e => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) set(key, type === "keydown");
    });
  }
  on(el("Viewer"), "keydown", keyChange);
  on(el("Viewer"), "keyup", keyChange);
  on(window, "blur", release);
  on(document, "visibilitychange", release);
  graphics.resetLookDirection3D(true);
  return () => {
    release();
    graphics.resetLookDirection3D(true);
  };
}
