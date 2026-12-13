// 菜单系统共享数据与工具：车型性能换算、赛道卡片元数据、圈数选项、设备形态判定与公共 SVG 图标
import { AI_CONFIGS } from "../../game/ai.js";
import { TRACKS } from "../../track/tracks.js";
import { RACE_LAPS, effectiveLaps } from "../../config.js";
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
  const grade = isOffroad ? "A+" : (isEV ? "S" : "S+");
  const category = isOffroad ? "全地形越野" : (isEV ? "纯电超跑" : "F1 方程式");
  // 提取括号里的车型定位卖点（如 "机械抓地与弯道出弯之王"）
  const match = String(cfg?.name || "").match(/·\s*([^)）]+)/);
  const trait = match ? match[1].trim() : category;
  return { vmax, grip, brake, accelScore, speedPct, gripPct, brakePct, grade, category, trait };
}

export function getTrackStats(track) {
  if (!track) return null;
  const km = (track.length / 1000).toFixed(2);
  const effLaps = effectiveLaps(track.laps);
  const thumb = trackThumbUrl(track.id);
  return {
    ...track,
    km,
    effLaps,
    recLaps: track.laps || 3,
    thumb,
  };
}

export function currentLapChoice() {
  return RACE_LAPS;
}

export const BACK_CHEVRON_SVG = `<svg viewBox="0 0 20 20" class="qq-back-ico" aria-hidden="true"><path d="M12.8 3.6 L6.4 10 L12.8 16.4" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

export { AI_CONFIGS, TRACKS };
