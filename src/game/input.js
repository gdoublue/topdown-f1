// 键盘 + 手机触屏融合输入
// PC 转向：← → 或 A D | 油门：J（W 同效）| 刹车：K 轻刹、L 重刹（重刹停稳后倒车）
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

export const input = {
  get up() {
    return keys.has("j") || keys.has("w") || touchState.throttle > 0.04;
  },
  get throttle() {
    if (keys.has("j") || keys.has("w")) return 1;
    return touchState.throttle > 0.02 ? touchState.throttle : undefined;
  },
  get brake() {
    if (keys.has("l")) return 2;                               // 键盘重刹
    if (keys.has("k") || keys.has("s")) return 1;              // 键盘轻刹
    if (touchState.brake >= 0.80) return 2;                    // 触屏重刹/倒车
    if (touchState.brake > 0.04) return 1;                     // 触屏轻刹/循迹刹车
    return 0;
  },
  get brakeAnalog() {
    if (keys.has("l") || keys.has("k") || keys.has("s")) return undefined;
    return touchState.brake > 0.02 ? touchState.brake : undefined;
  },
  get left() {
    return keys.has("ArrowLeft") || keys.has("a") || touchState.left;
  },
  get right() {
    return keys.has("ArrowRight") || keys.has("d") || touchState.right;
  },
  get steer() {
    // 仅在触屏滑动连续转向且键盘未按方向键时返回模拟转向值，保持键盘速度灵敏曲线不受影响
    if (keys.has("ArrowLeft") || keys.has("a") || keys.has("ArrowRight") || keys.has("d")) {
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
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (e.key === "ArrowUp" || e.key === "ArrowDown" ||
      e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === " ") {
      e.preventDefault();
    }
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    keys.add(k);
    if (k === "r" && onRestart) onRestart();
  });
  window.addEventListener("keyup", function (e) {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    keys.delete(k);
  });
  window.addEventListener("blur", function () {
    keys.clear();
    resetTouchInput();
  });
}
