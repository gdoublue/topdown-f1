import { AI_CONFIGS, TRACKS, carPreview, getCarStats, getTrackStats } from "./menuData.js";
import { icon } from "./LobbyView.js";

function carTile(car) {
  const { grade, category, vmax } = getCarStats(car);
  return `<button type="button" class="pick-tile car-card" data-car-id="${car.id}" style="--paint:${car.color}">
    <span class="car-grade">${grade}</span>
    <img src="${carPreview(car)}" alt="">
    <strong>${car.team} ${car.model}</strong>
    <small>${category} · ${vmax} km/h</small>
    <i>${icon("done")}</i>
  </button>`;
}

function trackTile(track) {
  const { id, name, thumb, km, turns, linear } = getTrackStats(track);
  return `<button type="button" class="pick-tile lobby-track-card" data-lobby-track="${id}">
    <img src="${thumb}" alt="">
    <strong>${name}</strong>
    <small>${km} km · ${linear ? "单程冲刺" : turns + " 弯"}</small>
    <i>${icon("done")}</i>
  </button>`;
}

function carDetails(car) {
  const s = getCarStats(car);
  const stats = [
    ["极速", s.vmax + " km/h", s.speedPct],
    ["加速", s.accelScore, s.accelScore],
    ["抓地", s.grip + " G", s.gripPct],
    ["制动", s.brake + "%", s.brakePct],
  ];
  return `<strong>${car.team} ${car.model} <small>${s.trait}</small></strong>
    <div class="pick-stats">${stats.map(([label, value, width]) => `
      <div>${label}<b>${value}</b><i style="--value:${width}%"></i></div>`).join("")}</div>`;
}

function trackDetails(track) {
  return `<strong>${track.name} <small>${track.linear ? "单程冲刺" : "推荐 " + track.laps + " 圈"}</small></strong>
    <p>${track.desc}</p>`;
}

export function closeRacePicker() {
  document.querySelector("dialog.race-picker[open]")?.close();
}

// 预览只写入弹窗草稿。确认后才改房间配置或向联机房间发消息。
export function openRacePicker(kind, currentId, apply) {
  const cars = kind === "car";
  const options = cars ? AI_CONFIGS : TRACKS;
  let draft = options.find(option => option.id === currentId) || options[0];
  const dialog = document.createElement("dialog");
  dialog.className = "race-picker";
  dialog.setAttribute("aria-labelledby", "pickerTitle");
  dialog.innerHTML = `
    <div class="picker-body">
      <header>
        <h2 id="pickerTitle">${cars ? "选择赛车" : "选择赛道"}</h2>
        <span>${options.length} ${cars ? "辆赛车" : "条赛道"}</span>
        <button type="button" class="picker-close" aria-label="取消选择">${icon("close")}</button>
      </header>
      <div class="pick-grid" id="${cars ? "carCardsGrid" : "lobbyTrackGrid"}">
        ${options.map(cars ? carTile : trackTile).join("")}
      </div>
      <footer>
        <div class="pick-details" aria-live="polite"></div>
        <button type="button" class="race-primary picker-confirm">确认选择 ${icon("done")}</button>
      </footer>
    </div>`;
  const tiles = [...dialog.querySelectorAll(".pick-tile")];
  function preview(selected) {
    draft = selected;
    tiles.forEach((tile, i) => {
      tile.classList.toggle("selected", options[i] === draft);
      tile.setAttribute("aria-pressed", String(options[i] === draft));
    });
    dialog.querySelector(".pick-details").innerHTML = cars ? carDetails(draft) : trackDetails(draft);
  }
  tiles.forEach((tile, i) => tile.addEventListener("click", () => preview(options[i])));
  dialog.addEventListener("click", e => {
    if (e.target === dialog || e.target.closest(".picker-close")) dialog.close();
    if (e.target.closest(".picker-confirm")) {
      dialog.close();
      apply(draft);
    }
  });
  // 原生 dialog 负责焦点和 Esc。阻止同一次按键传到比赛的全局快捷键。
  dialog.addEventListener("keydown", e => e.stopPropagation());
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  preview(draft);
  const active = dialog.querySelector(".selected");
  active.autofocus = true;
  document.getElementById("startModal").append(dialog);
  dialog.showModal();
  active.scrollIntoView({ block: "nearest" });
}
