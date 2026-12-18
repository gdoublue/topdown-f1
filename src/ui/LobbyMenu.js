import { lobbyMarkup, icon } from "./menu/LobbyView.js";
import { carPreview } from "./menu/menuData.js";
import { RaceRoom } from "./menu/RaceRoom.js";
import { closeRacePicker } from "./menu/RacePicker.js";
import { closeStartingGrid } from "./menu/StartingGrid.js";

const ONLINE_INNER_HTML = `
  <div id="onlineAddrStep" class="qq-online-card">
    <div class="qq-online-card-head">
      <span class="qmb-tag gold">MULTIPLAYER</span>
      <h3>连接联机大厅</h3>
      <p>开房与好友同场竞速，或在练习房挑战全服纪录</p>
    </div>
    <div class="online-addr-row">
      <label class="ol-addr-field">
        <span class="ol-field-lbl">车手昵称</span>
        <input id="nicknameInput" type="text" maxlength="12" placeholder="1-12 字车手名" title="昵称将显示在房间与排行榜中">
      </label>
      <label class="ol-addr-field ol-addr-url">
        <span class="ol-field-lbl">服务器地址</span>
        <input id="serverAddrInput" type="text" spellcheck="false" placeholder="ws://localhost:8081">
      </label>
      <button id="serverConnectBtn" class="qq-cta-btn online-connect-cta" type="button"><span>连接大厅</span><em>▸</em></button>
    </div>
    <div id="onlineStatus" class="online-status"></div>
  </div>

  <div id="onlineLobby" class="qq-online-lobby hidden">
    <div class="online-lobby-head ol-lobby-bar">
      <div class="online-tabs">
        <button class="online-tab active" data-tab="rooms" type="button">🏠 对战房间 <small>ROOMS</small></button>
        <button class="online-tab" data-tab="boards" type="button">🏆 全服排行榜 <small>RANK</small></button>
      </div>
      <div class="online-lobby-right">
        <span id="onlineConnInfo" class="online-conn-info"></span>
        <span class="online-lobby-actions">
          <button id="onlinePracticeBtn" class="qq-pill-btn qq-pill-accent" type="button" title="进入单人在线练习房，完赛成绩自动上传排行榜">⏱ 练习冲榜</button>
          <button id="onlineDisconnectBtn" class="qq-pill-btn qq-pill-ghost" type="button">断开</button>
        </span>
      </div>
    </div>
    <div id="lobbyBody" class="qq-lobby-body"></div>
  </div>

  <div id="onlineRoom" class="qq-online-room hidden"></div>
  <div id="onlinePracticeRoom" class="race-room hidden"></div>
`;

export class LobbyMenu {
  constructor(root, callbacks) {
    this.root = root;
    this.cb = callbacks;
    this.step = "mode";
    this.onlineSubView = "addr";
  }

  mount() {
    const root = this.root;
    root.innerHTML = lobbyMarkup(ONLINE_INNER_HTML);
    root.tabIndex = -1;
    this.room = new RaceRoom(root.querySelector("#raceRoom"), this.cb.onStartRace);
    this.homeCar = root.querySelector(".home-car");
    this.homeCar.addEventListener("click", () => this.room.chooseCar(() => this.renderHomeCar()));
    root.querySelector("#backToModeBtn").addEventListener("click", () => this.cb.onBack(this.step));
    root.querySelector("#qqSpectateBtn").addEventListener("click", this.cb.onSpectate);
    root.querySelectorAll("[data-mode]").forEach(button => {
      button.addEventListener("click", () => this.cb.onSelectMode(button.dataset.mode));
    });
    // 让原生按钮和下拉框响应空格与方向键，避免被驾驶输入拦截。
    root.addEventListener("keydown", e => {
      if (e.key !== "Escape" && e.target.closest("button, select")) e.stopPropagation();
    });
    this.showModeStep();
  }

  renderHomeCar() {
    const car = this.room.car;
    this.homeCar.innerHTML = `
      <img class="show-car" src="${carPreview(car)}" alt="">
      <span class="home-name"><i style="background:${car.color}"></i>${car.team} ${car.model} <b>${icon("switch")} 换车</b></span>`;
  }

  _switchSection(step) {
    closeRacePicker();
    closeStartingGrid();
    this.step = step;
    this.root.dataset.step = step;
    for (const [id, view] of [["modeCards", "mode"], ["raceRoom", "room"], ["onlineWrap", "online"]]) {
      this.root.querySelector("#" + id).classList.toggle("hidden", step !== view);
    }
    this.root.querySelector("#backToModeBtn").classList.toggle("hidden", step === "mode");
    this.root.querySelector("#qqSpectateBtn").classList.toggle("hidden", step !== "mode");
    if (this.root.classList.contains("open")) this.root.focus({ preventScroll: true });
  }

  _setHeader(title, backLabel = "返回大厅") {
    this.root.querySelector("#startTitle").textContent = title;
    this.root.querySelector("#qqBackLabel").textContent = backLabel;
    this.root.querySelector("#backToModeBtn").setAttribute("aria-label", backLabel);
    // 联机对战房间遵循房主规则，由房间内的智驾入口管理。
    this.root.querySelector("#autopilotOpenBtn").classList.toggle("hidden",
      this.step === "online" && this.onlineSubView === "room");
  }

  showModeStep() {
    this._switchSection("mode");
    this._setHeader("竞速大厅");
    this.renderHomeCar();
  }

  showRaceRoom(mode, setup) {
    this._switchSection("room");
    this._setHeader(mode === "training" ? "教学模式" : mode === "solo" ? "单人计时赛" : "竞速大奖赛");
    if (mode === "training") this.root.querySelector("#autopilotOpenBtn").classList.add("hidden");
    this.room.show(mode, setup);
  }

  showOnlineStep() {
    this._switchSection("online");
    this.setOnlineSubView(this.onlineSubView);
  }

  setOnlineSubView(view) {
    if (this.step === "online" && this.onlineSubView !== view) closeRacePicker();
    this.onlineSubView = view;
    this.root.dataset.onlineView = view;
    if (this.step !== "online") return;
    if (view === "room") this._setHeader("对战房间", "离开房间");
    else if (view === "practice") this._setHeader("练习冲榜", "返回联机大厅");
    else if (view === "lobby") this._setHeader("联机大厅", "返回主大厅");
    else this._setHeader("联机对战");
  }

  open() {
    const opening = !this.root.classList.contains("open");
    this.root.classList.add("open");
    this.root.inert = false;
    if (opening) this.root.focus({ preventScroll: true });
  }

  close() {
    closeRacePicker();
    closeStartingGrid();
    this.root.classList.remove("open");
    this.root.inert = true;
  }
}
