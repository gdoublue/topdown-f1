import { createPrixGrid, swapGridSlots } from "../../game/startingGrid.js";
import { openStartingGrid } from "./StartingGrid.js";
import { currentTrackId } from "../../track/geometry.js";
import { AI_CONFIGS, TRACKS, LAP_CHOICES, carPreview, getCarStats, getTrackStats } from "./menuData.js";
import { icon } from "./LobbyView.js";
import { openRacePicker } from "./RacePicker.js";

// 大奖赛和计时赛共享本地选择，在线练习房使用独立实例。
export class RaceRoom {
  constructor(root, onStart, practice = false) {
    this.car = AI_CONFIGS[0];
    this.track = TRACKS.find(t => t.id === currentTrackId) || TRACKS[0];
    this.laps = 0;
    this.mode = practice ? "practice" : "vs";
    root.innerHTML = `
      <button type="button" class="room-car" aria-haspopup="dialog"></button>
      <div class="race-setup">
        <div class="race-settings">
          <button type="button" class="room-track" aria-haspopup="dialog"></button>
          <button type="button" class="grid-open" aria-haspopup="dialog" hidden></button>
          <label class="room-laps">
            <span>${icon("laps")} 比赛圈数</span>
            <span class="lap-choice"><select aria-label="比赛圈数"></select>${icon("next")}</span>
          </label>
        </div>
        <button type="button" class="race-primary launch-race" id="${practice ? "practiceStartBtn" : "lobbyRaceStartBtn"}">
          <span>${practice ? "发车冲榜" : "立即发车"}</span>${icon("race")}
        </button>
      </div>`;
    this.carBtn = root.querySelector(".room-car");
    this.trackBtn = root.querySelector(".room-track");
    this.gridBtn = root.querySelector(".grid-open");
    this.gridBtn.addEventListener("click", () => this.editGrid());
    this.lapsSelect = root.querySelector("select");
    this.carBtn.addEventListener("click", () => this.chooseCar());
    this.trackBtn.addEventListener("click", () => {
      openRacePicker("track", this.track.id, track => {
        this.track = track;
        this.renderTrack();
      });
    });
    this.lapsSelect.addEventListener("change", () => {
      this.laps = Number(this.lapsSelect.value);
      this.updateDistance();
    });
    root.querySelector(".launch-race").addEventListener("click", () => {
      onStart({ carId: this.car.id, trackId: this.track.id, laps: this.track.linear ? 0 : this.laps,
        grid: this.mode === "vs" ? this.grid : undefined });
    });
  }

  show(mode, setup = {}) {
    this.mode = mode;
    if (setup.trackId) this.track = TRACKS.find(t => t.id === setup.trackId) || this.track;
    if (setup.laps != null && !this.track.linear) this.laps = setup.laps;
    this.renderCar();
    this.renderTrack();
  }

  chooseCar(onChange) {
    openRacePicker("car", this.car.id, car => {
      if (!this.gridEdited && this.car !== car) this.grid = null;
      this.car = car;
      this.renderCar();
      onChange?.();
    });
  }

  editGrid() {
    let draft = { ...this.grid, aiSlots: this.grid.aiSlots.slice() };
    let car = this.car;
    const state = () => ({
      aiSlots: draft.aiSlots, players: [{ gridPos: draft.playerPos, carId: car.id, mine: true }],
      admin: true, fillAI: true
    });
    const editor = openStartingGrid(state(), {
      change: patch => {
        if (patch.gridPos != null) {
          swapGridSlots(draft.aiSlots, draft.playerPos, patch.gridPos);
          draft.playerPos = patch.gridPos;
        } else if (patch.aiSlot) {
          const { gridPos, carId, driverId } = patch.aiSlot;
          draft.aiSlots[gridPos] = carId ? { carId, driverId } : null;
        } else if (patch.carId) {
          car = AI_CONFIGS.find(c => c.id === patch.carId);
        }
        editor.update(state());
      },
      reset: () => {
        draft = createPrixGrid(car.id);
        editor.update(state());
      },
      confirm: () => {
        this.grid = draft;
        this.car = car;
        this.gridEdited = true;
        this.renderCar();
      }
    });
  }

  renderCar() {
    const car = this.car;
    this.gridBtn.hidden = this.mode !== "vs";
    if (this.mode === "vs") {
      this.grid ??= createPrixGrid(car.id);
      this.gridBtn.innerHTML = `<span>${icon("people")} 发车位与 AI 对手</span>
        <strong>P${this.grid.playerPos + 1} ${icon("next")}</strong>`;
    }
    const { grade, category, vmax } = getCarStats(car);
    const field = this.mode === "vs"
      ? `${1 + this.grid.aiSlots.filter(Boolean).length} 车同场`
      : this.mode === "practice" ? "完赛自动上传成绩" : "单人挑战";
    this.carBtn.innerHTML = `
      <img class="show-car" src="${carPreview(car)}" alt="">
      <span class="room-identity">
        <span class="room-field">${icon(this.mode === "vs" ? "people" : "laps")}${field}</span>
        <strong><i class="car-grade">${grade}</i> ${car.team} ${car.model}</strong>
        <small>${category} <i></i> 极速 ${vmax} km/h</small>
      </span>
      <span class="change-btn">${icon("switch")} 更换赛车</span>`;
  }

  renderTrack() {
    const t = getTrackStats(this.track);
    this.trackBtn.innerHTML = `
      <span class="track-cap">
        <span>${icon("pin")} 比赛赛道</span>
        <span class="change-btn">${icon("switch")} 更换赛道</span>
      </span>
      <span class="room-map"><img src="${t.thumb}" alt=""></span>
      <strong>${t.name}</strong>
      <span class="track-data">
        <span>${t.km} km</span><span>${t.turns} 弯</span><span class="race-distance"></span>
      </span>`;
    this.lapsSelect.disabled = !!t.linear;
    const choices = LAP_CHOICES.includes(this.laps) ? LAP_CHOICES : [...LAP_CHOICES, this.laps];
    this.lapsSelect.innerHTML = t.linear
      ? '<option value="0">单程冲刺</option>'
      : choices.map(n => `<option value="${n}" ${n === this.laps ? "selected" : ""}>${n ? n + " 圈" : "推荐 · " + t.recLaps + " 圈"}</option>`).join("");
    this.updateDistance();
  }

  updateDistance() {
    const t = this.track;
    const km = t.length * (this.laps || t.laps) / 1000;
    this.trackBtn.querySelector(".race-distance").textContent = t.linear ? "单程" : "共 " + km.toFixed(2) + " km";
  }
}
