// 备赛房间与选择面板共用数据
import { AI_CONFIGS } from "../../game/ai.js";
import { TRACKS } from "../../track/tracks.js";
import { trackThumbUrl } from "../trackThumb.js";

export const LAP_CHOICES = [0, 1, 2, 3, 5, 8, 10, 15, 20];

export function detectMobileUI() {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  if (params.get("mobile") === "1" || params.get("touch") === "1") return true;
  if (params.get("mobile") === "0") return false;
  const coarse = window.matchMedia?.("(pointer: coarse)").matches;
  const touchPts = navigator.maxTouchPoints > 0;
  return Boolean((coarse || touchPts) && (window.innerWidth <= 1024 || window.innerHeight <= 560))
    || window.innerWidth <= 820;
}

export function getCarStats(cfg) {
  const perf = cfg?.perf || {};
  const vmax = perf.maxSpeed ? Math.round(perf.maxSpeed[0] * 3.6) : 360;
  const grip = perf.latGrip ? Number((perf.latGrip / 9.81).toFixed(1)) : 4.6;
  const brake = Math.round((perf.brakeMult ?? 1) * 100);
  const isEV = perf.powerKW != null;
  const isOffroad = cfg?.livery === "offroad";
  const accelScore = isEV
    ? Math.min(100, Math.round(((perf.launchAccel ?? 12) / 15) * 100))
    : Math.min(100, Math.round((perf.accelMult ?? 1) * 86));
  const speedPct = Math.max(14, Math.min(100, Math.round((vmax / 500) * 100)));
  const gripPct = Math.max(14, Math.min(100, Math.round((grip / 5.2) * 100)));
  const brakePct = Math.max(18, Math.min(100, Math.round((Math.min(1.15, perf.brakeMult ?? 1) / 1.15) * 100)));
  const isKart = cfg?.livery === "kart";
  const grade = isKart ? "D" : isOffroad ? "A+" : (isEV ? "S" : "S+");
  const category = isKart ? "卡丁车" : isOffroad ? "全地形越野" : (isEV ? "纯电超跑" : "F1 方程式");
  // 提取括号里的车型定位卖点（如 "机械抓地与弯道出弯之王"）
  const match = String(cfg?.name || "").match(/·\s*([^)）]+)/);
  const trait = match ? match[1].trim() : category;
  return { vmax, grip, brake, accelScore, speedPct, gripPct, brakePct, grade, category, trait };
}

export function getTrackStats(track) {
  return {
    ...track,
    km: (track.length / 1000).toFixed(2),
    recLaps: track.laps || 3,
    thumb: trackThumbUrl(track.id, "room"),
  };
}

// 由游戏车模预渲染，进房和浏览车库时不必提前加载整套 glTF。
export function carPreview(car) {
  return `./lobby/${car.livery}.webp`;
}

export { AI_CONFIGS, TRACKS };
