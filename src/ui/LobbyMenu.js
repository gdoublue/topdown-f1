// 独立封装的开局菜单组件（QQ 飞车手游竞速大厅风格）
// 职责：自包含渲染 大厅模式选择 / 赛车车库 / 在线联机容器，对外通过回调与方法通信，零侵入游戏主循环。
import { AI_CONFIGS } from "../game/ai.js";
import { currentTrack } from "../track/geometry.js";

function isTouchDevice() {
  return typeof window !== "undefined" && (
    window.matchMedia?.("(pointer: coarse)").matches ||
    navigator.maxTouchPoints > 0 ||
    window.innerWidth <= 820
  );
}

function getCarMeta(cfg) {
  const perf = cfg.perf || {};
  const vmax = perf.maxSpeed ? Math.round(perf.maxSpeed[0] * 3.6) : 360;
  const grip = perf.latGrip ? Number((perf.latGrip / 9.81).toFixed(1)) : 4.6;
  const brake = Math.round((perf.brakeMult ?? 1) * 100);
  const isEV = perf.powerKW != null;
  const isOffroad = cfg.livery === "offroad";
  const accelScore = isEV
    ? Math.min(100, Math.round(((perf.launchAccel ?? 12) / 15) * 100))
    : Math.min(100, Math.round((perf.accelMult ?? 1) * 86));
  const speedPct = Math.max(12, Math.min(100, Math.round((vmax / 500) * 100)));
  const gripPct = Math.max(12, Math.min(100, Math.round((grip / 5.2) * 100)));
  const brakePct = Math.max(15, Math.min(100, Math.round((Math.min(1.15, perf.brakeMult ?? 1) / 1.15) * 100)));
  const grade = isOffroad ? "A+" : (isEV ? "S" : "S+");
  const category = isOffroad ? "全地形越野 · 4×4" : (isEV ? "纯电超跑 · HYPER EV" : "F1 方程式 · OPEN WHEEL");
  return { vmax, grip, brake, accelScore, speedPct, gripPct, brakePct, grade, category };
}

export class LobbyMenu {
  constructor(mountEl, options = {}) {
    this.root = mountEl;
    this.cb = {
      onSelectMode: options.onSelectMode || null,
      onSelectCar: options.onSelectCar || null,
      onBack: options.onBack || null,
    };
    this.step = "mode";        // mode | car | online
    this.pendingMode = "vs";
    this.selectedCarId = AI_CONFIGS[0]?.id || null;
    this._mounted = false;
  }

  mount() {
    if (!this.root || this._mounted) return;
    this._mounted = true;
    this.root.className = "lobby-overlay";
    this.root.innerHTML = this._buildMarkup();
    this._bindEvents();
    this.syncTrackBanner();
    this.showModeStep();
  }

  _buildMarkup() {
    const mobile = isTouchDevice();
    const ctrlHint = mobile
      ? `<span><b>◀ ▶</b> 滑动/点按转向</span><span><b>油门/刹车</b> 拟真线性踏板 & 按键双模式</span>`
      : `<span><b>J / W</b> 油门</span><span><b>K</b> 轻刹 <b>L</b> 重刹倒车</span><span><b>← → / A D</b> 转向</span><span><b>B</b> 自动驾驶</span>`;

    return `
      <div class="lobby-bg" aria-hidden="true">
        <div class="lobby-bg-glow lobby-bg-glow-1"></div>
        <div class="lobby-bg-glow lobby-bg-glow-2"></div>
        <div class="lobby-bg-lines"></div>
        <div class="lobby-bg-grid"></div>
      </div>

      <div class="lobby-shell">
        <!-- 顶部 QQ 飞车风格竞速导航栏 -->
        <header class="lobby-topbar">
          <div class="lobby-top-left">
            <button id="backToModeBtn" class="lobby-back-btn hidden" title="返回大厅">
              <span class="lobby-back-arrow">←</span>
              <span>返回</span>
            </button>
            <div class="lobby-brand">
              <span class="lobby-brand-tag">F1 3D</span>
              <div class="lobby-brand-text">
                <strong>SPEED GP</strong>
                <small>2026 极速锦标赛</small>
              </div>
            </div>
          </div>

          <div class="lobby-steps" id="lobbySteps">
            <span class="lobby-step active" data-step="mode"><i>01</i> 竞速大厅</span>
            <span class="lobby-step-sep">▸</span>
            <span class="lobby-step" data-step="car"><i>02</i> 赛车车库</span>
            <span class="lobby-step-sep">▸</span>
            <span class="lobby-step" data-step="online"><i>03</i> 联机大厅</span>
          </div>

          <div class="lobby-top-right">
            <button id="autopilotOpenBtn" class="lobby-pill-btn autopilot-open" title="配置或开启自动驾驶算法">
              🤖 自动驾驶：关闭
            </button>
            <span class="lobby-device-pill">${mobile ? "📱 手游触控" : "⌨️ 键鼠竞速"}</span>
          </div>
        </header>

        <!-- 副标题条 -->
        <div class="lobby-subbar">
          <h2 class="lobby-title" id="startTitle">选择玩法模式</h2>
          <p class="lobby-desc" id="startDesc">单人计时刷圈，还是与全场 AI 车手同场竞速？</p>
        </div>

        <!-- 视图 1：主大厅（左侧炫光主视觉 + 右侧 QQ 飞车斜切霓虹模式入口） -->
        <section id="modeCards" class="lobby-stage lobby-mode-layout">
          <div class="lobby-hero">
            <div class="lobby-hero-rings" aria-hidden="true">
              <span class="ring r1"></span>
              <span class="ring r2"></span>
              <span class="ring r3"></span>
            </div>
            <div class="lobby-hero-badge">SEASON 2026 · 拟真物理 & 3D 赛道</div>
            <h1 class="lobby-hero-heading">
              <span>全速进弯</span>
              <em>BREAK THE LIMIT</em>
            </h1>
            <p class="lobby-hero-copy">
              真实胎滑侧偏角、循迹刹车锁胎留痕、F1 方程式与 3000Ps 超跑同场对决。
            </p>

            <div class="lobby-hero-track" id="lobbyTrackBanner">
              <span class="lht-flag" id="lobbyTrackFlag">🇨🇳</span>
              <div class="lht-info">
                <small>当前默认赛道 · CURRENT CIRCUIT</small>
                <b id="lobbyTrackName">上海国际赛车场</b>
              </div>
              <span class="lht-meta" id="lobbyTrackMeta">5.45 km · 16 弯</span>
            </div>

            <div class="lobby-hero-stats">
              <div class="lhs-item"><b>8</b><span>顶级赛车</span></div>
              <div class="lhs-item"><b>7</b><span>世界赛道</span></div>
              <div class="lhs-item"><b>60+</b><span>FPS 3D</span></div>
            </div>
          </div>

          <div class="lobby-mode-stack">
            <div class="lobby-mode-card mode-card mode-primary" data-mode="vs" role="button" tabindex="0">
              <div class="lmc-sheen"></div>
              <div class="lmc-top">
                <span class="lmc-badge hot">HOT · 8 车同场</span>
                <span class="lmc-num">01</span>
              </div>
              <div class="lmc-body">
                <div class="lmc-icon">🏁</div>
                <div class="lmc-text">
                  <div class="lmc-title">竞速大奖赛</div>
                  <div class="lmc-en">GRAND PRIX · 和 AI 比</div>
                  <p class="lmc-desc">同场缠斗、发车弹射、抢占弯心，与全场 AI 车手争夺冠军领奖台。</p>
                </div>
              </div>
              <div class="lmc-foot">
                <span class="lmc-tag">多人车流 · 实时计时塔</span>
                <span class="lmc-go">开始排位 ▸</span>
              </div>
            </div>

            <div class="lobby-mode-row">
              <div class="lobby-mode-card mode-card mode-cyan" data-mode="solo" role="button" tabindex="0">
                <div class="lmc-sheen"></div>
                <div class="lmc-top">
                  <span class="lmc-badge cyan">自由练车</span>
                  <span class="lmc-num">02</span>
                </div>
                <div class="lmc-body">
                  <div class="lmc-icon">⏱</div>
                  <div class="lmc-text">
                    <div class="lmc-title">单人计时赛</div>
                    <div class="lmc-en">TIME ATTACK</div>
                    <p class="lmc-desc">无车流干扰，专心打磨刹车点与最快单圈。</p>
                  </div>
                </div>
                <div class="lmc-foot">
                  <span class="lmc-go">刷圈挑战 ▸</span>
                </div>
              </div>

              <div class="lobby-mode-card mode-card mode-gold" data-mode="online" role="button" tabindex="0">
                <div class="lmc-sheen"></div>
                <div class="lmc-top">
                  <span class="lmc-badge gold">联机 PK</span>
                  <span class="lmc-num">03</span>
                </div>
                <div class="lmc-body">
                  <div class="lmc-icon">🌐</div>
                  <div class="lmc-text">
                    <div class="lmc-title">在线联机对战</div>
                    <div class="lmc-en">ONLINE ARENA</div>
                    <p class="lmc-desc">冲击全服赛道榜，创建房间与好友同车公平竞速。</p>
                  </div>
                </div>
                <div class="lmc-foot">
                  <span class="lmc-go">进入大厅 ▸</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- 视图 2：赛车车库（左侧主展示台 + 右侧车库卡片网格） -->
        <section id="carSelectWrap" class="lobby-stage lobby-garage-layout hidden">
          <div class="garage-showcase" id="garageShowcase"></div>
          <div class="garage-roster-col">
            <div class="garage-roster-head">
              <span>GARAGE · 车库列表</span>
              <small id="carGridHint">点选预览参数 · 再次点击或点下方按钮出战</small>
            </div>
            <div id="carCardsGrid" class="garage-grid"></div>
          </div>
        </section>

        <!-- 视图 3：在线对战容器（保持原有 ID 以 100% 兼容 net/onlineUI.js） -->
        <section id="onlineWrap" class="lobby-stage lobby-online-stage hidden">
          <div id="onlineAddrStep">
            <p class="track-modal-desc">输入服务器地址连接（服务端位于 server/ 目录，npm start 启动）</p>
            <div class="online-addr-row">
              <input id="nicknameInput" type="text" maxlength="12" placeholder="你的昵称（留空自动生成）" title="昵称将显示在房间与排行榜中">
              <input id="serverAddrInput" type="text" spellcheck="false" placeholder="ws://localhost:8080">
              <button id="serverConnectBtn" class="results-btn primary online-btn">连接服务器</button>
            </div>
            <div id="onlineStatus" class="online-status"></div>
          </div>
          <div id="onlineLobby" class="hidden">
            <div class="online-lobby-head">
              <span id="onlineConnInfo" class="online-conn-info"></span>
              <span class="online-lobby-actions">
                <button id="onlinePracticeBtn" class="results-btn primary online-btn" title="先进入练习房，选好赛道、圈数与赛车再开始">⏱ 单人在线练习</button>
                <button id="onlineDisconnectBtn" class="vt-mini">断开</button>
              </span>
            </div>
            <div class="online-tabs">
              <button class="online-tab active" data-tab="rooms">房间 <small>ROOMS</small></button>
              <button class="online-tab" data-tab="boards">排行榜 <small>LEADERBOARD</small></button>
            </div>
            <div id="lobbyBody"></div>
          </div>
          <div id="onlineRoom" class="hidden"></div>
          <div id="onlinePracticeRoom" class="hidden"></div>
        </section>

        <!-- 底部操控提示与版权栏 -->
        <footer class="lobby-footer start-footer" aria-hidden="true">
          <div class="lobby-footer-keys">${ctrlHint}</div>
          <div class="lobby-footer-meta">
            <span class="start-footer-brand">F1 3D SPEED GP · 2026</span>
          </div>
        </footer>
      </div>
    `;
  }

  _bindEvents() {
    this.root.addEventListener("click", (e) => {
      // 1. 模式卡片
      const modeCard = e.target.closest(".mode-card");
      if (modeCard) {
        this.cb.onSelectMode?.(modeCard.getAttribute("data-mode"));
        return;
      }

      // 2. 车库主确认按钮（出战）
      const launchBtn = e.target.closest("#garageLaunchBtn");
      if (launchBtn && this.selectedCarId) {
        this.cb.onSelectCar?.(this.selectedCarId);
        return;
      }

      // 3. 车库赛车卡片：首次点击选中并展示详情；再次点击已选中卡片直接出战
      const carCard = e.target.closest(".car-card");
      if (carCard) {
        const id = carCard.getAttribute("data-car-id");
        if (id === this.selectedCarId) {
          this.cb.onSelectCar?.(id);
        } else {
          this.selectPreviewCar(id);
        }
      }
    });

    this.root.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const card = e.target.closest(".mode-card, .car-card");
      if (!card) return;
      e.preventDefault();
      if (card.classList.contains("mode-card")) {
        this.cb.onSelectMode?.(card.getAttribute("data-mode"));
      } else {
        const id = card.getAttribute("data-car-id");
        if (id === this.selectedCarId) this.cb.onSelectCar?.(id);
        else this.selectPreviewCar(id);
      }
    });

    this.root.querySelector("#backToModeBtn")?.addEventListener("click", () => {
      this.cb.onBack?.(this.step);
    });
  }

  syncTrackBanner() {
    const tr = currentTrack;
    if (!tr) return;
    const flagEl = this.root.querySelector("#lobbyTrackFlag");
    const nameEl = this.root.querySelector("#lobbyTrackName");
    const metaEl = this.root.querySelector("#lobbyTrackMeta");
    if (flagEl) flagEl.textContent = tr.flag || "🏁";
    if (nameEl) nameEl.textContent = tr.name || "上海国际赛车场";
    if (metaEl) {
      const lenStr = tr.lengthKm ? `${tr.lengthKm} km` : "";
      const turnsStr = tr.turns ? `${tr.turns} 弯` : "";
      metaEl.textContent = [lenStr, turnsStr].filter(Boolean).join(" · ") || "GRAND PRIX";
    }
  }

  _setHeader(title, desc, showBack, backTitle) {
    const t = this.root.querySelector("#startTitle");
    const d = this.root.querySelector("#startDesc");
    const b = this.root.querySelector("#backToModeBtn");
    if (t) t.textContent = title;
    if (d) d.textContent = desc;
    if (b) {
      b.classList.toggle("hidden", !showBack);
      if (backTitle) b.title = backTitle;
    }
  }

  _setStage(which) {
    this.step = which;
    this.root.querySelector("#modeCards")?.classList.toggle("hidden", which !== "mode");
    this.root.querySelector("#carSelectWrap")?.classList.toggle("hidden", which !== "car");
    this.root.querySelector("#onlineWrap")?.classList.toggle("hidden", which !== "online");
    this.root.querySelector(".start-footer")?.classList.toggle("hidden", which === "online");

    this.root.querySelectorAll("#lobbySteps .lobby-step").forEach(el => {
      el.classList.toggle("active", el.getAttribute("data-step") === which);
    });
  }

  showModeStep() {
    this.syncTrackBanner();
    this._setStage("mode");
    this._setHeader("竞速大厅 · SELECT MODE", "选择模式开启极速对决，支持 PC 键鼠与手机触控", false);
  }

  showCarStep(m) {
    this.pendingMode = m || "vs";
    this._setStage("car");
    this._setHeader(
      "赛车车库 · GARAGE",
      m === "solo"
        ? "单人计时模式：挑一台战车，独自刷新赛道最快圈速"
        : "竞速大奖赛：选定你的座驾，与全场 AI 车手同场角逐冠军",
      true,
      "返回竞速大厅"
    );
    this.renderCarCards();
  }

  showOnlineStep() {
    this._setStage("online");
    this._setHeader(
      "在线联机大厅 · ONLINE ARENA",
      "连接服务器查看全服赛道榜，或创建房间与好友同场 PK",
      true,
      "退出在线大厅并返回主菜单"
    );
  }

  open() {
    this.syncTrackBanner();
    this.root?.classList.add("open");
  }

  close() {
    this.root?.classList.remove("open");
  }

  selectPreviewCar(carId) {
    const cfg = AI_CONFIGS.find(c => c.id === carId) || AI_CONFIGS[0];
    if (!cfg) return;
    this.selectedCarId = cfg.id;
    this.root.querySelectorAll("#carCardsGrid .car-card").forEach(el => {
      el.classList.toggle("selected", el.getAttribute("data-car-id") === cfg.id);
    });
    this._renderShowcase(cfg);
  }

  _renderShowcase(cfg) {
    const box = this.root.querySelector("#garageShowcase");
    if (!box || !cfg) return;
    const m = getCarMeta(cfg);
    box.style.setProperty("--team-color", cfg.color);
    box.innerHTML = `
      <div class="gs-aura"></div>
      <div class="gs-main-split">
        <div class="gs-info-col">
          <div class="gs-top">
            <span class="gs-grade">${m.grade}</span>
            <span class="gs-cat">${m.category}</span>
            <span class="gs-num">#${cfg.number}</span>
          </div>
          <div class="gs-title-block">
            <div class="gs-team">${cfg.team}</div>
            <h3 class="gs-model">${cfg.model}</h3>
            <div class="gs-driver">${cfg.driverShort || cfg.driverName} · <span>${cfg.driverCode || ""}</span></div>
          </div>
        </div>

        <div class="gs-stat-col">
          <div class="gs-bars">
            <div class="gs-bar">
              <div class="gs-bar-head"><span>极速 TOP SPEED</span><b>${m.vmax} km/h</b></div>
              <div class="gs-track"><i style="width:${m.speedPct}%"></i></div>
            </div>
            <div class="gs-bar">
              <div class="gs-bar-head"><span>加速 ACCEL</span><b>${m.accelScore}</b></div>
              <div class="gs-track"><i style="width:${m.accelScore}%"></i></div>
            </div>
            <div class="gs-bar">
              <div class="gs-bar-head"><span>过弯抓地 GRIP</span><b>${m.grip} g</b></div>
              <div class="gs-track"><i style="width:${m.gripPct}%"></i></div>
            </div>
            <div class="gs-bar">
              <div class="gs-bar-head"><span>制动 BRAKE</span><b>${m.brake}%</b></div>
              <div class="gs-track"><i style="width:${m.brakePct}%"></i></div>
            </div>
          </div>

          <button id="garageLaunchBtn" class="gs-launch-btn">
            <span>选定出战 · 选择赛道与圈数</span>
            <em>▸</em>
          </button>
        </div>
      </div>
    `;
  }

  renderCarCards() {
    const grid = this.root.querySelector("#carCardsGrid");
    if (!grid) return;
    if (!AI_CONFIGS.some(c => c.id === this.selectedCarId)) {
      this.selectedCarId = AI_CONFIGS[0]?.id || null;
    }
    grid.innerHTML = AI_CONFIGS.map((cfg) => {
      const m = getCarMeta(cfg);
      const sel = cfg.id === this.selectedCarId ? " selected" : "";
      return `
        <div class="garage-card car-card${sel}" data-car-id="${cfg.id}" role="button" tabindex="0"
             style="--team-color:${cfg.color}"
             aria-label="选择 ${cfg.team} ${cfg.model}">
          <div class="gc-stripe"></div>
          <div class="gc-top">
            <span class="gc-grade">${m.grade}</span>
            <span class="gc-team">${cfg.team}</span>
            <span class="gc-num">#${cfg.number}</span>
          </div>
          <div class="gc-model">${cfg.model}</div>
          <div class="gc-foot">
            <span class="gc-driver">${cfg.driverShort || cfg.driverName}</span>
            <span class="gc-stat">${m.vmax}km/h · ${m.grip}g</span>
          </div>
        </div>
      `;
    }).join("");

    const active = AI_CONFIGS.find(c => c.id === this.selectedCarId) || AI_CONFIGS[0];
    if (active) this._renderShowcase(active);
  }
}
