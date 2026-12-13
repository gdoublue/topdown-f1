// 手机端触屏操控组件（参考 QQ 飞车手游布局：左下双方向键，右下油门 + 刹车）
// 关键防误触设计：
//   1. 所有驾驶按钮/踏板内部 100% 使用纯矢量 SVG 图形（DOM 零文字节点），从根源上杜绝手机浏览器长按选中文字导致按键失灵！
//   2. 触摸设备直接走原生 Touch Events（touchstart/touchmove/touchend/touchcancel + { passive: false } + preventDefault），
//      按 Touch.identifier 独立追踪多指，左右手互不干扰；桌面端 (?touch=1) 自动回退 Pointer Events 方便调试。
import { setTouchInput, resetTouchInput } from "../game/input.js";

const STORAGE_KEY = "f1gp_touch_mode_v1";

function detectMobileTouch() {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  if (params.get("touch") === "1") return true;
  if (params.get("touch") === "0") return false;
  return (
    window.matchMedia?.("(pointer: coarse)").matches ||
    (navigator.maxTouchPoints > 0 && window.innerWidth <= 1024)
  );
}

// 纯矢量 SVG 图标（不含任何可选中的 DOM 文本节点）
const SVG_LEFT = `<svg viewBox="0 0 48 48" class="tc-svg tc-svg-arrow" aria-hidden="true">
  <path d="M31 9 L14 24 L31 39 L31 29 L38 29 L38 19 L31 19 Z" fill="currentColor"/>
</svg>`;

const SVG_RIGHT = `<svg viewBox="0 0 48 48" class="tc-svg tc-svg-arrow" aria-hidden="true">
  <path d="M17 9 L34 24 L17 39 L17 29 L10 29 L10 19 L17 19 Z" fill="currentColor"/>
</svg>`;

// 油门踏板图标：双向上加速箭簇 + 踏板防滑纹
const SVG_GAS = `<svg viewBox="0 0 48 64" class="tc-svg tc-svg-pedal" aria-hidden="true">
  <path d="M24 6 L38 20 L31 20 L24 13 L17 20 L10 20 Z" fill="currentColor"/>
  <path d="M24 18 L38 32 L31 32 L24 25 L17 32 L10 32 Z" fill="currentColor" opacity="0.78"/>
  <rect x="13" y="40" width="22" height="4" rx="2" fill="currentColor" opacity="0.65"/>
  <rect x="13" y="48" width="22" height="4" rx="2" fill="currentColor" opacity="0.5"/>
  <rect x="13" y="56" width="22" height="4" rx="2" fill="currentColor" opacity="0.35"/>
</svg>`;

// 刹车踏板图标：刹车盘卡钳轮廓 + 双段刻度线
const SVG_BRAKE = `<svg viewBox="0 0 48 56" class="tc-svg tc-svg-pedal" aria-hidden="true">
  <circle cx="24" cy="24" r="14" fill="none" stroke="currentColor" stroke-width="4"/>
  <circle cx="24" cy="24" r="5" fill="currentColor"/>
  <path d="M34 12 A17 17 0 0 1 39 28" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"/>
  <rect x="12" y="44" width="24" height="4" rx="2" fill="currentColor" opacity="0.7"/>
</svg>`;

// 经典按键模式：轻刹（单弧） / 重刹（双弧+感叹块）
const SVG_BRAKE_LIGHT = `<svg viewBox="0 0 48 36" class="tc-svg tc-svg-sm" aria-hidden="true">
  <circle cx="24" cy="18" r="10" fill="none" stroke="currentColor" stroke-width="3.5"/>
  <circle cx="24" cy="18" r="3.5" fill="currentColor"/>
  <path d="M33 10 A13 13 0 0 1 33 26" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>
</svg>`;

const SVG_BRAKE_HEAVY = `<svg viewBox="0 0 48 36" class="tc-svg tc-svg-sm" aria-hidden="true">
  <circle cx="24" cy="18" r="10" fill="none" stroke="currentColor" stroke-width="3.5"/>
  <rect x="22" y="12" width="4" height="8" rx="1.5" fill="currentColor"/>
  <circle cx="24" cy="23" r="2" fill="currentColor"/>
  <path d="M33 9 A14 14 0 0 1 33 27" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>
  <path d="M15 9 A14 14 0 0 0 15 27" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>
</svg>`;

// 模式切换图标（滑杆 vs 按键）
const SVG_MODE_PEDAL = `<svg viewBox="0 0 24 24" class="tc-svg-ico" aria-hidden="true">
  <rect x="4" y="3" width="6" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="2"/>
  <rect x="4" y="10" width="6" height="11" rx="1.5" fill="currentColor"/>
  <rect x="14" y="3" width="6" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="2"/>
  <rect x="14" y="6" width="6" height="15" rx="1.5" fill="currentColor"/>
</svg>`;

const SVG_MODE_BTN = `<svg viewBox="0 0 24 24" class="tc-svg-ico" aria-hidden="true">
  <rect x="3" y="4" width="8" height="7" rx="2" fill="currentColor"/>
  <rect x="3" y="13" width="8" height="7" rx="2" fill="currentColor" opacity="0.7"/>
  <rect x="13" y="4" width="8" height="16" rx="2" fill="currentColor"/>
</svg>`;

export class TouchControls {
  constructor() {
    this.enabled = detectMobileTouch();
    this.mode = this._loadMode(); // "pedal" | "buttons"
    this.visible = false;
    this._cancelZones = [];
    this.root = null;

    this._btnLightDown = false;
    this._btnHeavyDown = false;
  }

  _loadMode() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === "pedal" || saved === "buttons") return saved;
    } catch (e) {}
    return "pedal";
  }

  _saveMode(m) {
    try { localStorage.setItem(STORAGE_KEY, m); } catch (e) {}
  }

  mount(parent = document.body) {
    if (this.root) return;
    if (this.enabled) {
      document.body.classList.add("is-mobile");
      this._installMobileGuards();
      this._mountRotatePrompt(parent);
    }
    const el = document.createElement("div");
    el.id = "touchControls";
    el.className = "tc-layer hidden";
    el.dataset.mode = this.mode;
    // 注意：所有驾驶触控区内部均无任何文本节点，100% 纯 SVG + CSS，从根源杜绝长按选中失灵
    el.innerHTML = `
      <div class="tc-left">
        <div id="tcSteerZone" class="tc-steer-zone" aria-label="转向控制区">
          <div id="tcSteerLeft" class="tc-steer-btn tc-steer-l">${SVG_LEFT}</div>
          <div class="tc-steer-meter"><i id="tcSteerBar"></i></div>
          <div id="tcSteerRight" class="tc-steer-btn tc-steer-r">${SVG_RIGHT}</div>
        </div>
      </div>

      <div class="tc-right">
        <div id="tcModeToggle" class="tc-mode-toggle" role="button" aria-label="切换线性踏板或经典按键">
          ${this.mode === "pedal" ? SVG_MODE_PEDAL : SVG_MODE_BTN}
        </div>

        <!-- 模式 A：拟真线性踏板（纯图标 + 实时液柱 + 双区刻度线，零文字） -->
        <div class="tc-pedals-wrap" id="tcPedalsWrap">
          <div id="tcBrakePedal" class="tc-pedal tc-pedal-brake" aria-label="线性刹车踏板">
            <div class="tc-pedal-fill" id="tcBrakeFill"></div>
            <div class="tc-pedal-divider" aria-hidden="true"></div>
            <div class="tc-pedal-ico">${SVG_BRAKE}</div>
          </div>

          <div id="tcThrottlePedal" class="tc-pedal tc-pedal-throttle" aria-label="线性油门踏板">
            <div class="tc-pedal-fill" id="tcThrottleFill"></div>
            <div class="tc-pedal-divider" aria-hidden="true"></div>
            <div class="tc-pedal-ico">${SVG_GAS}</div>
          </div>
        </div>

        <!-- 模式 B：经典按键模式（纯图标三键，零文字） -->
        <div class="tc-buttons-wrap" id="tcButtonsWrap">
          <div class="tc-btn-brakes">
            <div id="tcBtnHeavyBrake" class="tc-btn tc-btn-heavy" aria-label="重刹与倒车">${SVG_BRAKE_HEAVY}</div>
            <div id="tcBtnLightBrake" class="tc-btn tc-btn-light" aria-label="轻刹">${SVG_BRAKE_LIGHT}</div>
          </div>
          <div id="tcBtnGas" class="tc-btn tc-btn-gas" aria-label="油门">${SVG_GAS}</div>
        </div>
      </div>
    `;
    parent.appendChild(el);
    this.root = el;
    this._bindEvents();
  }

  setMode(mode) {
    this.mode = mode === "buttons" ? "buttons" : "pedal";
    this._saveMode(this.mode);
    if (this.root) {
      this.root.dataset.mode = this.mode;
      const btn = this.root.querySelector("#tcModeToggle");
      if (btn) btn.innerHTML = this.mode === "pedal" ? SVG_MODE_PEDAL : SVG_MODE_BTN;
    }
    this._releaseAll();
  }

  setVisible(shouldShow) {
    const next = !!(this.enabled && shouldShow);
    if (next === this.visible) return;
    this.visible = next;
    if (this.root) {
      this.root.classList.toggle("hidden", !next);
    }
    document.body.classList.toggle("touch-driving", next);
    if (!next) this._releaseAll();
  }

  _releaseAll() {
    for (const cancel of this._cancelZones) cancel();
    this._btnLightDown = false;
    this._btnHeavyDown = false;
    resetTouchInput();
    this._renderSteer(0, false);
    this._renderPedal("throttle", 0);
    this._renderPedal("brake", 0);
    this.root?.querySelectorAll(".active, .heavy").forEach(n => n.classList.remove("active", "heavy"));
  }

  _renderSteer(val, active) {
    const l = this.root?.querySelector("#tcSteerLeft");
    const r = this.root?.querySelector("#tcSteerRight");
    const bar = this.root?.querySelector("#tcSteerBar");
    if (l) l.classList.toggle("active", active && val < -0.08);
    if (r) r.classList.toggle("active", active && val > 0.08);
    if (bar) {
      const pct = Math.min(50, Math.abs(val) * 50);
      bar.style.width = `${pct}%`;
      bar.style.left = val >= 0 ? "50%" : `${50 - pct}%`;
    }
  }

  _renderPedal(kind, val) {
    const fill = this.root?.querySelector(kind === "throttle" ? "#tcThrottleFill" : "#tcBrakeFill");
    const pad = this.root?.querySelector(kind === "throttle" ? "#tcThrottlePedal" : "#tcBrakePedal");
    const v = Math.max(0, Math.min(1, val || 0));
    if (fill) fill.style.height = `${Math.round(v * 100)}%`;
    if (pad) {
      pad.classList.toggle("active", v > 0.02);
      if (kind === "brake") pad.classList.toggle("heavy", v >= 0.80);
    }
  }

  // 统一的多指触控绑定器：移动端直连原生 Touch Events（彻底阻止长按选中与系统手势），桌面调试走 Pointer Events
  _bindZone(el, { onStart, onMove, onEnd }) {
    if (!el) return;
    let activeTouchId = null;
    let activeMouse = false;
    let finishMouse;
    this._cancelZones.push(() => {
      activeTouchId = null;
      finishMouse?.();
    });

    const findTouch = (list, id) => {
      for (let i = 0; i < list.length; i++) {
        if (list[i].identifier === id) return list[i];
      }
      return null;
    };

    el.addEventListener("touchstart", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!this.visible || activeMouse || activeTouchId !== null) return;
      const t = e.changedTouches[0];
      if (!t) return;
      activeTouchId = t.identifier;
      onStart(t.clientX, t.clientY);
    }, { passive: false });

    el.addEventListener("touchmove", (e) => {
      if (activeTouchId === null) return;
      const t = findTouch(e.changedTouches, activeTouchId) || findTouch(e.touches, activeTouchId);
      if (!t) return;
      e.preventDefault();
      e.stopPropagation();
      onMove(t.clientX, t.clientY);
    }, { passive: false });

    const finishTouch = (e) => {
      if (activeTouchId === null) return;
      const t = findTouch(e.changedTouches, activeTouchId);
      if (!t) return;
      e.preventDefault();
      activeTouchId = null;
      onEnd();
    };
    el.addEventListener("touchend", finishTouch, { passive: false });
    el.addEventListener("touchcancel", finishTouch, { passive: false });

    // 桌面浏览器调试 (?touch=1) 鼠标支持
    el.addEventListener("mousedown", (e) => {
      if (!this.visible || activeMouse || activeTouchId !== null || e.button !== 0) return;
      e.preventDefault();
      activeMouse = true;
      onStart(e.clientX, e.clientY);
      const onWinMove = (ev) => { if (activeMouse) onMove(ev.clientX, ev.clientY); };
      const onWinUp = () => {
        if (!activeMouse) return;
        activeMouse = false;
        finishMouse = null;
        window.removeEventListener("mousemove", onWinMove);
        window.removeEventListener("mouseup", onWinUp);
        onEnd();
      };
      finishMouse = onWinUp;
      window.addEventListener("mousemove", onWinMove);
      window.addEventListener("mouseup", onWinUp);
    });
  }

  _bindEvents() {
    const root = this.root;
    if (!root) return;

    window.addEventListener("blur", () => this._releaseAll());
    document.addEventListener("visibilitychange", () => { if (document.hidden) this._releaseAll(); });
    root.addEventListener("contextmenu", (e) => e.preventDefault());
    root.addEventListener("selectstart", (e) => e.preventDefault());

    // 模式切换图标按钮
    const modeBtn = root.querySelector("#tcModeToggle");
    if (modeBtn) {
      let handledTouch = false;
      modeBtn.addEventListener("touchend", (e) => {
        e.preventDefault();
        e.stopPropagation();
        handledTouch = true;
        this.setMode(this.mode === "pedal" ? "buttons" : "pedal");
        setTimeout(() => { handledTouch = false; }, 300);
      }, { passive: false });
      modeBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (handledTouch) return;
        this.setMode(this.mode === "pedal" ? "buttons" : "pedal");
      });
    }

    // ---- 1. 左手转向区（点按左右键 + 拇指滑动连续转向） ----
    const steerZone = root.querySelector("#tcSteerZone");
    const applySteer = (clientX) => {
      const rect = steerZone.getBoundingClientRect();
      const rel = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      const analog = this.mode === "pedal";
      const x = Math.max(0, Math.min(1, (Math.abs(rel) - 0.065) / 0.80));
      // 中间保留微调区，边缘可打满。经典按键模式使用键盘渐进打舵。
      const val = Math.sign(rel) * (analog ? x * (0.62 + 0.38 * x) : Number(Math.abs(rel) > 0.10));
      setTouchInput({ steerActive: analog, steer: val, left: val < -0.1, right: val > 0.1 });
      this._renderSteer(val, true);
    };
    this._bindZone(steerZone, {
      onStart: (x) => applySteer(x),
      onMove: (x) => applySteer(x),
      onEnd: () => {
        setTouchInput({ steerActive: false, steer: 0, left: false, right: false });
        this._renderSteer(0, false);
      },
    });

    // ---- 2. 模式 A：拟真线性油门踏板 ----
    const throttlePedal = root.querySelector("#tcThrottlePedal");
    const applyThrottle = (clientY) => {
      const rect = throttlePedal.getBoundingClientRect();
      const yRatio = 1 - (clientY - rect.top) / Math.max(1, rect.height);
      const val = Math.max(0, Math.min(1, (yRatio - 0.035) / 0.73));
      setTouchInput({ throttle: val });
      this._renderPedal("throttle", val);
    };
    this._bindZone(throttlePedal, {
      onStart: (_x, y) => applyThrottle(y),
      onMove: (_x, y) => applyThrottle(y),
      onEnd: () => {
        setTouchInput({ throttle: 0 });
        this._renderPedal("throttle", 0);
      },
    });

    // ---- 3. 模式 A：拟真双段线性刹车踏板 ----
    const brakePedal = root.querySelector("#tcBrakePedal");
    const applyBrake = (clientY) => {
      const rect = brakePedal.getBoundingClientRect();
      const yRatio = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / Math.max(1, rect.height)));
      // 让 80% 重刹阈值落在踏板分界线，两段连续。
      const val = yRatio < 0.52
        ? Math.max(0, (yRatio - 0.04) / 0.48) * 0.80
        : Math.min(1, 0.80 + (yRatio - 0.52) * 0.6);
      setTouchInput({ brake: val });
      this._renderPedal("brake", val);
    };
    this._bindZone(brakePedal, {
      onStart: (_x, y) => applyBrake(y),
      onMove: (_x, y) => applyBrake(y),
      onEnd: () => {
        setTouchInput({ brake: 0 });
        this._renderPedal("brake", 0);
      },
    });

    // ---- 4. 模式 B：经典按键模式 ----
    const btnGas = root.querySelector("#tcBtnGas");
    const btnLight = root.querySelector("#tcBtnLightBrake");
    const btnHeavy = root.querySelector("#tcBtnHeavyBrake");

    this._bindZone(btnGas, {
      onStart: () => { btnGas.classList.add("active"); setTouchInput({ throttle: 1 }); },
      onMove: () => {},
      onEnd: () => { btnGas.classList.remove("active"); setTouchInput({ throttle: 0 }); },
    });
    this._bindZone(btnLight, {
      onStart: () => {
        btnLight.classList.add("active");
        this._btnLightDown = true;
        setTouchInput({ brake: this._btnHeavyDown ? 1 : 0.45 });
      },
      onMove: () => {},
      onEnd: () => {
        btnLight.classList.remove("active");
        this._btnLightDown = false;
        setTouchInput({ brake: this._btnHeavyDown ? 1 : 0 });
      },
    });
    this._bindZone(btnHeavy, {
      onStart: () => {
        btnHeavy.classList.add("active");
        this._btnHeavyDown = true;
        setTouchInput({ brake: 1 });
      },
      onMove: () => {},
      onEnd: () => {
        btnHeavy.classList.remove("active");
        this._btnHeavyDown = false;
        setTouchInput({ brake: this._btnLightDown ? 0.45 : 0 });
      },
    });
  }

  // 全局移动端防误触：禁止非输入框长按选中文字/弹出菜单，首次点击尝试自动锁定横屏
  _installMobileGuards() {
    if (this._guardsInstalled) return;
    this._guardsInstalled = true;

    const isEditable = (el) => {
      if (!el || !el.tagName) return false;
      const tag = el.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
    };

    document.addEventListener("contextmenu", (e) => {
      if (!isEditable(e.target)) e.preventDefault();
    }, { passive: false });

    document.addEventListener("selectstart", (e) => {
      if (!isEditable(e.target)) e.preventDefault();
    }, { passive: false });

    const tryAutoLock = () => {
      this.tryLockLandscape(false);
    };
    window.addEventListener("pointerdown", tryAutoLock, { once: true, passive: true });
  }

  async tryLockLandscape(withFullscreen = true) {
    try {
      if (withFullscreen && !document.fullscreenElement) {
        const el = document.documentElement;
        if (el.requestFullscreen) await el.requestFullscreen();
        else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
      }
    } catch (_) {}
    try {
      if (screen.orientation && typeof screen.orientation.lock === "function") {
        await screen.orientation.lock("landscape");
      }
    } catch (_) {}
  }

  // 手机竖屏打开时展示「请横屏游玩」引导浮层（横屏后自动消失）
  _mountRotatePrompt(parent) {
    if (document.getElementById("rotatePrompt")) return;
    this._portraitDismissed = false;

    const overlay = document.createElement("div");
    overlay.id = "rotatePrompt";
    overlay.className = "rotate-prompt hidden";
    overlay.innerHTML = `
      <div class="rp-card">
        <div class="rp-phone-icon" aria-hidden="true">
          <div class="rp-phone-body"><span></span></div>
        </div>
        <h3 class="rp-title">请横屏体验极速竞速</h3>
        <p class="rp-desc">横屏视野更宽广，双手操控方向盘与油门刹车更顺手</p>
        <div class="rp-actions">
          <button id="rpLockBtn" class="rp-btn-primary" type="button">🔄 全屏横屏进入</button>
          <button id="rpSkipBtn" class="rp-btn-skip" type="button">暂用竖屏</button>
        </div>
      </div>
    `;
    parent.appendChild(overlay);

    const syncOrientation = () => {
      const isPortrait = window.innerHeight > window.innerWidth && window.innerWidth <= 760;
      if (!isPortrait) {
        this._portraitDismissed = false;
        overlay.classList.add("hidden");
      } else {
        overlay.classList.toggle("hidden", this._portraitDismissed);
      }
    };

    overlay.querySelector("#rpLockBtn")?.addEventListener("click", async () => {
      await this.tryLockLandscape(true);
      syncOrientation();
    });
    overlay.querySelector("#rpSkipBtn")?.addEventListener("click", () => {
      this._portraitDismissed = true;
      overlay.classList.add("hidden");
    });

    window.addEventListener("resize", syncOrientation);
    window.addEventListener("orientationchange", () => setTimeout(syncOrientation, 120));
    syncOrientation();
  }
}

let _instance = null;

export function initTouchControls() {
  if (!_instance) {
    _instance = new TouchControls();
    _instance.mount(document.body);
  }
  return _instance;
}

export function syncTouchControlsVisibility(shouldShow) {
  _instance?.setVisible(shouldShow);
}
