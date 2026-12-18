// 手机端比赛内「切换镜头视角」与「观赛模式切换赛车视角」专属 HUD 组件（QQ 飞车手游白青通透玻璃风格）
// 职责：
//   1. 右上工具条 (#mRaceToolbar)：
//      · [📷 视角]：循环切换 3D 镜头，观赛时可选择场边固定机位（替代电脑端 V 键）
//      · [⏩ 1×/2×/4×/8×]：本地 AI 观战模式专属倍速按钮（替代电脑端 +/- 与 VIEW 面板）
//      · [🏁 排位]：多车模式一键展开/收起轻量实时排位抽屉，点选任意车手直切视角
//   2. 底部观赛切车舱 (#mSpectateDock)：
//      · 观赛模式（全 AI 观战 / 联机观赛）及多车自动驾驶/看他人视角时自动浮现（此时无方向盘与踏板遮挡）
//      · 左右大号白透明玻璃 [‹] [›] 键按实时名次（P1 ↔ P2 ↔ P3…）顺滑切换跟随赛车
//      · 顶部车手名牌实时展示当前跟随赛车的队色、名次、车手与车型；看他人视角时附带一键 [↩ 回自车]
import { detectMobileUI } from "./menu/menuData.js";
import { driverLabel, carModelLabel } from "./labels.js";

const SVG_CAM = `<svg viewBox="0 0 24 24" class="mrc-ico" aria-hidden="true">
  <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5h2l1.3-1.6A1.5 1.5 0 0 1 11 2.8h2a1.5 1.5 0 0 1 1.2.6L15.5 5h2A2.5 2.5 0 0 1 20 7.5v9A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5v-9Z" fill="none" stroke="currentColor" stroke-width="2"/>
  <circle cx="12" cy="12" r="3.6" fill="none" stroke="currentColor" stroke-width="2"/>
</svg>`;

const SVG_RANK = `<svg viewBox="0 0 24 24" class="mrc-ico" aria-hidden="true">
  <rect x="3" y="11" width="5" height="9" rx="1.2" fill="currentColor" opacity="0.72"/>
  <rect x="9.5" y="4" width="5" height="16" rx="1.2" fill="currentColor"/>
  <rect x="16" y="8" width="5" height="12" rx="1.2" fill="currentColor" opacity="0.85"/>
</svg>`;

const SVG_SPEED = `<svg viewBox="0 0 24 24" class="mrc-ico" aria-hidden="true">
  <path d="M4 6.5 12.5 12 4 17.5V6.5Zm9 0L21.5 12 13 17.5V6.5Z" fill="currentColor"/>
</svg>`;

const SVG_QUALITY = `<svg viewBox="0 0 24 24" class="mrc-ico" aria-hidden="true">
  <path d="M4 6h6M14 6h6M4 12h10M18 12h2M4 18h3M11 18h9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
  <circle cx="12" cy="6" r="2.1" fill="currentColor"/>
  <circle cx="16" cy="12" r="2.1" fill="currentColor"/>
  <circle cx="9" cy="18" r="2.1" fill="currentColor"/>
</svg>`;

const QUALITY_LABELS = { auto: "自动", high: "高", medium: "中", low: "低" };
const QUALITY_HINTS = {
  auto: "按帧率动态调整分辨率",
  high: "满分辨率 + 完整特效",
  medium: "均衡分辨率与性能",
  low: "关闭阴影与模糊特效",
};

const SVG_PREV = `<svg viewBox="0 0 32 32" class="mrc-arrow-svg" aria-hidden="true">
  <path d="M20.5 6.5 10.5 16l10 9.5" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

const SVG_NEXT = `<svg viewBox="0 0 32 32" class="mrc-arrow-svg" aria-hidden="true">
  <path d="M11.5 6.5 21.5 16l-10 9.5" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

function shortCamLabel(fullLabel = "") {
  if (fullLabel.includes("固定机位")) return "固定";
  if (fullLabel.includes("低机位")) return "近景";
  if (fullLabel.includes("第一人称")) return "车手";
  if (fullLabel.includes("远景")) return "远景";
  if (fullLabel.includes("俯瞰")) return "俯瞰";
  return "追尾";
}

export function isMobileRaceUI() {
  if (typeof window === "undefined") return false;
  if (document.body.classList.contains("is-mobile")) return true;
  if (detectMobileUI()) return true;
  return window.innerWidth <= 960;
}

// 统一防误触轻触绑定：原生 touchend 优先（阻止长按选中文字与 300ms 延迟），桌面回退 click
function bindTap(el, handler) {
  if (!el) return;
  let touchHandled = false;
  el.addEventListener("touchstart", (e) => {
    e.stopPropagation();
  }, { passive: true });
  el.addEventListener("touchend", (e) => {
    e.preventDefault();
    e.stopPropagation();
    touchHandled = true;
    handler(e);
    setTimeout(() => { touchHandled = false; }, 320);
  }, { passive: false });
  el.addEventListener("click", (e) => {
    e.stopPropagation();
    if (touchHandled) return;
    handler(e);
  });
}

// 按实时比赛名次排序（与 hud.js 计时塔排序完全一致），确保点 ‹ / › 按 P1 → P2 → P3 直观切车
function getSortedCarIndices(cars) {
  const getScore = (c) => {
    if (c.finished) return 10000000 - (c.total || 0);
    return c.raceDist != null ? c.raceDist : -9999;
  };
  return cars
    .map((car, idx) => ({ car, idx }))
    .sort((a, b) => {
      const diff = getScore(b.car) - getScore(a.car);
      if (Math.abs(diff) > 0.001) return diff;
      return a.idx - b.idx;
    });
}

export class MobileRaceControls {
  constructor(callbacks = {}) {
    this.cb = callbacks;
    this.toolbar = null;
    this.dock = null;
    this.qualityPop = null;
    this.standingsOpen = false;
    this.qualityOpen = false;
    this._lastSig = "";
    this._lastCamText = "";
    this._lastSpeedText = "";
    this._qualityMode = "";
  }

  mount(hudRoot = document.getElementById("hud")) {
    if (!hudRoot || this.toolbar) return;

    // 1. 右上角视角 / 倍速 / 排位工具条
    const bar = document.createElement("div");
    bar.id = "mRaceToolbar";
    bar.className = "mrc-toolbar hidden";
    bar.innerHTML = `
      <button id="mCamViewBtn" class="mrc-pill" type="button" aria-label="切换镜头视角">
        ${SVG_CAM}<span id="mCamViewText">追尾</span>
      </button>
      <button id="mQualityBtn" class="mrc-pill" type="button" aria-label="调节画质" aria-expanded="false">
        ${SVG_QUALITY}<span id="mQualityText">自动</span>
      </button>
      <button id="mSpeedBtn" class="mrc-pill hidden" type="button" aria-label="切换观战倍速">
        ${SVG_SPEED}<span id="mSpeedText">1×</span>
      </button>
      <button id="mStandingsBtn" class="mrc-pill hidden" type="button" aria-label="展开或收起实时排位切车榜">
        ${SVG_RANK}<span>排位</span>
      </button>
    `;
    hudRoot.appendChild(bar);
    this.toolbar = bar;

    // 1.5 手机端画质手动调节浮层（替代电脑端 VIEW 面板的画质下拉，随时可调）
    const qPop = document.createElement("div");
    qPop.id = "mQualityPop";
    qPop.className = "mq-pop hidden";
    qPop.setAttribute("role", "menu");
    qPop.innerHTML = `
      <div class="mq-head">
        <span>画面画质</span>
        <small id="mQualityHint">按帧率动态调整分辨率</small>
      </div>
      <div class="mq-chips" id="mQualityChips">
        <button class="mq-chip" type="button" data-q="auto">自动</button>
        <button class="mq-chip" type="button" data-q="high">高</button>
        <button class="mq-chip" type="button" data-q="medium">中</button>
        <button class="mq-chip" type="button" data-q="low">低</button>
      </div>
      <p class="mq-desc">自动：按帧率动态调节分辨率 · 高 / 中 / 低：固定画质档位</p>
    `;
    hudRoot.appendChild(qPop);
    this.qualityPop = qPop;

    // 2. 底部居中观赛切车舱（左右 ‹ › 切车键 + 上方车手名牌 + 回自车按钮）
    const dock = document.createElement("div");
    dock.id = "mSpectateDock";
    dock.className = "mrc-spectate-dock hidden";
    dock.innerHTML = `
      <div class="mrc-spec-top">
        <button id="mSpecDriverPill" class="mrc-driver-pill" type="button" aria-label="当前观看赛车，点击展开排位列表">
          <i id="mSpecColorDot" class="mrc-driver-dot"></i>
          <em id="mSpecRankTag" class="mrc-driver-rank">P1</em>
          <b id="mSpecDriverName" class="mrc-driver-name">车手</b>
          <small id="mSpecCarModel" class="mrc-driver-model">车型</small>
          <span class="mrc-driver-caret">▾</span>
        </button>
        <button id="mReturnMyCarBtn" class="mrc-return-btn hidden" type="button" aria-label="切回自己的赛车">
          <span>↩ 回自车</span>
        </button>
      </div>
      <div class="mrc-spec-arrows">
        <button id="mPrevCarBtn" class="mrc-car-arrow mrc-car-prev" type="button" aria-label="切换到前一名赛车">
          ${SVG_PREV}
        </button>
        <div class="mrc-spec-spacer" aria-hidden="true"></div>
        <button id="mNextCarBtn" class="mrc-car-arrow mrc-car-next" type="button" aria-label="切换到后一名赛车">
          ${SVG_NEXT}
        </button>
      </div>
    `;
    hudRoot.appendChild(dock);
    this.dock = dock;

    this._bindEvents();
  }

  _bindEvents() {
    const camBtn = this.toolbar.querySelector("#mCamViewBtn");
    const qualityBtn = this.toolbar.querySelector("#mQualityBtn");
    const speedBtn = this.toolbar.querySelector("#mSpeedBtn");
    const rankBtn = this.toolbar.querySelector("#mStandingsBtn");
    const prevBtn = this.dock.querySelector("#mPrevCarBtn");
    const nextBtn = this.dock.querySelector("#mNextCarBtn");
    const driverPill = this.dock.querySelector("#mSpecDriverPill");
    const returnBtn = this.dock.querySelector("#mReturnMyCarBtn");

    bindTap(camBtn, () => {
      const label = this.cb.onCycleCamera?.();
      if (label) this.setCameraLabel(label);
    });

    bindTap(qualityBtn, () => {
      this.setQualityOpen(!this.qualityOpen);
    });

    this.qualityPop.querySelectorAll(".mq-chip").forEach(chip => {
      bindTap(chip, () => {
        const q = chip.getAttribute("data-q");
        if (!q) return;
        this.cb.onQualitySelect?.(q);
        this.setQualityMode(q);
        this.setQualityOpen(false);
      });
    });

    bindTap(speedBtn, () => {
      this.cb.onCycleSpeed?.();
    });

    bindTap(rankBtn, () => {
      this.setStandingsOpen(!this.standingsOpen);
    });

    bindTap(driverPill, () => {
      this.setStandingsOpen(!this.standingsOpen);
    });

    bindTap(prevBtn, () => {
      this.cb.onStepCar?.(-1);
    });

    bindTap(nextBtn, () => {
      this.cb.onStepCar?.(1);
    });

    bindTap(returnBtn, () => {
      this.setStandingsOpen(false);
      this.cb.onReturnMyCar?.();
    });

    // 在手机端点击画布空白处时自动收起浮动的排位/画质抽屉，不挡驾驶视野
    document.getElementById("cv")?.addEventListener("pointerdown", () => {
      if (this.standingsOpen) this.setStandingsOpen(false);
      if (this.qualityOpen) this.setQualityOpen(false);
    }, { passive: true });

    // 点击排位行切车后：若切回玩家自车且处于手驾状态，自动收起抽屉避免挡住右侧踏板
    window.addEventListener("standingsrowselect", () => {
      if (this.standingsOpen && this.cb.shouldAutoCloseStandings?.()) {
        this.setStandingsOpen(false);
      }
    });
  }

  setStandingsOpen(open) {
    const next = Boolean(open);
    if (next === this.standingsOpen) return;
    this.standingsOpen = next;
    if (next && this.qualityOpen) this.setQualityOpen(false);
    document.body.classList.toggle("mobile-standings-open", next);
    this.toolbar?.querySelector("#mStandingsBtn")?.classList.toggle("active", next);
  }

  setQualityOpen(open) {
    const next = Boolean(open);
    if (next === this.qualityOpen) return;
    this.qualityOpen = next;
    if (next && this.standingsOpen) this.setStandingsOpen(false);
    this.qualityPop?.classList.toggle("hidden", !next);
    const btn = this.toolbar?.querySelector("#mQualityBtn");
    btn?.classList.toggle("active", next);
    btn?.setAttribute("aria-expanded", String(next));
  }

  setQualityMode(mode) {
    const key = QUALITY_LABELS[mode] ? mode : "auto";
    if (key === this._qualityMode) return;
    this._qualityMode = key;
    const text = this.toolbar?.querySelector("#mQualityText");
    if (text) text.textContent = QUALITY_LABELS[key];
    const hint = this.qualityPop?.querySelector("#mQualityHint");
    if (hint) hint.textContent = QUALITY_HINTS[key];
    this.qualityPop?.querySelectorAll(".mq-chip").forEach(chip => {
      chip.classList.toggle("active", chip.getAttribute("data-q") === key);
    });
  }

  setCameraLabel(fullLabel) {
    const short = shortCamLabel(fullLabel);
    if (short === this._lastCamText) return;
    this._lastCamText = short;
    const node = this.toolbar?.querySelector("#mCamViewText");
    if (node) node.textContent = short;
  }

  // 每帧轻量脏检查同步（无变化时 0 DOM 写入，不占帧预算）
  sync({
    started,
    anyModalOpen,
    resultsShown,
    mode,
    isSpectating,
    isAutopilotOn,
    cars,
    focusIndex,
    camLabel,
    fixed,
    speedMult,
    qualityMode,
  }) {
    if (!this.toolbar || !this.dock) return;

    const mobileUI = isMobileRaceUI();
    const inRace = Boolean(mobileUI && started && !anyModalOpen && !resultsShown && cars && cars.length > 0);
    if (!inRace) {
      this.toolbar.classList.add("hidden");
      this.dock.classList.add("hidden");
      if (this.standingsOpen) this.setStandingsOpen(false);
      if (this.qualityOpen) this.setQualityOpen(false);
      this._lastSig = "hidden";
      return;
    }

    this.toolbar.classList.remove("hidden");
    this.setCameraLabel(camLabel || "");
    this.setQualityMode(qualityMode || "auto");

    const multiCar = mode !== "solo" && cars.length > 1;
    const showSpeed = mode === "spectate";
    const activeCar = cars[focusIndex] || cars[0];
    const hasOwnCar = (mode === "vs" || (mode === "onlinerace" && !isSpectating)) && cars.some(c => c.isPlayer);
    const watchingOther = hasOwnCar && !activeCar?.isPlayer;
    // 观赛切车舱显示条件：多车比赛 且 当前非手动触屏驾驶（AI 观战 / 联机观赛 / 开启智驾 / 正在看他人视角）
    const showSpectateDock = fixed || (multiCar && (mode === "spectate" || isSpectating || isAutopilotOn || watchingOther));

    const speedText = `${speedMult || 1}×`;
    if (speedText !== this._lastSpeedText) {
      this._lastSpeedText = speedText;
      const sNode = this.toolbar.querySelector("#mSpeedText");
      if (sNode) sNode.textContent = speedText;
    }

    const sig = `${multiCar ? 1 : 0}|${showSpeed ? 1 : 0}|${showSpectateDock ? 1 : 0}|${watchingOther ? 1 : 0}|${fixed ? 1 : 0}`;
    if (sig !== this._lastSig) {
      this._lastSig = sig;
      this.toolbar.querySelector("#mSpeedBtn")?.classList.toggle("hidden", !showSpeed);
      this.toolbar.querySelector("#mStandingsBtn")?.classList.toggle("hidden", !multiCar);
      this.dock.classList.toggle("hidden", !showSpectateDock);
      this.dock.querySelector("#mReturnMyCarBtn")?.classList.toggle("hidden", !watchingOther);
      this.dock.querySelector("#mPrevCarBtn").setAttribute("aria-label", fixed ? "上一台摄像机" : "切换到前一名赛车");
      this.dock.querySelector("#mNextCarBtn").setAttribute("aria-label", fixed ? "下一台摄像机" : "切换到后一名赛车");
      this.dock.querySelector("#mSpecDriverPill").setAttribute("aria-label", fixed ? "选择车手查看数据" : "当前观看赛车，点击展开排位列表");
      document.body.classList.toggle("mobile-spectate-dock", showSpectateDock);
      if (!multiCar && this.standingsOpen) this.setStandingsOpen(false);
    }

    if (showSpectateDock && activeCar) {
      const sorted = getSortedCarIndices(cars);
      const rankIdx = sorted.findIndex(x => x.idx === focusIndex);
      const rankLabel = rankIdx >= 0 ? `P${rankIdx + 1}/${cars.length}` : `P—`;
      const dName = driverLabel(activeCar) + (activeCar.isPlayer ? " (你)" : "");
      const cModel = carModelLabel(activeCar);
      const color = activeCar.color || "#38bdf8";

      const dotEl = this.dock.querySelector("#mSpecColorDot");
      const rankEl = this.dock.querySelector("#mSpecRankTag");
      const nameEl = this.dock.querySelector("#mSpecDriverName");
      const modelEl = this.dock.querySelector("#mSpecCarModel");

      if (dotEl && dotEl._c !== color) { dotEl._c = color; dotEl.style.backgroundColor = color; }
      if (rankEl && rankEl._t !== rankLabel) { rankEl._t = rankLabel; rankEl.textContent = rankLabel; }
      if (nameEl && nameEl._t !== dName) { nameEl._t = dName; nameEl.textContent = dName; }
      if (modelEl && modelEl._t !== cModel) { modelEl._t = cModel; modelEl.textContent = cModel; }
    }
  }
}

// 供外部按实时名次步进切换跟随赛车（dir = -1 前一名, +1 后一名）
export function stepCarByRank(cars, focusIndex, dir) {
  if (!cars || cars.length <= 1) return focusIndex;
  const sorted = getSortedCarIndices(cars);
  const curRank = sorted.findIndex(x => x.idx === focusIndex);
  const base = curRank >= 0 ? curRank : 0;
  const nextRank = (base + dir + sorted.length) % sorted.length;
  return sorted[nextRank].idx;
}
