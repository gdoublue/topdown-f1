// 统一开局菜单控制器（自动装配 PC 独立视图 DesktopLobbyView 或 手机端独立视图 MobileLobbyView）
// 核心改进：
//   1. PC 端与手机端彻底分套渲染（不同 DOM 骨架与交互节奏），视口切换时无损迁移 #onlineWrap 节点，联机状态不断线；
//   2. 完整收拢「01 模式大厅 → 02 赛车车库 → 03 赛道发车」与「联机大厅/房间/练习房」于同一套 QQ 飞车顶栏之下；
//   3. 全界面返回键 100% 统一在左上角，文案随层级动态变化，严格逐级返回上一层。
import { setRaceLaps } from "../config.js";
import { currentTrack, currentTrackId } from "../track/geometry.js";
import { AI_CONFIGS, TRACKS, detectMobileUI } from "./menu/menuData.js";
import {
  buildDesktopShellMarkup,
  renderDesktopHeroPreview,
  renderDesktopCarGarage,
  renderDesktopTrackStage,
} from "./menu/DesktopLobbyView.js";
import {
  buildMobileShellMarkup,
  renderMobileCarGarage,
  previewMobileCar,
  renderMobileTrackStage,
} from "./menu/MobileLobbyView.js";

const ONLINE_INNER_HTML = `
  <div id="onlineAddrStep" class="qq-online-card">
    <div class="qq-online-card-head">
      <span class="qmb-tag gold">🌐 MULTIPLAYER SERVER</span>
      <h3>连接联机竞速服务器</h3>
      <p>填写车手昵称与联机服务器地址，进入好友对战房间与全服赛道排行榜</p>
    </div>
    <div class="online-addr-row">
      <label class="ol-addr-field">
        <span class="ol-field-lbl">👤 车手昵称</span>
        <input id="nicknameInput" type="text" maxlength="12" placeholder="1-12 字车手名" title="昵称将显示在房间与排行榜中">
      </label>
      <label class="ol-addr-field ol-addr-url">
        <span class="ol-field-lbl">🔗 服务器地址</span>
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
  <div id="onlinePracticeRoom" class="qq-online-practice hidden"></div>
`;

export class LobbyMenu {
  constructor(mountEl, options = {}) {
    this.root = mountEl;
    this.cb = {
      onSelectMode: options.onSelectMode || null,
      onSelectCar: options.onSelectCar || null,
      onConfirmTrack: options.onConfirmTrack || null,
      onSpectate: options.onSpectate || null,
      onBack: options.onBack || null,
      onOpenAutopilot: options.onOpenAutopilot || null,
    };
    this.step = "mode";              // mode | car | track | online
    this.pendingMode = "vs";         // solo | vs
    this.onlineSubView = "addr";     // addr | lobby | room | practice
    this.selectedCarId = AI_CONFIGS[0]?.id || null;
    this.selectedTrackId = currentTrackId || TRACKS[0]?.id || "shanghai";
    this.isMobile = detectMobileUI();
    this._mounted = false;
  }

  mount() {
    if (!this.root || this._mounted) return;
    this._mounted = true;
    this._renderShell(true);
    this._bindEvents();
    this.showModeStep();

    // 响应窗口尺寸/横竖屏切换：若跨过 PC ↔ 手机阈值，无损迁移 #onlineWrap 子节点并切换专属视图
    window.addEventListener("resize", () => {
      const nextMobile = detectMobileUI();
      if (nextMobile !== this.isMobile) {
        this.isMobile = nextMobile;
        this._swapViewportShell();
      }
    });
  }

  _renderShell(initial = false) {
    this.root.classList.add("lobby-overlay");
    this.root.classList.toggle("is-mobile-ui", this.isMobile);
    this.root.classList.toggle("is-desktop-ui", !this.isMobile);
    const onlineHtml = initial ? ONLINE_INNER_HTML : "";
    this.root.innerHTML = this.isMobile
      ? buildMobileShellMarkup(onlineHtml)
      : buildDesktopShellMarkup(onlineHtml);
  }

  _swapViewportShell() {
    const oldOnline = this.root.querySelector("#onlineWrap");
    const savedNodes = [];
    if (oldOnline) {
      while (oldOnline.firstChild) savedNodes.push(oldOnline.removeChild(oldOnline.firstChild));
    }
    const wasOpen = this.root.classList.contains("open");
    this._renderShell(false);
    if (wasOpen) this.root.classList.add("open");

    const newOnline = this.root.querySelector("#onlineWrap");
    if (newOnline) {
      for (const n of savedNodes) newOnline.appendChild(n);
    }
    // 通知自动驾驶模块刷新新顶栏上的按钮文案
    window.dispatchEvent(new CustomEvent("lobbyremount"));

    if (this.step === "mode") this.showModeStep();
    else if (this.step === "car") this.showCarStep(this.pendingMode, this.selectedCarId);
    else if (this.step === "track") this.showTrackStep(this.selectedTrackId);
    else if (this.step === "online") this.showOnlineStep();
  }

  _bindEvents() {
    this.root.addEventListener("click", (e) => {
      // 1. 统一左上角返回键
      if (e.target.closest("#backToModeBtn")) {
        this.cb.onBack?.(this.step);
        return;
      }

      // 2. 顶栏 AI 观战快捷入口
      if (e.target.closest("#qqSpectateBtn")) {
        this.cb.onSpectate?.();
        return;
      }

      // 3. 顶栏自动驾驶按钮（委托绑定，重挂载后依然有效）
      if (e.target.closest("#autopilotOpenBtn")) {
        this.cb.onOpenAutopilot?.();
        return;
      }

      // 4. PC 顶部步骤面包屑：支持点击已完成的更早步骤快速回退
      const jumpBtn = e.target.closest("[data-jump-step]");
      if (jumpBtn) {
        const target = jumpBtn.getAttribute("data-jump-step");
        if (target === "mode" && this.step !== "mode") {
          this.cb.onBack?.("to-mode");
        } else if (target === "car" && this.step === "track") {
          this.cb.onBack?.("track");
        }
        return;
      }

      // 5. 模式大厅卡片
      const modeCard = e.target.closest(".mode-card");
      if (modeCard) {
        this.cb.onSelectMode?.(modeCard.getAttribute("data-mode"));
        return;
      }

      // 6. 车库：点击卡片即刻切换展示台；点击「选定战车」主按钮进入第 3 步选赛道
      const launchBtn = e.target.closest("#garageLaunchBtn");
      if (launchBtn && this.selectedCarId) {
        this.cb.onSelectCar?.(this.selectedCarId);
        return;
      }
      const carCard = e.target.closest(".car-card, .qqm-dock-card");
      if (carCard) {
        const id = carCard.getAttribute("data-car-id");
        this.selectPreviewCar(id);
        return;
      }

      // 7. 赛道与圈数页：选圈数 / 选赛道 / 立即发车
      const lapChip = e.target.closest("[data-lobby-laps]");
      if (lapChip) {
        setRaceLaps(Number(lapChip.getAttribute("data-lobby-laps")) || 0);
        this.renderTrackStage();
        return;
      }
      const trackCard = e.target.closest("[data-lobby-track]");
      if (trackCard) {
        this.selectedTrackId = trackCard.getAttribute("data-lobby-track") || this.selectedTrackId;
        this.renderTrackStage();
        return;
      }
      if (e.target.closest("#lobbyRaceStartBtn")) {
        this.cb.onConfirmTrack?.(this.selectedTrackId);
      }
    });

    // PC 双击快捷交互：双击赛车卡直接选定进赛道页；双击赛道卡直接发车
    this.root.addEventListener("dblclick", (e) => {
      if (this.isMobile) return;
      const carCard = e.target.closest(".car-card, .qqm-dock-card");
      if (carCard) {
        const id = carCard.getAttribute("data-car-id");
        if (id) {
          this.selectPreviewCar(id);
          this.cb.onSelectCar?.(id);
        }
        return;
      }
      const trackCard = e.target.closest("[data-lobby-track]");
      if (trackCard) {
        const tid = trackCard.getAttribute("data-lobby-track");
        if (tid) {
          this.selectedTrackId = tid;
          this.cb.onConfirmTrack?.(tid);
        }
      }
    });

    // 键盘无障碍支持
    this.root.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const modeCard = e.target.closest(".mode-card");
      if (modeCard) {
        e.preventDefault();
        this.cb.onSelectMode?.(modeCard.getAttribute("data-mode"));
        return;
      }
      const carCard = e.target.closest(".car-card, .qqm-dock-card");
      if (carCard) {
        e.preventDefault();
        const id = carCard.getAttribute("data-car-id");
        if (id === this.selectedCarId) this.cb.onSelectCar?.(id);
        else this.selectPreviewCar(id);
        return;
      }
      const trackCard = e.target.closest("[data-lobby-track]");
      if (trackCard) {
        e.preventDefault();
        const tid = trackCard.getAttribute("data-lobby-track");
        if (tid === this.selectedTrackId) this.cb.onConfirmTrack?.(tid);
        else {
          this.selectedTrackId = tid;
          this.renderTrackStage();
        }
      }
    });
  }

  _updateChrome({ title, desc, showBack, backLabel = "返回", stepBadge = "" }) {
    const titleEl = this.root.querySelector("#startTitle");
    const descEl = this.root.querySelector("#startDesc");
    const backBtn = this.root.querySelector("#backToModeBtn");
    const backLbl = this.root.querySelector("#qqBackLabel");
    const homeLogo = this.root.querySelector("#qqmHomeLogo");
    const badgeEl = this.root.querySelector("#qqmStepBadge");
    const spectateBtn = this.root.querySelector("#qqSpectateBtn");
    const stepper = this.root.querySelector("#lobbySteps");

    if (titleEl && title != null) titleEl.textContent = title;
    if (descEl && desc != null) descEl.textContent = desc;
    if (backBtn) backBtn.classList.toggle("hidden", !showBack);
    if (backLbl) backLbl.textContent = backLabel;
    // 手机端：二级页隐藏左上角品牌字，把空间完整让给大号「‹ 返回」按钮
    if (homeLogo) homeLogo.classList.toggle("hidden", !!showBack);
    if (spectateBtn) spectateBtn.classList.toggle("hidden", this.step !== "mode");
    // 房间内由「我的出战赛车」提供个人智驾入口，全局入口不显示旧的个人偏好。
    this.root.querySelector("#autopilotOpenBtn")?.classList.toggle("hidden", this.step === "online" && this.onlineSubView === "room");

    if (badgeEl) {
      badgeEl.textContent = stepBadge;
      badgeEl.classList.toggle("hidden", !stepBadge);
    }

    if (stepper) {
      stepper.classList.toggle("hidden", this.step === "online");
      const order = ["mode", "car", "track"];
      const curIdx = order.indexOf(this.step);
      stepper.querySelectorAll(".qq-step").forEach((btn) => {
        const s = btn.getAttribute("data-jump-step");
        const idx = order.indexOf(s);
        btn.classList.toggle("active", s === this.step);
        btn.classList.toggle("done", idx >= 0 && idx < curIdx);
        btn.disabled = idx > curIdx;
      });
    }
  }

  _switchSection(which) {
    this.step = which;
    this.root.querySelector("#modeCards")?.classList.toggle("hidden", which !== "mode");
    this.root.querySelector("#carSelectWrap")?.classList.toggle("hidden", which !== "car");
    this.root.querySelector("#lobbyTrackWrap")?.classList.toggle("hidden", which !== "track");
    this.root.querySelector("#onlineWrap")?.classList.toggle("hidden", which !== "online");
    this.root.querySelector(".start-footer")?.classList.toggle("hidden", which === "online");
  }

  showModeStep() {
    this._switchSection("mode");
    this._updateChrome({
      title: "竞速大厅",
      desc: "选择玩法模式开启极速对决",
      showBack: false,
      stepBadge: "",
    });
    if (!this.isMobile) {
      const car = AI_CONFIGS.find(c => c.id === this.selectedCarId) || AI_CONFIGS[0];
      renderDesktopHeroPreview(this.root, currentTrack, car);
    }
  }

  showCarStep(m, keepCarId = null) {
    if (m) this.pendingMode = m;
    if (keepCarId && AI_CONFIGS.some(c => c.id === keepCarId)) {
      this.selectedCarId = keepCarId;
    } else if (!AI_CONFIGS.some(c => c.id === this.selectedCarId)) {
      this.selectedCarId = AI_CONFIGS[0]?.id || null;
    }
    this._switchSection("car");
    this._updateChrome({
      title: "赛车车库",
      desc: this.pendingMode === "solo"
        ? "单人计时赛 · 选择你的刷圈座驾"
        : "竞速大奖赛 · 选择座驾与全场 AI 争冠",
      showBack: true,
      backLabel: "返回大厅",
      stepBadge: "2/3",
    });
    this.renderCarCards();
  }

  showTrackStep(trackId = null) {
    this.selectedTrackId = trackId || currentTrackId || this.selectedTrackId || TRACKS[0]?.id;
    this._switchSection("track");
    this._updateChrome({
      title: "选择赛道",
      desc: "选定赛道与比赛圈数，准备发车",
      showBack: true,
      backLabel: "返回车库",
      stepBadge: "3/3",
    });
    this.renderTrackStage();
  }

  showOnlineStep() {
    this._switchSection("online");
    this.setOnlineSubView(this.onlineSubView);
  }

  setOnlineSubView(subView) {
    this.onlineSubView = subView || "addr";
    if (this.step !== "online") return;
    if (subView === "room") {
      this._updateChrome({
        title: "对战房间",
        desc: "选好赛车准备就绪，等待房主发车",
        showBack: true,
        backLabel: "离开房间",
      });
    } else if (subView === "practice") {
      this._updateChrome({
        title: "单人在线练习房",
        desc: "完赛后有效成绩自动上传全服排行榜",
        showBack: true,
        backLabel: "返回联机大厅",
      });
    } else if (subView === "lobby") {
      this._updateChrome({
        title: "在线联机大厅",
        desc: "加入好友房间同场 PK，或查看全服赛道榜",
        showBack: true,
        backLabel: "返回主大厅",
      });
    } else {
      this._updateChrome({
        title: "在线联机对战",
        desc: "连接服务器进入多人房间与全服排行榜",
        showBack: true,
        backLabel: "返回大厅",
      });
    }
  }

  selectPreviewCar(carId) {
    const cfg = AI_CONFIGS.find(c => c.id === carId) || AI_CONFIGS[0];
    if (!cfg) return;
    this.selectedCarId = cfg.id;
    // 手机端：原地更新选中态与展示台，避免整条车库坞重建导致横向滚动位置回到最左
    if (this.isMobile && previewMobileCar(this.root, cfg.id)) return;
    this.renderCarCards();
  }

  renderCarCards() {
    if (this.isMobile) renderMobileCarGarage(this.root, this.selectedCarId);
    else renderDesktopCarGarage(this.root, this.selectedCarId);
  }

  renderTrackStage() {
    if (this.isMobile) renderMobileTrackStage(this.root, this.selectedTrackId, this.selectedCarId);
    else renderDesktopTrackStage(this.root, this.selectedTrackId, this.selectedCarId);
  }

  open() {
    if (!this.isMobile && this.step === "mode") {
      const car = AI_CONFIGS.find(c => c.id === this.selectedCarId) || AI_CONFIGS[0];
      renderDesktopHeroPreview(this.root, currentTrack, car);
    }
    this.root?.classList.add("open");
  }

  close() {
    this.root?.classList.remove("open");
  }
}
