// 键盘 + 手机触屏融合输入
// PC 方向键或 A/D 转向，↑/J/W 油门，空格/K 轻刹，S/↓/L 重刹（停稳后继续按住倒车）
// 手机触屏：支持模拟油门/刹车踏板（0~1 无级开度）与连续转向，与键盘无缝共存
const keys = new Set();

const touchState = {
  steerActive: false,
  steer: 0,       // -1..+1 连续转向
  left: false,
  right: false,
  throttle: 0,    // 0..1 线性油门开度
  brake: 0,       // 0..1 线性制动力度（>=0.80 触发重刹/停稳倒车）
};

export function setTouchInput(patch) {
  if (!patch) return;
  if (patch.steerActive !== undefined) touchState.steerActive = !!patch.steerActive;
  if (patch.steer !== undefined) touchState.steer = Math.max(-1, Math.min(1, Number(patch.steer) || 0));
  if (patch.left !== undefined) touchState.left = !!patch.left;
  if (patch.right !== undefined) touchState.right = !!patch.right;
  if (patch.throttle !== undefined) touchState.throttle = Math.max(0, Math.min(1, Number(patch.throttle) || 0));
  if (patch.brake !== undefined) touchState.brake = Math.max(0, Math.min(1, Number(patch.brake) || 0));
}

export function resetTouchInput() {
  touchState.steerActive = false;
  touchState.steer = 0;
  touchState.left = false;
  touchState.right = false;
  touchState.throttle = 0;
  touchState.brake = 0;
}

export function getTouchState() {
  return touchState;
}

const keyLeft = () => keys.has("ArrowLeft") || keys.has("a");
const keyRight = () => keys.has("ArrowRight") || keys.has("d");
// S / ↓ / L：重刹，停稳后继续按住进入倒车
const keyHeavyBrake = () => keys.has("l") || keys.has("s") || keys.has("ArrowDown");
// 空格 / K：轻刹（只减速，不会倒车）
const keyLightBrake = () => keys.has("k") || keys.has(" ");

export const input = {
  manual: true,
  get up() {
    return keys.has("j") || keys.has("w") || keys.has("ArrowUp") || touchState.throttle > 0.02;
  },
  get throttle() {
    if (keys.has("j") || keys.has("w") || keys.has("ArrowUp")) return keys.has("Shift") ? 0.2 : 1;
    return touchState.throttle > 0.02 ? touchState.throttle : undefined;
  },
  get brake() {
    if (keyHeavyBrake()) return 2;                             // 键盘重刹/倒车（S、↓、L）
    if (keyLightBrake()) return 1;                             // 键盘轻刹（空格、K）
    if (touchState.brake >= 0.80) return 2;                    // 触屏重刹/倒车
    if (touchState.brake > 0.02) return 1;                     // 触屏轻刹/循迹刹车
    return 0;
  },
  get brakeAnalog() {
    if (keyHeavyBrake() || keyLightBrake()) return undefined;
    return touchState.brake > 0.02 ? touchState.brake : undefined;
  },
  // 重刹与轻刹（刹车）同时按下时只刹车，停稳后不倒车
  get allowReverse() {
    if (keyHeavyBrake() && (keyLightBrake() || (touchState.brake > 0.02 && touchState.brake < 0.80))) return false;
    return true;
  },
  get left() {
    return keyLeft() || (!keyRight() && touchState.left);
  },
  get right() {
    return keyRight() || (!keyLeft() && touchState.right);
  },
  get steer() {
    // 仅在触屏滑动连续转向且键盘未按方向键时返回模拟转向值，保持键盘速度灵敏曲线不受影响
    if (keyLeft() || keyRight()) {
      return undefined;
    }
    return touchState.steerActive ? touchState.steer : undefined;
  },
};

export const NO_INPUT = { up: false, brake: 0, left: false, right: false };

export function initInput(onRestart) {
  window.addEventListener("keydown", function (e) {
    // 焦点在输入控件（缩放滑杆等）时，不把按键当作驾驶输入
    const tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.target?.isContentEditable) return;
    if (e.key === "ArrowUp" || e.key === "ArrowDown" ||
      e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === " ") {
      e.preventDefault();
    }
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    keys.add(k);
    // R：重开本场（Enter 是「复位赛道」，在 main.js 的全局快捷键里处理）
    if (k === "r" && !e.repeat && onRestart) onRestart();
  });
  window.addEventListener("keyup", function (e) {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    keys.delete(k);
  });
  function release() {
    keys.clear();
    resetTouchInput();
  }
  window.addEventListener("blur", release);
  document.addEventListener("visibilitychange", () => { if (document.hidden) release(); });
}
