// 手机端屏幕常亮（保持唤醒）：
// 1. 优先使用 Screen Wake Lock API：navigator.wakeLock.request("screen")
//    —— 仅在安全上下文（HTTPS / localhost）可用，且切到后台时浏览器会自动释放，回前台需重新申请。
// 2. 非安全上下文（如 http://IP 直接访问）或浏览器不支持 Wake Lock 时，
//    退化为循环播放一段 1 秒静音微型视频（iOS / Android 触屏浏览器通用，无需用户改系统设置）。
// 3. 触发时机：首次用户交互（pointerdown / touchstart / keydown）后再启动，避免自动播放被浏览器拦截。

const FALLBACK_MP4 = "data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAANMbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAA+gAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAnd0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAA+gAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAIAAAACAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAPoAAAAAAABAAAAAAHvbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAoAAAAKABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABmm1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAVpzdGJsAAAAunN0c2QAAAAAAAAAAQAAAKphdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAIAAgBIAAAASAAAAAAAAAABFUxhdmM2MS4yNy4xMDEgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAAMGF2Y0MBQsAK/+EAGGdCwArZH4iIwEQAAAMABAAAAwBQPEiZIAEABWjLg8sgAAAAEHBhc3AAAAABAAAAAQAAABRidHJ0AAAAAAAAFpgAAAAAAAAAGHN0dHMAAAAAAAAAAQAAAAoAAAQAAAAAFHN0c3MAAAAAAAAAAQAAAAEAAAAcc3RzYwAAAAAAAAABAAAAAQAAAAoAAAABAAAAPHN0c3oAAAAAAAAAAAAAAAoAAAKBAAAACQAAAAoAAAAJAAAACQAAAAkAAAAJAAAACQAAAAkAAAAJAAAAFHN0Y28AAAAAAAAAAQAAA3wAAABhdWR0YQAAAFltZXRhAAAAAAAAACFoZGxyAAAAAAAAAABtZGlyYXBwbAAAAAAAAAAAAAAAACxpbHN0AAAAJKl0b28AAAAcZGF0YQAAAAEAAAAATGF2ZjYxLjkuMTAxAAAACGZyZWUAAALbbWRhdAAAAm8GBf//a9xF6b3m2Ui3lizYINkj7u94MjY0IC0gY29yZSAxNjQgcjMxOTggZGExNGRmNSAtIEguMjY0L01QRUctNCBBVkMgY29kZWMgLSBDb3B5bGVmdCAyMDAzLTIwMjQgLSBodHRwOi8vd3d3LnZpZGVvbGFuLm9yZy94MjY0Lmh0bWwgLSBvcHRpb25zOiBjYWJhYz0wIHJlZj0zIGRlYmxvY2s9MTowOjAgYW5hbHlzZT0weDE6MHgxMTEgbWU9aGV4IHN1Ym1lPTcgcHN5PTEgcHN5X3JkPTEuMDA6MC4wMCBtaXhlZF9yZWY9MSBtZV9yYW5nZT0xNiBjaHJvbWFfbWU9MSB0cmVsbGlzPTEgOHg4ZGN0PTAgY3FtPTAgZGVhZHpvbmU9MjEsMTEgZmFzdF9wc2tpcD0xIGNocm9tYV9xcF9vZmZzZXQ9LTIgdGhyZWFkcz0xIGxvb2thaGVhZF90aHJlYWRzPTEgc2xpY2VkX3RocmVhZHM9MCBucj0wIGRlY2ltYXRlPTEgaW50ZXJsYWNlZD0wIGJsdXJheV9jb21wYXQ9MCBjb25zdHJhaW5lZF9pbnRyYT0wIGJmcmFtZXM9MCB3ZWlnaHRwPTAga2V5aW50PTEwIGtleWludF9taW49MSBzY2VuZWN1dD00MCBpbnRyYV9yZWZyZXNoPTAgcmNfbG9va2FoZWFkPTEwIHJjPWNyZiBtYnRyZWU9MSBjcmY9MjMuMCBxY29tcD0wLjYwIHFwbWluPTAgcXBtYXg9NjkgcXBzdGVwPTQgaXBfcmF0aW89MS40MCBhcT0xOjEuMDAAgAAAAApliIQP8mKAAMPuAAAABUGaOB/qAAAABkGaVAf6gAAAAAVBmmA/1AAAAAVBmoA/1AAAAAVBmqA/1AAAAAVBmsA/1AAAAAVBmuA/1AAAAAVBmwA71AAAAAVBmyA31A==";
const FALLBACK_WEBM = "data:video/webm;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAK1EU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggEjTbuMU6uEHFO7a1OsggKf7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjEuOS4xMDFXQYxMYXZmNjEuOS4xMDFEiYhAj0AAAAAAABZUrmvIrgEAAAAAAAA/14EBc8WITtndzk02HPScgQAitZyDdW5kiIEAhoVWX1ZQOIOBASPjg4QF9eEA4JCwgQK6gQKagQJVsIRVuYEBElTDZ/tzc59jwIBnyJlFo4dFTkNPREVSRIeMTGF2ZjYxLjkuMTAxc3PWY8CLY8WITtndzk02HPRnyKFFo4dFTkNPREVSRIeUTGF2YzYxLjI3LjEwMSBsaWJ2cHhnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjAxLjAwMDAwMDAwMAAfQ7Z1QPbngQCjooEAAIAQAgCdASoCAAIAC8cIhYWIhYSIP4IADA1gAP7mtQCjlYEAZACxAQAvEfwAGAAYWC/0ACQAAKOVgQDIALEBAC8R/AAYABhYL/QAJAAAo5WBASwAsQEALxH8ABgAGFgv9AAkAACjlYEBkACxAQAvEfwAGAAYWC/0ACQAAKOVgQH0ALEBAC8R/AAYABhYL/QAJAAAo5WBAlgAsQEALxH8ABgAGFgv9AAkAACjlYECvACxAQAvEfwUYABhYL/QACAAAKOVgQMgALEBAC8R/AAYABhYL/QAJAAAo5WBA4QAsQEALxH8ABgAGFgv9AAkAAAcU7trkbuPs4EAt4r3gQHxggGj8IED";

let initialized = false;
let started = false;
let sentinel = null;
let requesting = false;
let fallbackVideo = null;
let fallbackTried = false;

function pageVisible() {
  return typeof document !== "undefined" && document.visibilityState === "visible";
}

function isTouchDevice() {
  return (
    window.matchMedia?.("(pointer: coarse)").matches ||
    (navigator.maxTouchPoints || 0) > 0
  );
}

function supportsNativeWakeLock() {
  return typeof navigator !== "undefined" && !!navigator.wakeLock?.request;
}

async function requestNativeWakeLock() {
  if (!supportsNativeWakeLock() || !pageVisible() || sentinel || requesting) return false;
  requesting = true;
  try {
    const lock = await navigator.wakeLock.request("screen");
    if (!pageVisible()) {
      try { await lock.release(); } catch (_) {}
      return false;
    }
    sentinel = lock;
    lock.addEventListener?.("release", () => {
      if (sentinel === lock) sentinel = null;
    });
    return true;
  } catch (_) {
    return false;
  } finally {
    requesting = false;
  }
}

function ensureFallbackVideo() {
  if (fallbackVideo) return fallbackVideo;
  if (typeof document === "undefined" || !document.body) return null;
  const video = document.createElement("video");
  video.muted = true;
  video.defaultMuted = true;
  video.loop = true;
  video.playsInline = true;
  video.setAttribute("muted", "");
  video.setAttribute("playsinline", "");
  video.setAttribute("webkit-playsinline", "");
  video.setAttribute("loop", "");
  video.setAttribute("autoplay", "");
  video.setAttribute("aria-hidden", "true");
  video.preload = "auto";
  // 保留极小可见面积（不能 display:none / opacity:0，否则部分浏览器不播放、不触发唤醒）
  video.style.cssText = "position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:0;";
  const prefersMp4 = video.canPlayType("video/mp4") !== "";
  video.src = prefersMp4 ? FALLBACK_MP4 : FALLBACK_WEBM;
  document.body.appendChild(video);
  fallbackVideo = video;
  return video;
}

function playFallbackVideo() {
  const video = ensureFallbackVideo();
  if (!video || !video.paused) return;
  try {
    const p = video.play();
    if (p && typeof p.catch === "function") p.catch(() => {});
  } catch (_) {}
}

function pauseFallbackVideo() {
  try { fallbackVideo?.pause(); } catch (_) {}
}

async function ensureAwake() {
  if (!started || !pageVisible()) return;
  if (supportsNativeWakeLock()) {
    const ok = await requestNativeWakeLock();
    if (ok) {
      pauseFallbackVideo();
      return;
    }
  }
  // 非安全上下文（HTTP）或无 Wake Lock API：触屏设备用静音循环视频兜底
  if (isTouchDevice()) {
    fallbackTried = true;
    playFallbackVideo();
  }
}

function onUserGesture() {
  started = true;
  ensureAwake();
}

function onVisibilityChange() {
  if (!started) return;
  if (document.visibilityState === "visible") {
    // 切回前台：Wake Lock 已被浏览器释放（sentinel 失效），重新申请 / 恢复视频
    sentinel = null;
    ensureAwake();
  } else {
    sentinel = null;
    pauseFallbackVideo();
  }
}

// 启动屏幕常亮：初始化后立即尝试一次（安全上下文可直接拿到），
// 并在用户首次交互/每次回到前台时重新申请；幂等，可安全重复调用。
export function initScreenWakeLock() {
  if (initialized) return;
  initialized = true;
  if (typeof document === "undefined" || typeof window === "undefined") return;

  window.addEventListener("pointerdown", onUserGesture, { capture: true, passive: true });
  window.addEventListener("touchstart", onUserGesture, { capture: true, passive: true });
  window.addEventListener("keydown", onUserGesture, { capture: true });
  document.addEventListener("visibilitychange", onVisibilityChange);

  // 页面加载完成时先尝试一次（无用户手势时失败也无妨，首次点击会重试）
  ensureAwake();
}

export function isScreenWakeLockSupported() {
  return supportsNativeWakeLock();
}

export function getScreenWakeLockState() {
  return {
    started,
    native: !!sentinel,
    fallback: !!fallbackVideo && !fallbackVideo.paused,
    fallbackTried,
    secureContext: typeof window !== "undefined" ? !!window.isSecureContext : false,
  };
}
