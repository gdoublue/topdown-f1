// 主入口：组装各模块并驱动主循环（支持多赛道切换与多赛车不同算法同场竞速）
// 【3D 分支】画面层换成 three.js 程序化渲染（render3d/），物理/AI/比赛/联网与 main 分支完全一致
import { TOTAL_LAPS, effectiveLaps, setRaceLaps, RACE_LAPS } from "./config.js";
import { TRACKS, getTrack } from "./track/tracks.js";
import { pts, tan, N, switchTrack, currentTrack, currentTrackId } from "./track/geometry.js";
import { createCar, stepCar, resolveCarCollisions, finishedCarInput, nearestIndex, updateRoadProfile } from "./car/physics.js";
import { resetAxleGrip } from "./car/axleGrip.js";
import { updateSlipstreams } from "./car/slipstream.js";
import { getRandomPartLivery } from "./car/render.js";
import { resetCamera, updateCamera, setZoomScale, cam } from "./game/camera.js";
import { initInput, input, NO_INPUT } from "./game/input.js";
import { initScreenWakeLock } from "./game/screenWakeLock.js";
import * as fx from "./game/effects.js";
import { race, resetRace, startRaceCountdown, tickCountdown, initCarRaceState, updateCarLap, simClock, advanceSimClock, resetSimClock } from "./game/race.js";
import { showSingleLoading, updateSingleProgress, showMultiLoading, updateMultiProgress, showLoadError, hideRaceLoading } from "./ui/loadingUI.js";
import { initHud, fmt, showMsg, hideMsg, tickMsg, updateHUD, updateAIHUD, updateSpeedHUD, updatePitNotice, setOnSelectCar } from "./game/hud.js";
import { initTuner, syncTuner, setTunerEnabled } from "./game/tuner.js";
import {
  initMenuPanels, currentStep, showModeStep, showRaceRoom, showOnlineStep,
  setOnlineSubView, openStartModal, closeStartModal
} from "./ui/menuPanels.js";
import { trackThumbUrl } from "./ui/trackThumb.js";
import { LAP_CHOICES } from "./ui/menu/menuData.js";
import { initTouchControls, syncTouchControlsVisibility } from "./ui/TouchControls.js";
import { MobileRaceControls, stepCarByRank, isMobileRaceUI } from "./ui/MobileRaceControls.js";
import {
  initAutopilot, isAutopilotOn as autopilotPreference, getAutopilotDriver, openAutopilot, closeAutopilot, onAutopilotChange, toggleAutopilot
} from "./ui/autopilot.js";
import { initMinimap, drawMinimap } from "./game/minimap.js";
import * as audio from "./game/audio.js";
import { AI_CONFIGS, rosterForPlayer, applyCarConfig, buildGridSlots, createAIInput, driveAI, AI_RESTART_DELAY, prepareDriverPlan } from "./game/ai.js";
import { botConfig } from "./game/startingGrid.js";
import { conn } from "./net/connection.js";
import { rtc } from "./net/rtc.js";
import {
  initOnlineUI, showOnline as showOnlineUI, showOnlineRoom, showOnlinePracticeRoom,
  hideOnline as hideOnlineUI, leaveOnlineRoom, isInRoom, handleOnlineBack,
  joinSharedRoom, getSavedNickname, saveNickname
} from "./net/onlineUI.js";
import { initChatPanel, showChat, setChatRoom, pushSystemChat } from "./ui/chatPanel.js";
import { buildShareLink, readShareInvite, decodeShareToken } from "./net/share.js";
import { getFingerprint } from "./net/fingerprint.js";
import { startNetRace, stopNetRace, updateNetRace, bindNetRaceHandlers, netrace, forfeitNetRace, setNetAutopilot } from "./net/netrace.js";
import { driverLabel, driverCode, carModelLabel, carNumberLabel } from "./ui/labels.js";
import { createRecorder } from "./replay/recorder.js";
import { initReplayUI } from "./replay/ui.js";
import { bindStationPicker } from "./replay/stationMap.js";
import {
  onQualityChange, setQualityMode, getQualityMode,
  computeBackingSize, noteViewport, sampleFrameQuality, getQualityStats, getQualityInfo
} from "./game/renderQuality.js";
import {
  currentCameraMode, setCameraModeById as setCameraMode3D,
  CAMERA_MODES, SPECTATOR_CAMERAS, TRACKSIDE_MODE,
} from "./render3d/cameraModes.js";

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// 规范 URL 路由处理（消除 ?ai=1 等老式 query hack，优先 hash 路由）
let initHash = location.hash;
if (location.search && new URLSearchParams(location.search).has("ai")) {
  initHash = "#/spectate";
  try { history.replaceState(null, "", location.pathname + "#/spectate"); } catch (e) {}
}
const SPECTATE = initHash === "#/spectate";

const canvas = document.getElementById("cv");
const offTrackWarnEl = document.getElementById("offTrackWarn");
const recoverTrackBtn = document.getElementById("recoverTrackBtn");
const fpsValueEl = document.getElementById("fpsValue");
const pingCounter = document.getElementById("pingCounter");
const pingValue = document.getElementById("pingValue");
const networkPanel = document.getElementById("networkPanel");
function showNetworkPanel(open) {
  networkPanel.hidden = !open;
  pingCounter.setAttribute("aria-expanded", String(open));
}
pingCounter.addEventListener("click", () => {
  showNetworkPanel(networkPanel.hidden);
  updateNetworkDisplay();
});
function updateNetworkDisplay() {
  pingCounter.hidden = mode !== "onlinerace";
  if (pingCounter.hidden) {
    if (!networkPanel.hidden) showNetworkPanel(false);
    return;
  }
  const d = netrace.diagnostics;
  pingCounter.dataset.quality = d.quality;
  pingValue.textContent = String(d.rttMs ?? "--");
  if (networkPanel.hidden) return;
  const path = p => p === "udp" ? "WebRTC" : p === "websocket" ? "WS" : "--";
  const quality = { good: "良好", fair: "一般", poor: "较差", unknown: "测量中" };
  networkPanel.textContent = [
    `${quality[d.quality]} · ${path(d.transport)} · ${d.binary ? "二进制" : "JSON"}`,
    `往返 ${d.rttMs ?? "--"} ms (${path(d.pingPath)})   抖动 ${d.jitterMs ?? "--"} ms`,
    `快照缺失 ${d.lossPct ?? "--"}%   外推 ${d.extrapPct ?? "--"}%`,
    `全局缓冲 ${d.bufferMs} ms   跳过发送 ${d.skipped} 帧`,
    `状态流量 ↑ ${d.upKiB ?? "--"}  ↓ ${d.downKiB ?? "--"} KiB/s`,
  ].join("\n");
}
let fpsFrames = 0;
let fpsWindowStart = 0;
// 大厅只依赖机位列表，进入比赛才为选中的赛道建立 WebGL 场景。
let graphics = null;
const loadGraphics = () => import("./render3d/renderer.js");
let recorder = null, replays;

function ensureGraphics(backend) {
  if (!graphics) {
    backend.init3D(canvas);
    graphics = backend;
    graphics.applyQuality3D(getQualityMode());
    resize();
  }
  return graphics;
}
let qualityInfoEl = null;

initMinimap();

// 玩法模式：null(未选择) | "solo"(单人计时) | "training"(教学) | "vs"(与 AI 同场竞速) | "spectate"(全 AI 观战)
let mode = SPECTATE ? "spectate" : null;
let playerCarId = null;   // 玩家选择的赛车 id（solo / vs）
let prixGrid = null;
let playerIndex = 0;      // 玩家在 cars 数组中的下标
let started = false;

// 赛车列表：对战/观战模式装载 AI 配置（大车模车型按玩家选择过滤，见 setupCars）；单人模式只有玩家一辆
let cars = [];
let aiInputs = [];
const activeCars = [];   // 未完赛车辆（复用数组，供 AI 避让感知；完赛车已幽灵化）
let focusIndex = 0;
let focusAutopilot = false;   // 在线换视角时临时接管用（切回自己的车要交还键盘）
let finishAt = 0;
let firstFinishAt = 0;   // 首车冲线时刻（模拟时钟）：用于掉队兜底
const STALL_FINISH_MS = 20000;      // 首车完赛后 20s 仍未全员完赛 → 强制结算
// 兜底硬上限：按圈数给足时间（每圈 150s + 2 分钟缓冲），防止一辆车卡死导致永不结算
function raceHardLimitMs() {
  return effectiveLaps(currentTrack?.laps) * 150000 + 120000;
}
let winner = null;      // 全场首位冲线车辆（与观察视角无关）
let resultsShown = false;   // 结算大屏是否已展示
let onlinePractice = false; // 在线单人练习：成绩自动上传服务器排行榜
// 在线观赛：比赛进行中进房（或中途切换观赛）的玩家没有自己的车，
// 只渲染插值出来的实时画面，可以任意切换观看的赛车，不参与排名/碰撞。
let netSpectating = false;
function isSpectating() { return mode === "onlinerace" && netSpectating; }
function canUseTrackside() {
  return started && !resultsShown && (mode === "spectate" || isSpectating());
}
const liveStations = bindStationPicker(document.getElementById("liveStationPanel"), canvas,
  (el, type, fn) => el.addEventListener(type, fn));
function singlePlayer() { return mode === "solo" || mode === "training"; }
function manualRace() { return mode === "training" || (mode === "onlinerace" && !netrace.allowAutopilot); }
function isAutopilotOn() { return !manualRace() && autopilotPreference(); }
let showAILine = false; // 是否绘制焦点赛车的 AI 前瞻目标点与引线（默认关闭，可在视图面板开启）
let speedMult = 1;      // 比赛倍速（观战/单人/对战 AI 快进；在线对战为服务器实时，不生效）
const SPEED_STEPS = [1, 2, 4, 8, 16];
const MAX_SUBSTEP_DT = 1 / 30;   // 倍速后切成 ≤1/30s 的固定物理子步，保证模拟稳定
const AI_HUD_INTERVAL_MS = 80;   // 计时塔刷新间隔（12.5Hz）：低频信息，不必跟满帧率
const SOLO_HUD_INTERVAL_MS = 50; // 单人遥测 20Hz：数字够跟手，同时省掉 144Hz 下的逐帧 DOM 写
let lastAiHudAt = 0;
let lastSoloHudAt = 0;

// 洗牌算法：用于每局发车位随机排位
function shuffle(array) {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// 该下标车辆是否由 AI 驾驶（观战模式全为 AI；对战模式除玩家外全为 AI；自动驾驶时玩家车也交给算法）
function isAIDriven(i) {
  // 在线对战：本机赛车的自动驾驶由 netrace 内部驱动，且 aiInputs 不参与维护，
  // 这里必须返回 false，否则会去取一个不存在的 aiInputs[i]（undefined）。
  if (mode === "onlinerace") return false;
  if (mode === "spectate") return true;
  if (i === playerIndex && isAutopilotOn()) return true;
  return mode === "vs" && i !== playerIndex;
}

// 把当前自动驾驶设置同步到玩家车上（支持比赛途中开关 / 改完代码立即生效）
// 注意：这里必须每帧刷新引用，否则玩家在弹窗里改完算法、编译也通过了，
// 车却还在跑上一次的旧函数（调试体验直接崩掉）。
function syncPlayerAutopilot() {
  const me = cars[playerIndex];
  if (!me || !me.isPlayer) return;
  if (!isAutopilotOn()) {
    if (me.autopilot) {
      me.autopilot = false;
      me.driver = null;
    }
    return;
  }
  me.autopilot = true;
  // 编译失败时 getAutopilotDriver() 为 null：保留上一次编译成功的算法（或该车内置 AI）
  const drv = getAutopilotDriver();
  if (drv && me.driver !== drv) me.driver = drv;
}

function setupCars() {
  cars = [];
  aiInputs = [];
  playerIndex = 0;

  // 计时和教学只放玩家选中的赛车
  if (singlePlayer()) {
    const cfg = AI_CONFIGS.find(c => c.id === playerCarId) || AI_CONFIGS[0];
    const car = applyCarConfig(createCar(0), cfg);
    car.isPlayer = true;
    car.isAI = false;
    car.training = mode === "training";
    initCarRaceState(car);
    cars.push(car);
    aiInputs.push(createAIInput());
    return;
  }

  // 按实际格位创建车辆，空位不参与模拟，也不让后面的车前移。
  function addCar(cfg, gridPos, isPlayer) {
    if (isPlayer) playerIndex = cars.length;
    const car = applyCarConfig(createCar(gridPos), cfg);
    car.isPlayer = isPlayer;
    car.isAI = !isPlayer;
    initCarRaceState(car);
    cars.push(car);
    aiInputs.push(createAIInput());
  }
  if (mode === "vs") {
    const { aiSlots, playerPos } = prixGrid;
    aiSlots.forEach((bot, pos) => {
      if (pos === playerPos) addCar(AI_CONFIGS.find(c => c.id === playerCarId), pos, true);
      else if (bot) addCar(botConfig(aiSlots, pos), pos, false);
    });
  } else {
    const pool = rosterForPlayer(AI_CONFIGS, playerCarId);
    const positions = buildGridSlots(pool);
    pool.forEach((cfg, i) => addCar(cfg, positions[i], false));
  }

  // 玩家与 AI 同款车并存：颜色必须跟随品牌（品牌色 / 车队涂装不随机），
  // 仅通过车号区分同款车。
  if (mode === "vs") {
    const me = cars[playerIndex];
    const livery = getRandomPartLivery(playerIndex, null, null, me.livery);
    if (cars.some(c => c.isAI && c.id === me.id && c.number === livery.num)) {
      livery.num = String(30 + me.gridPos);
    }
    me.customLivery = livery;
    me.color = livery.color || me.color;
    me.number = livery.num;
  }
}

function switchFocusCar(idx) {
  if (manualRace() && !isSpectating() && !cars[idx]?.isPlayer) {
    showMsg("本场仅限手动驾驶", "参赛车手不能切换到其他车辆", 1400);
    return;
  }
  if (idx < 0 || idx >= cars.length) return;
  const target = cars[idx];
  focusIndex = idx;
  // 固定机位下计时塔只选择遥测车手，镜头与收音点都留在场边。
  if (canUseTrackside() && liveStations.current) return;
  resetCamera(target);
  audio.syncCarAudio(target);

  // 全 AI 观战 / 在线观赛：没有"自己的车"，切视角只是换一台车看实时画面
  if (isSpectating() || mode === "spectate") {
    const subHint = isMobileRaceUI() ? "点击下方 ‹ / › 或右上「排位」切换赛车" : "1-7 / Tab 或点击计时塔切换观看的赛车";
    showMsg("👀 观战 · " + driverLabel(target), subHint, 1200);
    return;
  }

  // 对战 AI / 在线对战允许换看他人视角，但自己的车不能无人驾驶：
  //  · 换到别人视角时若自动驾驶没开 → 用【玩家本地算法】临时接管（不写偏好设置）
  //  · 切回自己的车 → 若这次接管是换视角引起的，立即归还手动操控
  if (mode !== "onlinerace" && mode !== "vs") return;
  if (!target.isPlayer) {
    if (!isAutopilotOn()) {
      focusAutopilot = true;
      toggleAutopilot(true, { persist: false });
      updateHelpText();
      showMsg("👀 观战 · " + driverLabel(target), "你的赛车已由自动驾驶临时接管（回自车即恢复手驾）", 1600);
    } else {
      showMsg("👀 视角 · " + driverLabel(target), carModelLabel(target), 1100);
    }
  } else if (focusAutopilot) {
    releaseFocusAutopilot();
  }
}

// 页面上的自动驾驶开关：顶栏胶囊点击 / 快捷键 B 都走这里，开不开由玩家决定
function toggleAutopilotQuick() {
  if (mode === "training") return showMsg("教学模式 · 手动驾驶", "跟随悬浮箭头，变红时刹车", 1400);
  if (manualRace()) return showMsg("本场仅限手动驾驶", "房主已关闭智驾", 1400);
  if (mode === "spectate") return;   // 全 AI 观战没有"自己的车"可交出去
  if (isSpectating()) return;        // 在线观赛同理：没有自己的车要驾驶
  const next = !isAutopilotOn();
  focusAutopilot = false;            // 手动开关之后就不再算"换视角临时接管"
  toggleAutopilot(next);
  // 关掉自动驾驶时把镜头收回自己的车，否则等于蒙着眼睛开
  if (!next) {
    const myIdx = mode === "onlinerace"
      ? cars.findIndex(c => c.isPlayer)
      : (mode === "vs" ? playerIndex : -1);
    if (myIdx >= 0 && myIdx !== focusIndex) switchFocusCar(myIdx);
  }
  updateHelpText();
}

// 交还键盘：只关掉"因为换视角而自动打开"的那次自动驾驶
// silent：退出比赛/回大厅等场景，不要弹提示（此时屏幕已被弹窗占据）
function releaseFocusAutopilot(silent = false) {
  if (!focusAutopilot) return;
  focusAutopilot = false;
  toggleAutopilot(false, { persist: false });
  updateHelpText();
  if (!silent) showMsg(isMobileRaceUI() ? "已切回手动驾驶" : "已交还键盘", "自动驾驶已关闭", 1200);
}
setOnSelectCar(switchFocusCar);


let preparingGrid = false;
function afterPaint() {
  return new Promise(resolve => {
    if (document.hidden) setTimeout(resolve, 0);
    else requestAnimationFrame(() => setTimeout(resolve, 0));
  });
}

async function loadRaceScene(targetCars, online = false, spectator = false) {
  const raceId = online ? netrace.raceId : null;
  const current = () => started && cars === targetCars && (!online || (netrace.active && netrace.raceId === raceId));
  preparingGrid = true;
  lastLitCount = 0;
  audio.silenceAudio();
  audio.prepareCarAudio(targetCars);
  let lastPct = -1;
  let ready = false;
  function progress(pct, label) {
    if (!current() || spectator || pct === lastPct) return;
    lastPct = pct;
    if (!online) updateSingleProgress(pct / 100, label);
    else if (conn.isOpen()) conn.send({ t: "load_progress", raceId, progress: pct });
  }
  if (spectator) hideRaceLoading();
  else if (online) showMultiLoading("正在准备比赛", "所有车手就绪后统一发车");
  else showSingleLoading("正在准备比赛", currentTrack.name);
  progress(5, "准备赛车和赛道…");
  try {
    const [backend] = await Promise.all([loadGraphics(), afterPaint()]);
    if (!current()) return;
    const models = backend.preloadCars(targetCars, p => progress(10 + Math.round(p * 55), "加载赛车模型…"),
      { requireModels: online && !spectator });
    ensureGraphics(backend);
    // 中途观赛直接跟随服务器。大车模在后台替换占位车，不阻塞在线模拟。
    if (spectator) {
      models.catch(err => console.warn("[main] spectate preload:", err));
      return;
    }
    await models;
    if (!current()) return;
    progress(75, "准备赛道光影和赛车材质…");
    if (!online) targetCars.forEach((car, i) => {
      if (isAIDriven(i)) prepareDriverPlan(car);
    });
    await afterPaint();
    if (!current()) return;
    await graphics.prepareGrid3D(targetCars, focusIndex, current);
    ready = true;
  } catch (err) {
    console.error("[main] 比赛场景准备失败", err);
    if (current() && online && !spectator) {
      showLoadError(() => loadRaceScene(targetCars, true));
    } else if (!graphics && current()) {
      hideRaceLoading();
      backToMainMenu();
      showMsg("无法加载 3D 场景", "请刷新后重试", 4000);
    }
  } finally {
    if (cars === targetCars) {
      preparingGrid = online && !spectator && current() && !ready;
      if (!current()) hideRaceLoading();
      else if (!spectator && (ready || !online)) {
        progress(100, "准备就绪");
        if (!online) {
          hideRaceLoading();
          startRaceCountdown();
        }
      }
    }
  }
}

function reset() {
  if (!started || resultsShown) return;   // 开局选择阶段 / 结算大屏展示中不响应 R 重开
  if (mode === "onlinerace") return;      // 在线对战物理在服务器，R 不做本地重开
  hideResults();
  setupCars();
  resetRace();
  switchFocusCar(playerIndex);
  loadRaceScene(cars);
  fx.clearEffects();
  hideMsg(true);
  finishAt = 0;
  firstFinishAt = 0;
  resetSimClock(0);
  winner = null;
}

// 【3D】后备分辨率由画质档位/动态缩放决定（renderQuality 复用），CSS 尺寸始终铺满窗口
function updateQualityInfo() {
  if (!qualityInfoEl) qualityInfoEl = document.getElementById("qualityInfo");
  if (qualityInfoEl) qualityInfoEl.textContent = getQualityInfo();
}

function resize() {
  const r = canvas.getBoundingClientRect();
  noteViewport(r.width, r.height);
  const { w, h } = computeBackingSize(r.width, r.height, window.devicePixelRatio || 1);
  graphics?.resize3D(w, h);
  updateQualityInfo();
}
window.addEventListener("resize", resize);

onQualityChange(() => {
  graphics?.applyQuality3D(getQualityMode());
  resize();
  updateQualityInfo();
  const qs = document.getElementById("qualitySelect");
  if (qs) qs.value = getQualityMode();
});

let isModalOpen = false;
// 在线退出确认：比赛不冻结，自车临时交给自动驾驶（取消后归还键盘）
let onlineQuitConfirmOpen = false;
let quitConfirmAutoTakeover = false;

// 用真实弹窗状态重算冻结标记：避免某个弹窗还开着、比赛却已经放行的漏洞
export function syncModalOpen() {
  const hasModal = ["startModal", "trackModal", "resultsModal", "confirmModal", "autopilotModal", "nickModal", "shareModal"]
    .some(id => document.getElementById(id)?.classList.contains("open"));
  const hasTune = Boolean(document.getElementById("tunePanel")?.classList.contains("open"));
  const hasOverlay = Boolean(document.getElementById("raceLoadingOverlay") && !document.getElementById("raceLoadingOverlay").classList.contains("hidden"));
  isModalOpen = hasModal || hasTune || hasOverlay;
  return isModalOpen;
}

// 弹窗由各模块自行开合时（如自动驾驶设置），通过事件把冻结状态同步给主循环
window.addEventListener("modalchange", () => syncModalOpen());

function updateTrackUI() {
  const pillFlag = document.getElementById("pillFlag");
  const pillName = document.getElementById("pillName");
  const pillLen = document.getElementById("pillLen");
  const pillSession = document.getElementById("pillSession");
  if (pillFlag) pillFlag.textContent = currentTrack.flag;
  if (pillName) pillName.textContent = currentTrack.name;
  if (pillLen) pillLen.textContent = (currentTrack.length / 1000).toFixed(2) + "km";
  if (pillSession) {
    pillSession.textContent = mode === "onlinerace" ? (netSpectating ? "WATCH" : "ONLINE")
      : mode === "spectate" ? "AI GP"
        : mode === "vs" ? "GRAND PRIX"
          : mode === "solo" ? "TIME ATTACK" : "PRACTICE";
  }

  document.title = "SPEED 3D · 极速飞车";
}

// 圈数选择 chips（0 = 跟随各赛道推荐圈数）
function renderLapChips() {
  const wrap = document.getElementById("lapChips");
  if (!wrap) return;
  wrap.innerHTML = LAP_CHOICES.map(n => `
    <button class="online-chip ${RACE_LAPS === n ? "active" : ""}" data-laps="${n}">
      ${n === 0 ? "赛道默认" : n + " 圈"}
    </button>`).join("");
  const hint = document.getElementById("lapsHint");
  if (hint) {
    hint.textContent = RACE_LAPS
      ? `当前所有赛道均按 ${RACE_LAPS} 圈比赛`
      : "未选择时按各赛道推荐圈数（3-4 圈）";
  }
  updateTrackStartSummary();
}

// 底部开始栏：显示即将开跑的赛车 / 赛道 / 圈数 / 长度
function updateTrackStartSummary() {
  const el = document.getElementById("trackStartSummary");
  if (!el) return;
  const t = getTrack(pendingTrackId || currentTrackId);
  if (!t) return;
  const laps = effectiveLaps(t.laps);
  const cfg = AI_CONFIGS.find(c => c.id === playerCarId);
  const carText = cfg ? ` · 🚗 <b>${cfg.team} ${cfg.model}</b>` : "";
  el.innerHTML = `即将开跑：<b>${t.flag} ${t.name}</b> · <em>${laps} 圈</em> · ${(t.length / 1000).toFixed(2)} km${carText}`;
}

function onLapChipClick(e) {
  const chip = e.target.closest("[data-laps]");
  if (!chip) return;
  setRaceLaps(chip.getAttribute("data-laps"));
  renderLapChips();
  if (started && mode !== "onlinerace") reset();
}

let pendingTrackId = null;

function renderTrackCards() {
  const grid = document.getElementById("trackCardsGrid");
  if (!grid) return;
  const activeId = pendingTrackId || currentTrackId;
  grid.innerHTML = TRACKS.map(t => {
    const isCur = t.id === activeId;
    return `
      <div class="track-card ${isCur ? 'active' : ''}" data-track-id="${t.id}">
        ${isCur ? '<div class="active-badge">✓ SELECTED</div>' : ''}
        <div class="track-card-top">
          <span class="track-card-flag">${t.flag}</span>
          <span class="track-card-len">${(t.length / 1000).toFixed(2)} km · ${t.turns} 弯</span>
        </div>
        <img class="track-mini" src="${trackThumbUrl(t.id)}" alt="${t.name} 赛道图">
        <div class="track-card-title">${t.name}</div>
        <div class="track-card-en">${t.nameEn}</div>
        <div class="track-card-tag">${t.tag}</div>
        <p class="track-card-desc">${t.desc}</p>
      </div>
    `;
  }).join("");
  renderLapChips();
}

// 仅用于比赛中途切换赛道，赛前选择由备赛房间处理。
export function openTrackModal() {
  const modal = document.getElementById("trackModal");
  if (!modal) return;
  pendingTrackId = currentTrackId;
  renderTrackCards();
  modal.classList.add("open");
  isModalOpen = true;
}

export function closeTrackModal() {
  const modal = document.getElementById("trackModal");
  if (modal) {
    modal.classList.remove("open");
    syncModalOpen();
  }
}

// 赛道贴图与小地图都是按"当前赛道上下文"预渲染的快照：
// 任何改变当前赛道的路径（选赛道 / 在线开赛 / 练习房）都必须调这里，
// 否则物理已经跑到新赛道，画面还停在上一张，车会在旧赛道上"越野"。
// 【3D】赛道网格由 renderer.js 里的 onTrackChange 监听自动重建，这里只需刷新小地图。
let visualTrackId = currentTrackId;
function rebuildTrackVisuals() {
  if (visualTrackId === currentTrackId) return;
  visualTrackId = currentTrackId;
  pendingTrackId = currentTrackId;
  initMinimap();
  if (canUseTrackside() && liveStations.current) liveStations.show(true);
}

export function applyTrack(trackId) {
  switchTrack(trackId || currentTrackId);
  pendingTrackId = currentTrackId;

  updateTrackUI();
  rebuildTrackVisuals();
  renderTrackCards();
  // 先关闭面板再重开比赛：避免面板还开着时后台已经开始倒计时/跑圈
  closeTrackModal();
  reset();
}

function initTrackSelector() {
  pendingTrackId = currentTrackId;
  updateTrackUI();

  const pill = document.getElementById("trackSwitcherPill");
  if (pill) pill.addEventListener("click", () => openTrackModal());

  const closeBtn = document.getElementById("closeTrackModal");
  if (closeBtn) closeBtn.addEventListener("click", closeTrackModal);

  const modal = document.getElementById("trackModal");
  if (modal) {
    modal.addEventListener("click", (e) => {
      if (e.target === modal) closeTrackModal();
    });
  }

  // 点击卡片仅高亮切换，绝不直接开赛
  const grid = document.getElementById("trackCardsGrid");
  if (grid) {
    grid.addEventListener("click", (e) => {
      const card = e.target.closest(".track-card");
      if (card) {
        const tid = card.getAttribute("data-track-id");
        if (tid) {
          pendingTrackId = tid;
          renderTrackCards();
        }
      }
    });
  }

  // 必须手动点击开始比赛按钮才应用并开跑
  const startBtn = document.getElementById("trackStartBtn");
  if (startBtn) {
    startBtn.addEventListener("click", () => {
      applyTrack(pendingTrackId || currentTrackId);
    });
  }

  const lapChips = document.getElementById("lapChips");
  if (lapChips) lapChips.addEventListener("click", onLapChipClick);

}

// 键盘按键：T/t 切换赛道面板，Esc 关闭面板，1~4 或 Tab 切换跟随赛车
window.addEventListener("keydown", (e) => {
  if (resultsShown || replays.active) return;
  // 正在输入（聊天 / 昵称 / 分享链接 / 算法代码）：一个快捷键都不要响应
  const typingTag = (e.target && e.target.tagName) || "";
  if (typingTag === "INPUT" || typingTag === "TEXTAREA" || e.target?.isContentEditable) return;
  if (typingTag === "SELECT" && !(e.key === "Escape" && e.target.closest("#startModal"))
    && !(e.target.id === "liveStation" && /^(q|e|v|Escape)$/i.test(e.key))) return;
  // 昵称 / 分享弹窗：Esc 关闭，其他键屏蔽
  if (document.getElementById("nickModal")?.classList.contains("open")) {
    if (e.key === "Escape") { e.preventDefault(); closeNickModal(); }
    return;
  }
  if (document.getElementById("shareModal")?.classList.contains("open")) {
    if (e.key === "Escape") { e.preventDefault(); closeShareModal(); }
    return;
  }
  const startModalOpen = document.getElementById("startModal")?.classList.contains("open");
  if (startModalOpen) {
    if (document.querySelector(".race-picker[open], .starting-grid[open], #autopilotModal.open")) return;
    if (e.key === "Escape" && currentStep() !== "mode") {
      e.preventDefault();
      handleMenuBack(currentStep());
    } else if (e.key === "Enter" && !e.repeat && currentStep() === "room"
      && (e.target === document.body || e.target.id === "startModal")) {
      e.preventDefault();
      document.getElementById("lobbyRaceStartBtn")?.click();
    }
    return;
  }
  // 赛道弹窗内按 Enter 等同点击"开始比赛"（必须先确认才发车）
  if (e.key === "Enter" && document.getElementById("trackModal")?.classList.contains("open")) {
    e.preventDefault();
    document.getElementById("trackStartBtn")?.click();
    return;
  }
  // Enter：冲出赛道后一键复位回赛道中心线（与「↩ 复位赛道」按钮同一条路径）
  if (e.key === "Enter" && !isModalOpen && recoverToTrack()) {
    e.preventDefault();
    return;
  }
  // B：快捷开关自动驾驶（弹窗打开、焦点在输入框/代码框里时不触发）
  if ((e.key === "b" || e.key === "B") && !isModalOpen) {
    const tag = (e.target && e.target.tagName) || "";
    if (tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
      e.preventDefault();
      toggleAutopilotQuick();
      return;
    }
  }
  if (e.key === "t" || e.key === "T") {
    e.preventDefault();
    // 在线对战：赛道由房间统一决定，客户端不提供切换入口（否则本地赛道会和服务端错位）
    if (mode === "onlinerace" || mode === "training") return;
    if (isModalOpen) closeTrackModal();
    else openTrackModal();
    return;
  }
  if (e.key === "Escape") {
    if (document.getElementById("confirmModal")?.classList.contains("open")) {
      e.preventDefault();
      closeConfirmModal();
      return;
    }
    if (isModalOpen) {
      e.preventDefault();
      closeTrackModal();
      return;
    }
    if (mode === "onlinerace") {
      e.preventDefault();
      if (isSpectating()) stopSpectating();   // 观赛：直接退出观赛，不涉及认输
      else openOnlineQuitConfirm();
      return;
    }
    if (started) {
      e.preventDefault();
      exitRaceFlow();
      return;
    }
  }
  if ((e.key === "+" || e.key === "=") && mode !== "onlinerace") {
    cycleSpeed(1);
    return;
  }
  if (e.key === "-" && mode !== "onlinerace") {
    cycleSpeed(-1);
    return;
  }
  // 观赛的 V 循环比驾驶多一档场边固定机位。
  if ((e.key === "v" || e.key === "V") && !isModalOpen) {
    e.preventDefault();
    if (!e.repeat) cycleCameraWithToast(false);
    return;
  }
  // Q / E：跟车按住左右看，场边每次按下只换一台。
  if (!isModalOpen && /^[qe]$/i.test(e.key) && !e.altKey && !e.ctrlKey && !e.metaKey) {
    e.preventDefault();
    if (!e.repeat) setLookDirectionUi(e.key.toLowerCase() === "q" ? "left" : "right", true);
    return;
  }
  // 换视角：对战/观战/在线都支持（在线换走会自动开自动驾驶，见 switchFocusCar）
  // 数字键只覆盖 1-9（再多由 Tab / 点击计时塔切换），这里必须按数值比较，
  // 字符串比较在 cars.length >= 10 时会漏掉 5-9（"9" <= "12" 为 false）。
  if (mode === "vs" || mode === "spectate" || mode === "onlinerace") {
    const numKey = Number(e.key);
    if (Number.isInteger(numKey) && numKey >= 1 && numKey <= 9 && numKey <= cars.length) {
      switchFocusCar(numKey - 1);
    } else if (e.key === "Tab") {
      e.preventDefault();
      switchFocusCar((focusIndex + 1) % cars.length);
    }
  }
});

// 无渲染快进用的空特效桩：不产生刹车痕/扬尘，避免快进时刷爆粒子池
const FX_SILENT = { addSkid() {}, addDust() {}, clearEffects() {} };

// 单人局（场上只有自己一个真人：单人计时 / 与 AI 对战）自己冲线后，
// 剩余 AI 直接无渲染快进到全部完赛 —— 不再一帧一帧实时期待 AI 跑完剩下的圈。
function simulateRemainingToEnd(maxSimMs = 300000) {
  const dt = 1 / 30;
  const maxSteps = Math.ceil((maxSimMs / 1000) / dt);
  for (let s = 0; s < maxSteps; s++) {
    activeCars.length = 0;
    for (const c of cars) if (!c.finished) activeCars.push(c);
    if (activeCars.length === 0) break;
    advanceSimClock(dt * 1000);
    updateSlipstreams(activeCars, dt);
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i];
      if (car.finished) continue;        // 自己的车已冲线，成绩锁定不再推进
      driveAI(car, aiInputs[i], dt, activeCars);
      stepCar(car, dt, aiInputs[i], FX_SILENT);
      updateCarLap(car, simClock);
    }
    if (race.state === "racing") resolveCarCollisions(cars);
  }
  // 兜底：极少数卡死/出界的车保持未完赛，结算里按里程排在后段
}

// 提示音和赛道龙门架共用同一份灯组状态。
let lastLitCount = 0;
function updateStartBeeps() {
  const lit = race.state === "countdown" ? race.lights : 0;
  if (lit > lastLitCount) audio.beep(620 + lit * 46, 0.1);
  lastLitCount = lit;
}

function update(dt, finalStep = true, simNowMs = 0) {
  if (!started) {
    audio.updateAudio(null, null, dt, false);
    return;
  }
  // 单机/对战 AI：弹窗或模型加载遮罩打开时暂停本地模拟；
  // 在线对战（onlinerace）服务端实时推进，绝不能因本地遮罩/弹窗冻结 updateNetRace，否则快照与状态同步会锁死
  if (isModalOpen && !onlineQuitConfirmOpen && mode !== "onlinerace") return;

  // 比赛时钟与物理同源推进：倍速快进时圈速/总时也按模拟时间计算
  advanceSimClock(dt * 1000);

  // ---- 在线竞速（幽灵模式）：自车本地物理，远端车幽灵插值 ----
  if (mode === "onlinerace") {
    // 先处理服务端快照，再根据本帧的灯组状态播放提示音。
    const wasCountdown = race.state === "countdown";
    const netCtrl = (isModalOpen && !onlineQuitConfirmOpen) ? NO_INPUT : input;
    const ev = updateNetRace(dt, netCtrl, simNowMs || performance.now(), fx, finalStep);
    if (recorder && race.state === "racing") recorder.sample(dt);
    if (!preparingGrid && race.state !== "loading") hideRaceLoading();
    updateStartBeeps();
    if (wasCountdown && race.state !== "countdown") {
      audio.beep(1200, 0.35, 0.2);
    }
    if (ev === "lap") {
      const me = cars.find(c => c.isPlayer);
      showMsg("LAP " + Math.min(me.lap, effectiveLaps(currentTrack?.laps)) + "/" + effectiveLaps(currentTrack?.laps), me.shortName, 1100);
      audio.lapSound();
    } else if (ev === "finish") {
      const me = cars.find(c => c.isPlayer);
      showMsg("FINISH!", "总时间 " + fmt(me.total) + " · 最快圈 " + fmt(me.best), 0);
      audio.finishSound();
    }

    // 服务器权威排名 → 结算大屏（在线也先展示完整成绩，30 秒后自动回房间）
    if (netrace.results && !resultsShown) {
      showResults();
    }
    return;
  }

  if (race.state === "countdown") {
    const r = tickCountdown(dt);
    updateStartBeeps();
    if (r === "go") {
      // 灯灭即发车：只给声音提示，不弹 "GO!" 字样
      audio.beep(1200, 0.35, 0.2);
      audio.startSound();
      // 圈速与总时从灯灭起算：否则第 1 圈会把发车灯时间计入（服务端同理）
      for (const c of cars) { c.raceStart = simClock; c.lapStart = simClock; }
      if (mode === "vs") {
        recorder = createRecorder(cars, currentTrackId, effectiveLaps(currentTrack?.laps));
        recorder.sample(0);
      }
    }
    return;
  }

  // 自动驾驶：把算法挂到玩家车上（单人 / 对战 AI 均生效）
  syncPlayerAutopilot();

  // 未完赛车辆（AI 感知用）：完赛车已经幽灵化，不再作为避让/跟车目标
  activeCars.length = 0;
  for (const c of cars) if (!c.finished) activeCars.push(c);
  if (race.state === "racing") updateSlipstreams(cars, dt);

  // 更新所有赛车的物理与 AI 决策
  for (let i = 0; i < cars.length; i++) {
    const car = cars[i];
    const aiDriven = isAIDriven(i);
    if (aiDriven) driveAI(car, aiInputs[i], dt, activeCars);

    const ctrl = aiDriven ? aiInputs[i] : input;

    // 已完赛的车辆平滑降速到随机巡航速度（60~100km/h，不再停车）；AI 车沿用其转向与弯前刹车
    let effCtrl = ctrl;
    if (car.finished) effCtrl = finishedCarInput(car, aiDriven ? aiInputs[i] : null);
    else if (race.state !== "racing") effCtrl = NO_INPUT;

    stepCar(car, dt, effCtrl, fx);

    const ev = updateCarLap(car, simClock);
    if (i === focusIndex && ev === "lap") {
      if (car.training) showMsg("第 " + (car.lap - 1) + " 圈 · " + fmt(car.last), "最快圈 " + fmt(car.best), 1100);
      else showMsg("LAP " + car.lap + "/" + effectiveLaps(currentTrack?.laps), car.shortName, 1100);
      audio.lapSound();
    }
  }

  // 冠军判定：全场首位冲线者，与当前观察视角无关
  // （同一帧有多车冲线时取总用时最短者，避免按数组顺序误判）
  if (!winner) {
    for (const c of cars) {
      if (c.finished && (!winner || (c.total || 0) < (winner.total || 0))) winner = c;
    }
    if (winner) {
      showMsg(winner.training ? "练习完成" : "WINNER: " + winner.shortName, "总时间 " + fmt(winner.total) + " · 最快圈 " + fmt(winner.best), 0);
      audio.finishSound();
    }
  }

  // 物理碰撞分离：防止多车重叠穿模与挤卡
  if (race.state === "racing") {
    resolveCarCollisions(cars, fx);
  }

  // 单人局：自己冲线后直接把剩余 AI 无渲染快进到终局，立刻出成绩
  // （观战模式除外——那是全 AI 表演赛，要一直看着跑）
  const myCar = cars[playerIndex];
  // 大奖赛录到玩家冲线的物理步，跳过后台推算 AI 名次和等候结算的时间。
  if (mode === "vs" && !finishAt) recorder?.sample(dt, myCar.finished);
  if (!finishAt && mode !== "spectate" && myCar && myCar.finished && !cars.every(c => c.finished)) {
    simulateRemainingToEnd();
    // 快进跑完后重新判定冠军（可能有人比你先冲线）
    winner = null;
    for (const c of cars) {
      if (c.finished && (!winner || (c.total || 0) < (winner.total || 0))) winner = c;
    }
    finishAt = performance.now() - 3000;   // 让本帧末尾立刻弹出结算大屏
  }

  // 检查是否全员完赛；未完赛时用超时兜底，避免一辆车卡死导致永远不结算。
  // vs 模式：AI 先冲线不能结束比赛 —— 玩家自己的车还没冲线时，20s 掉队兜底与
  // 硬上限一律不生效，必须等玩家完赛（玩家冲线后由上面的快进把剩余 AI 跑完）。
  const allFinished = cars.every(c => c.finished);
  const waitPlayerFinish = (mode === "vs" || mode === "training") && myCar && !myCar.finished;
  if (allFinished && !finishAt) {
    finishAt = performance.now();
  } else if (!finishAt && !waitPlayerFinish) {
    if (!firstFinishAt && cars.some(c => c.finished)) firstFinishAt = simClock;
    const stalled = firstFinishAt && simClock - firstFinishAt > STALL_FINISH_MS;
    const tooLong = simClock > raceHardLimitMs();
    if (stalled || tooLong) finishAt = performance.now();   // 未完赛车按里程排名
  }

  // 全员完赛片刻后弹出结算大屏（排名 / 用时 / 最快圈 / 差距）
  if (finishAt && !resultsShown && performance.now() - finishAt > 2600) {
    showResults();
  }
}

// 分段耗时统计（__gp.perf.sections）：指数平滑的每帧平均毫秒。
const secAvg = { render3D: 0, minimap: 0, update: 0, hud: 0 };
function markSection(key, ms) {
  // alpha 0.08 ≈ 最近 12 帧的滑动平均，既稳又能跟上场景变化
  secAvg[key] = secAvg[key] ? secAvg[key] * 0.92 + ms * 0.08 : ms;
}

function draw(viewDt, station) {
  if (!graphics || preparingGrid) return;
  // 【3D】车辆网格同步 + 追尾镜头 + 刹车痕/尘土 + 场景渲染，一次调用完成
  const start = performance.now();
  graphics.render3D(cars, focusIndex, lastVisualDt > 0 ? lastVisualDt : 1 / 60, {
    viewDt,
    trackside: station,
    showAILine: showAILine && mode !== "training",
    aiTarget: aiInputs[focusIndex],
  });

  // 小地图仍是 2D DOM 画布（左上角仪表）
  const tMini0 = performance.now();
  markSection("render3D", tMini0 - start);
  if (station) liveStations.draw(cars, focusIndex, tMini0);
  else drawMinimap(cars, focusIndex);
  markSection("minimap", performance.now() - tMini0);
}

// ================= 开局流程：竞速大厅 → 备赛房间 =================
// 面板显隐 / 卡片渲染已抽到 src/ui/menuPanels.js，这里只保留游戏状态与跳转规则

// 第一步：选择玩法模式（单人 / 与 AI 对战 / 在线）
function selectMode(m) {
  // 比赛中直接切模式 = 放弃当前比赛（在线会认输并退出房间）
  if (started) {
    forfeitNetRace();
    stopNetRace();
    leaveOnlineRoom();
    started = false;
    finishAt = 0;
    winner = null;
    hideResults();
    hideMsg(true);
  }
  if (m === "online") {
    mode = "online";
    try { setHashRoute("#/online"); } catch (e) {}
    showOnlineStep();
    openStartModal();
    isModalOpen = true;
    showOnlineUI();
    showChat(true);              // 连上服务器后才真正显示；大厅里只能发全局
    setChatRoom(isInRoom());
    return;
  }
  mode = m;
  onlinePractice = false;
  try { setHashRoute("#/" + m); } catch (e) {}
  showChat(false);               // 单机 / 对战 AI：不显示在线聊天
  showRaceRoom(m);
  // 进房后仅预取渲染代码，按发车时选定的车型加载资源。
  loadGraphics().catch(err => console.warn("[main] renderer preload:", err));
  openStartModal();
  isModalOpen = true;
}

// 返回主菜单（根步骤）。从在线流程返回时，先主动退出房间并终止进行中的在线比赛，
// 否则服务端仍把你留在房间里，房主一开赛客户端会被直接拽进对局。
function backToModeStep() {
  if (onlineQuitConfirmOpen) closeConfirmModal();   // 归还临时自动驾驶
  leaveOnlineSession();
  showChat(false);              // 离开在线流程：收起聊天面板
  setChatRoom(false);
  mode = null;
  releaseFocusAutopilot(true);   // 离开对局：把"换视角临时接管"的自动驾驶还回去
  onlinePractice = false;
  started = false;
  resultsShown = false;
  finishAt = 0;
  winner = null;
  hideMsg(true);
  try { setHashRoute("#/menu"); } catch (e) {}
  updateTopControls();
  hideOnlineUI();
  showModeStep();
  openStartModal();
  isModalOpen = true;
}

// 只在发车时一次提交房间配置。浏览车库和赛道不会切换物理场景。
function startRoomRace({ carId, trackId, laps, grid }) {
  playerCarId = carId;
  prixGrid = grid;
  if (mode !== "training") setRaceLaps(laps);
  if (trackId && trackId !== currentTrackId) {
    switchTrack(trackId);
    rebuildTrackVisuals();
  }
  closeStartModal();
  isModalOpen = false;
  startGame();
}

// 统一左上角逐级返回状态机：所有界面点击「‹ 返回」或按 Esc 都走同一套逐级回退规则
function handleMenuBack(fromStep) {
  if (fromStep === "online") {
    // 若当前在联机房间或单人练习房，先退回联机大厅；已在联机大厅/连接页才退回主菜单
    if (handleOnlineBack()) return;
    backToMainMenu();
    return;
  }
  backToMainMenu();
}

function startGame() {
  audio.prepareAudio();
  started = true;
  resultsShown = false;
  isModalOpen = false;
  offTrackWarnEl?.classList.add("hidden");
  recoverTrackBtn?.classList.add("hidden");
  resetSimClock(0);
  firstFinishAt = 0;
  setTunerEnabled(mode !== "onlinerace");
  initHud(!singlePlayer(), switchFocusCar);
  document.querySelector("#stats .panel-header small").textContent = mode === "training" ? "ASTRA" : "TIME ATTACK";
  setupCars();
  resetRace();
  switchFocusCar(playerIndex);
  fx.clearEffects();
  hideMsg(true);
  finishAt = 0;
  winner = null;
  updateTrackUI();
  updateHelpText();
  updateTopControls();   // 从在线对局切回单机/对战时，把联机里隐藏的控件恢复回来
  loadRaceScene(cars);
}


// ================= 控制面板顶栏与退出管理 =================
function updateTopControls() {
  syncCameraChoices();
  const reopenBtn = document.getElementById("reopenStartBtn");
  const online = mode === "onlinerace";
  if (reopenBtn) {
    const watching = isSpectating() || mode === "spectate";
    reopenBtn.querySelector("span").textContent = mode === "training" ? "退出练习" : watching ? "退出观赛" : "退出比赛";
    reopenBtn.title = isSpectating() ? "退出观赛并返回房间"
      : online ? "退出在线比赛（多人对战将判定为认输，返回房间）"
      : watching ? "退出观赛并返回主菜单" : "退出比赛并返回上一层";
  }

  // 联机专属裁剪：这些入口在在线对战里要么无效、要么有害，直接不出现
  //  · 赛道切换胶囊：赛道由房间统一决定，点了会把本地赛道改掉，和服务器全盘错位
  //  · 比赛倍速：本地快进对服务器实时比赛无效（快捷键 +/- 也已屏蔽）
  //  · AI 探测线：调试用的 AI 前瞻引线，联机里属于额外信息
  for (const id of ["trackSwitcherPill", "speedRow", "aiLineRow"]) {
    document.getElementById(id)?.classList.toggle("hidden", online || (mode === "training" && id !== "speedRow"));
  }

  // 全 AI 观战 / 在线观赛都没有"自己的车可交给算法"，这个开关没有意义
  document.getElementById("autopilotPill")?.classList.toggle("hidden", mode === "spectate" || isSpectating() || manualRace());
}

function openConfirmModal(title, desc, onConfirm) {
  const modal = document.getElementById("confirmModal");
  if (!modal) return;
  const titleEl = document.getElementById("confirmTitle");
  const descEl = document.getElementById("confirmDesc");
  const okBtn = document.getElementById("confirmOkBtn");
  if (titleEl && title) titleEl.textContent = title;
  if (descEl && desc) descEl.textContent = desc;

  const handleOk = () => {
    closeConfirmModal();
    onConfirm?.();
    okBtn.removeEventListener("click", handleOk);
  };
  okBtn.onclick = handleOk;

  modal.classList.add("open");
  isModalOpen = true;
}

// 在线对战退出确认：不冻结比赛，先把自车交给自动驾驶。
// 玩家取消则收回自动驾驶，确认则带着算法继续跑完退出前的最后一小段（服务端判负）。
function openOnlineQuitConfirm() {
  if (race.state === "loading") {
    openConfirmModal("退出本局", "退出会判定为退赛，其他车手就绪后即可发车。确认返回房间吗？", quitOnlineRaceWithSurrender);
    return;
  }
  if (!manualRace() && !isAutopilotOn()) {
    quitConfirmAutoTakeover = true;
    toggleAutopilot(true, { persist: false });
  }
  onlineQuitConfirmOpen = true;
  openConfirmModal(
    "确认退出比赛",
    manualRace() ? "本场仅限手动驾驶，确认期间比赛继续，车辆不会自动接管。确认认输并返回房间吗？" : "比赛仍在继续，你的赛车已暂时交给自动驾驶。多人对战中途退出将被判定为认输 (Surrender)。确认退出并返回房间吗？",
    quitOnlineRaceWithSurrender
  );
}

function closeConfirmModal() {
  const modal = document.getElementById("confirmModal");
  if (modal) modal.classList.remove("open");
  if (onlineQuitConfirmOpen) {
    onlineQuitConfirmOpen = false;
    if (quitConfirmAutoTakeover) {
      quitConfirmAutoTakeover = false;
      toggleAutopilot(false, { persist: false });
    }
  }
  syncModalOpen();
}

// ================= 昵称弹窗（邀请链接进来、本机还没存过昵称时） =================
let nickConfirmCb = null;

function openNickModal(onConfirm) {
  const modal = document.getElementById("nickModal");
  if (!modal) return;
  const input = document.getElementById("nickModalInput");
  const hint = document.getElementById("nickModalHint");
  if (hint) hint.textContent = "";
  if (input) input.value = "";
  nickConfirmCb = onConfirm || null;
  modal.classList.add("open");
  isModalOpen = true;
  setTimeout(() => input?.focus(), 60);
}

function closeNickModal() {
  document.getElementById("nickModal")?.classList.remove("open");
  nickConfirmCb = null;
  syncModalOpen();
}

function confirmNickModal() {
  const input = document.getElementById("nickModalInput");
  const hint = document.getElementById("nickModalHint");
  const name = saveNickname(input?.value || "");
  if (!name) {
    if (hint) hint.textContent = "昵称不能为空（1-12 个字）";
    input?.focus();
    return;
  }
  const fn = nickConfirmCb;
  closeNickModal();
  fn?.(name);
}

// ================= 分享房间（游戏地址明文 + 服务器地址加密） =================
function openShareModal(roomId) {
  const modal = document.getElementById("shareModal");
  if (!modal) return;
  const text = document.getElementById("shareLinkText");
  const hint = document.getElementById("shareHint");
  if (text) text.value = buildShareLink(roomId);
  if (hint) hint.textContent = "游戏地址为明文；服务器地址与房间号已加密";
  modal.classList.add("open");
  isModalOpen = true;
  setTimeout(() => { text?.focus(); text?.select(); }, 60);
}

function closeShareModal() {
  document.getElementById("shareModal")?.classList.remove("open");
  syncModalOpen();
}

async function copyShareLink() {
  const text = document.getElementById("shareLinkText");
  const hint = document.getElementById("shareHint");
  const link = text?.value || "";
  let ok = false;
  try {
    await navigator.clipboard.writeText(link);
    ok = true;
  } catch {
    try { text?.select(); ok = document.execCommand("copy"); } catch { ok = false; }
  }
  if (hint) hint.textContent = ok ? "✅ 已复制，直接发给好友即可" : "⚠️ 自动复制失败，请手动全选复制上面的链接";
}

// ================= 邀请链接：#/join?h=<游戏地址明文>&k=<加密的服务器地址+房间号> =================
// 返回 true 表示本次进入由邀请链接接管（不再走常规 hash 路由）
function runInviteFlow() {
  const invite = readShareInvite();
  if (!invite) return false;
  const payload = decodeShareToken(invite.k);
  if (!payload || !payload.s) {
    pushSystemChat("⚠️ 邀请链接解析失败（可能已过期）");
    return false;
  }

  // 游戏站点不同源 → 先跳到链接里的站点（http 地址是明文），由那边的页面继续解析
  let gameOrigin = "";
  let gameTarget = "";
  try {
    const u = new URL(invite.h || location.origin);
    gameOrigin = u.origin;
    gameTarget = u.origin + u.pathname;
  } catch { /* 地址不合法就按当前站点处理 */ }
  if (gameOrigin && gameOrigin !== location.origin) {
    location.replace(gameTarget + location.hash);
    return true;
  }

  selectMode("online");
  showChat(true);
  setChatRoom(false);

  const join = () => {
    pushSystemChat("正在连接邀请里的服务器…");
    joinSharedRoom({ wsUrl: payload.s, roomId: payload.r });
  };
  // 本机还没昵称：先让玩家填一个，填完再连服务器进房
  if (getSavedNickname()) join();
  else openNickModal(() => join());
  return true;
}

// 只退出"自己这辆车"的在线比赛：停止本地渲染与状态上报，不动服务器上的其他车手。
// 用于房间内点「离开房间」/ 断线重连后看到房间界面等场景：
// 之前这里不处理比赛态，会出现"已经退出房间，但本地比赛还在跑"的情况。
function exitLocalNetRace() {
  if (mode !== "onlinerace") return;
  preparingGrid = false;
  stopNetRace();
  hideRaceLoading();
  hideResults();
  hideMsg(true);
  resetSimClock(0);
  mode = "online";
  netSpectating = false;
  releaseFocusAutopilot(true);
  started = false;
  resultsShown = false;
  finishAt = 0;
  winner = null;
  showChat(true);
  updateTopControls();
}

// 退出观赛画面：通知房间（会播一条"谁离开观赛"），回到房间界面。
// 房间成员身份保留 —— 可以立刻选车 + 就绪，参加下一局。
function stopSpectating() {
  if (!isSpectating()) return;
  if (conn.isOpen()) conn.send({ t: "room_spectate", on: false });
  returnToOnlineRoom();
  showMsg("已退出观赛", "选好赛车并准备就绪，即可参加下一局", 2400);
}

// 回到当前在线房间（比赛结束或主动认输都走这里）：保留房间成员身份，
// 名次与成绩由服务端落库并在大厅榜单刷新。
function returnToOnlineRoom() {
  if (mode !== "onlinerace") return;
  exitLocalNetRace();
  closeConfirmModal();
  try { setHashRoute("#/online"); } catch (e) {}
  showOnlineStep();
  openStartModal();
  showOnlineRoom();
  syncModalOpen();
}

// 主动离开在线流程：终止/认输在线比赛 + 退出房间。
// 必须在切回主菜单前调用，否则服务端仍把你留在房间里，房主一开赛会被拽回对局。
function leaveOnlineSession() {
  recorder = null;
  replays.reset();
  hideRaceLoading();
  forfeitNetRace();   // 内部判断是否在比赛中；服务端同帧判负并移除
  stopNetRace();
  leaveOnlineRoom();  // 不在房间时是空操作
  hideOnlineUI();
}

// 在线比赛退出并判定为认输：只退出本场比赛，保留房间成员身份回到房间，
// 等本场结束后可继续和房友开局（真正离开房间走「离开房间」按钮）。
function quitOnlineRaceWithSurrender() {
  forfeitNetRace();
  returnToOnlineRoom();
  showMsg("已退出比赛", "已认输并返回房间", 2500);
}

function updateHelpText() {
  const help = document.getElementById("helpBody");
  if (!help) return;
  const pedals = "W/J 油门　加按 Shift 轻油门　空格/K 轻刹　S/↓/L 重刹，停稳后长按倒车";
  // 自动驾驶开启时给个明确提示（键盘操作不再作用于你的车）
  const auto = isAutopilotOn() ? "<br>🤖 自动驾驶中：你的赛车由算法驾驶（可在顶栏或按 B 关闭）" : "";
  if (liveStations.current) {
    help.textContent = "左右拖动画面转动镜头 · Q/E 或点击地图换机位 · 计时塔查看车手数据 · V 返回跟车 · Esc 退出观赛";
  } else if (isSpectating()) {
    help.textContent = "实时观赛 · 1-9 / Tab 切换赛车 · V 切换镜头 · 小地图可选固定机位 · Esc 退出观赛";
  } else if (mode === "training") {
    help.innerHTML = "AstraDriver · 青色跟线，黄色收油，红色刹车<br>" + pedals + " · A D 转向 · R 重开 · Esc 返回练习";
  } else if (manualRace()) {
    help.innerHTML = "仅限手动驾驶 · " + pedals + " · ← → / A D 转向 · Q/E 左右看车 · Esc 退出 (认输)";
  } else if (mode === "onlinerace") {
    // 在线：可以换视角，但换走时自己的车会临时交给算法；Esc 是"退出/认输"而不是重选模式
    const focusAuto = focusAutopilot
      ? "<br>🤖 正在看别人的视角：你的车已交给本地算法驾驶（切回自己的车即交还键盘）"
      : (isAutopilotOn() ? "<br>🤖 自动驾驶中：你的赛车由算法驾驶" : "");
    help.innerHTML = "在线竞速 · " + pedals + " · Q/E 左右看车 · 1-7 / Tab 换视角 · B 自动驾驶 · Esc 退出 (认输)" + focusAuto;
  } else if (mode === "solo" && onlinePractice) {
    help.innerHTML = "在线练习 · " + pedals + " · ← → / A D 转向 · Q/E 左右看车 · B 自动驾驶 · T 换赛道 · Enter 复位赛道 · Esc 退出到练习房" + auto;
  } else if (mode === "spectate") {
    help.innerHTML = "AI 锦标赛 · 点击顶部或按 T 选赛道 · 1-7 换视角 · V 切换镜头 · + / - 倍速快进 · R 重开 · Esc 菜单";
  } else if (mode === "vs") {
    help.innerHTML = pedals + " · ← → / A D 转向 · Q/E 左右看车 · 1-9 / Tab 换视角 · V 切换镜头 · B 自动驾驶 · T 选赛道 · Enter 复位赛道 · Esc 返回房间" + auto;
  } else {
    help.innerHTML = pedals + " · ← → / A D 转向 · Q/E 左右看车 · V 切换镜头 · B 自动驾驶 · T 选赛道 · Enter 复位赛道 · Esc 返回房间" + auto;
  }
}

// 复位赛道：冲出赛道（草地 / 缓冲区）且玩家本人在手动驾驶时才可用；在线对战与观战不提供
function canRecoverToTrack() {
  const car = cars[focusIndex];
  return Boolean(car && car.surf >= 2 && started && race.state === "racing" && !resultsShown
    && mode !== "spectate" && mode !== "onlinerace" && !isAIDriven(focusIndex));
}

// 把焦点赛车送回赛道中心线（「↩ 复位赛道」按钮与 Enter 快捷键共用同一条路径）
function recoverToTrack() {
  if (!canRecoverToTrack()) return false;
  const car = cars[focusIndex];
  const near = nearestIndex(car.x, car.y, car.nearIdx);
  const idx = near.i;
  const p = pts[idx];
  const t = tan[idx];
  if (!p || !t) return false;
  car.x = p.x;
  car.y = p.y;
  car.angle = Math.atan2(t.y, t.x);
  car.speed = Math.min(Math.max(car.speed || 0, 0), 14);
  car.steer = 0;
  car.steerCmd = 0;
  car.wheelAngle = 0;
  car.reverseHold = 0;
  car.yawRate = 0;
  car.contactYaw = 0;
  resetAxleGrip(car);
  car.crash = null;
  car.slipAngle = 0;
  car.slideV = 0;
  car.shake = 0;
  car.brakeLock = 0;
  car.lockShake = 0;
  car.skidI = 0;
  car.prevWheels = null;
  car.wheelSlip = null;
  car.throttlePress = 0;
  car.driveUse = 0;
  car.surf = 0;
  car.nearIdx = idx;
  car.trackS = near.s;
  updateRoadProfile(car);
  recoverTrackBtn?.classList.add("hidden");
  offTrackWarnEl?.classList.add("hidden");
  showMsg("↩ 已复位至赛道", "", 900);
  return true;
}

function initStartFlow() {
  // 开局面板（大厅 / 房间 / 在线）的 DOM 与返回按钮由 ui/menuPanels.js 管理
  initMenuPanels({
    onSelectMode: selectMode,
    onStartRace: startRoomRace,
    onSpectate: () => { try { setHashRoute("#/spectate"); } catch (e) {} handleRoute(); },
    onBack: (step) => handleMenuBack(step),
  });

  // 比赛中退出：回到当前模式的上一层（弹窗由各模式分支负责）
  const reopenBtn = document.getElementById("reopenStartBtn");
  if (reopenBtn) reopenBtn.addEventListener("click", exitRaceFlow);

  // 自动驾驶开关（顶栏常驻）：点击或按 B 都走这一条路径
  const autoPill = document.getElementById("autopilotPill");
  if (autoPill) autoPill.addEventListener("click", toggleAutopilotQuick);

  // 冲出跑道一键复位到赛道中心线（仅 off-track 且玩家手动驾驶时可用，Enter 快捷键走同一条路径）
  if (recoverTrackBtn) {
    const doRecover = (e) => {
      e.preventDefault();
      e.stopPropagation();
      recoverToTrack();
    };
    recoverTrackBtn.addEventListener("click", doRecover);
    recoverTrackBtn.addEventListener("touchend", doRecover, { passive: false });
  }

  // 在线模式退出/认输按钮
  document.getElementById("leaveLoadingBtn")?.addEventListener("click", openOnlineQuitConfirm);

  // 确认弹窗关闭与取消
  document.getElementById("closeConfirmModal")?.addEventListener("click", closeConfirmModal);
  document.getElementById("confirmCancelBtn")?.addEventListener("click", closeConfirmModal);

  // 昵称弹窗（邀请链接进入、本机无昵称）
  document.getElementById("nickModalOk")?.addEventListener("click", confirmNickModal);
  const cancelNick = () => {
    closeNickModal();
    pushSystemChat("已取消加入房间：可以手动连接服务器或加入其它房间");
  };
  document.getElementById("nickModalCancel")?.addEventListener("click", cancelNick);
  document.getElementById("nickModalClose")?.addEventListener("click", cancelNick);
  document.getElementById("nickModalInput")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); confirmNickModal(); }
  });

  // 分享弹窗
  document.getElementById("shareCopyBtn")?.addEventListener("click", copyShareLink);
  document.getElementById("shareModalCancel")?.addEventListener("click", closeShareModal);
  document.getElementById("shareModalClose")?.addEventListener("click", closeShareModal);
  document.getElementById("shareModal")?.addEventListener("click", (e) => {
    if (e.target.id === "shareModal") closeShareModal();
  });

  initChatPanel();   // 左下角在线聊天

  initResultsModal();

  initOnlineUI({
    onStartPractice: startOnlinePractice,
    onExit: () => backToMainMenu(),
    onOpenAutopilot: () => openAutopilot(),
    onViewChange: (subView) => setOnlineSubView(subView),
    // 退出房间前：把自己正在跑的比赛彻底停掉（认输/移出由服务端统一处理，其他车友不受影响）
    onBeforeLeaveRoom: exitLocalNetRace,
    // 进 / 出房间：决定聊天面板能不能选「房间」频道
    onRoomState: (inRoom) => setChatRoom(inRoom),
    // 房间里的「🔗 分享房间」
    onShareRoom: (roomId) => openShareModal(roomId),
    // 服务端提示（例如邀请房间已失效）
    onNotice: (title, sub) => showMsg(title, sub, 2600),
    onDisconnected: () => {
      // 在线比赛中掉线：终止比赛退回主菜单
      if (mode === "onlinerace") {
        if (resultsShown) {
          clearOnlineResultsTimer();
          document.getElementById("resultsUpload").textContent = "已断开连接 · 本场回放仍可下载";
          document.getElementById("resultsHomeBtn").textContent = "返回大厅";
          return;
        }
        stopNetRace();
        backToMainMenu();
        showMsg("与服务器断开连接", "本局比赛已终止", 2500);
        return;
      }
      // 单人计时 / 对战 AI 与服务器无关：之前连过在线留下的旧连接掉线时，
      // 不能把"已断开连接"弹到单机赛道上打断比赛
      if (mode === "online") showMsg("与服务器断开连接", "", 2500);
    },
  });

  // 在线即时对战：race_start → 切入 onlinerace 模式。
  // 已经回到主菜单（不在在线流程里）时，直接拒绝，避免被别人的房间拽进对局
  
  conn.on("load_progress", (msg) => {
    if (mode === "onlinerace" && !netSpectating && (msg.raceId == null || msg.raceId === netrace.raceId)) {
      updateMultiProgress(msg.players, conn.session?.sid);
    }
  });

  conn.on("race_countdown", (msg) => {
    if (mode === "onlinerace" && !preparingGrid && (msg.raceId == null || msg.raceId === netrace.raceId)) {
      hideRaceLoading();
    }
  });

  conn.on("race_start", (msg) => {
    if (mode !== "online" && mode !== "onlinerace") {
      if (conn.isOpen()) conn.send({ t: "surrender" });
      return;
    }
    startOnlineRace(msg);
  });
  bindNetRaceHandlers();
}

// ================= 在线即时对战（服务器权威模拟） =================
function startOnlineRace(msg) {
  if (document.getElementById("autopilotModal")?.classList.contains("open")) closeAutopilot();
  hideResults();   // 上一局的结算屏/倒计时不能带进新一局
  hideOnlineUI();
  closeStartModal();
  closeTrackModal();
  isModalOpen = false;
  resultsShown = false;
  onlinePractice = false;
  mode = "onlinerace";
  audio.prepareAudio();
  started = true;
  showChat(true);       // 比赛中聊天面板保留，可切「全局 / 房间」
  setChatRoom(true);
  lastNetSimAt = 0;   // 新一局：重置在线节拍的时间基准

  resetSimClock(0);
  firstFinishAt = 0;
  // 在线成绩由服务器权威判定：客户端不允许改车（调校面板禁用），避免"客户端自己加性能"
  setTunerEnabled(false);

  initHud(true, switchFocusCar);
  // 在线对战的玩家车在本地模拟：自动驾驶算法交给 netrace 驱动
  cars = startNetRace(msg, conn.session?.sid);
  setNetAutopilot(isAutopilotOn(), getAutopilotDriver());
  // 先判定是否为观赛身份（比赛中途进房 / 观赛席）：观赛者绝不弹出"等待所有车手加载完毕"遮罩，
  // 因为场上车手已经在比赛中，3D 车模在后台异步静默预热并热替换即可，0 阻塞直入实时画面！
  netSpectating = msg.spectate === true || !cars.some(c => c.isPlayer);
  recorder = createRecorder(cars, currentTrackId, effectiveLaps(currentTrack?.laps));
  loadRaceScene(cars, true, netSpectating);
  // startNetRace 内部按服务端下发的 trackId 切了赛道上下文（房间里换赛道后可能和上一局不同）：
  // 贴图与小地图必须同步重建，否则这一局画面还停在旧赛道
  rebuildTrackVisuals();
  focusIndex = netSpectating
    ? Math.max(0, cars.findIndex(c => !c.finished))   // 观赛默认看领先/第一台车
    : Math.max(0, cars.findIndex(c => c.isPlayer));
  releaseFocusAutopilot(true);   // 上一局残留的"换视角接管"不能带进新一局
  switchFocusCar(focusIndex);
  fx.clearEffects();
  hideMsg(true);
  finishAt = 0;
  winner = null;
  updateTrackUI();
  updateHelpText();
  if (netSpectating) showMsg("👀 观赛模式", "点排位切换赛车 · 点小地图上方的固定机位观看场边画面", 2600);
  else showMsg("在线对战", manualRace() ? "仅限手动驾驶 · 等待发车" : "即时碰撞 · 等待发车", 1500);
  updateTopControls();
  try { setHashRoute("#/online/race"); } catch (e) {}
}

// 在线单人练习：练习房里已经选好赛道 / 圈数 / 赛车，直接发车；完赛成绩自动上传排行榜
function startOnlinePractice(setup = {}) {
  const trackId = TRACKS.some(t => t.id === setup.trackId) ? setup.trackId : currentTrackId;
  const carId = AI_CONFIGS.some(c => c.id === setup.carId) ? setup.carId : AI_CONFIGS[0].id;
  const laps = Number(setup.laps) || 0;

  hideOnlineUI();
  closeStartModal();
  closeTrackModal();
  onlinePractice = true;
  mode = "solo";
  setRaceLaps(laps);
  if (trackId !== currentTrackId) {
    switchTrack(trackId);
    rebuildTrackVisuals();
  }
  playerCarId = carId;
  showChat(true);
  startGame();   // 开赛设置已在练习房完成
  syncModalOpen();
}

// 在线单人练习结束 / 中途退出：回到练习房（上一层），保留服务器连接
function returnToPracticeRoom() {
  if (mode !== "solo" || !onlinePractice) return;
  hideResults();
  hideMsg(true);
  started = false;
  finishAt = 0;
  winner = null;
  releaseFocusAutopilot(true);
  closeTrackModal();
  resetSimClock(0);
  onlinePractice = false;
  mode = "online";
  try { setHashRoute("#/online"); } catch (e) {}
  showOnlineStep();
  openStartModal();
  showChat(true);
  showOnlinePracticeRoom({ trackId: currentTrackId, laps: RACE_LAPS });
  syncModalOpen();
  updateTopControls();
  updateHelpText();
}

// 应用内路由切换统一 replaceState：不向浏览器历史追加中间页面/步骤，
// 避免系统返回键或手机后台恢复后「返回」退回到旧页面（包括横屏引导页）
function setHashRoute(hash) {
  try {
    if (location.hash === hash) return;
    history.replaceState(null, "", location.pathname + location.search + hash);
  } catch (_) {
    try { location.hash = hash; } catch (__) {}
  }
}

// ================= 规范 Hash 路由调度器 =================
function handleRoute() {
  if (replays.active) replays.reset();
  const hash = (location.hash || "").replace(/^#\/?/, "");
  // 邀请链接形如 #/join?h=..&k=..：query 要剥掉才能取到路由名
  const route = (hash.split("/")[0] || "").split("?")[0];

  if (route === "join") {
    // 运行中把邀请链接粘到地址栏（hashchange）也走同一套解析
    if (!runInviteFlow()) updateTopControls();
    return;
  }

  if (route === "spectate") {
    if (mode !== "spectate" || !started) {
      mode = "spectate";
      playerCarId = null;
      closeStartModal();
      closeTrackModal();
      document.getElementById("resultsModal")?.classList.remove("open");
      isModalOpen = false;
      startGame();
    }
  } else if (route === "solo" || route === "vs" || route === "training") {
    // 已经在对应模式里就不要再打断（否则每次 hash 变化都会重开）
    if (mode !== route) selectMode(route);
  } else if (route === "online") {
    if (mode !== "onlinerace" && mode !== "online") selectMode("online");
  } else if (route === "menu" || !route) {
    // 主菜单是根：无论当前在比赛还是在房间，都允许回来（在线会先退房间/认输）
    if (started || mode === "online" || mode === "onlinerace") backToMainMenu();
    else backToModeStep();
  }
  updateTopControls();
}

window.addEventListener("hashchange", handleRoute);

// 比赛中退出：按当前模式回到上一层，而不是直接跳回主菜单
//  · 在线对战 → 认输确认 → 房间
//  · 在线练习 → 练习房
//  · 单机 / 对战 AI → 备赛房间
//  · 全 AI 观战 → 模式选择（观战没有更上一层的设置界面）
function exitRaceFlow() {
  if (resultsShown) return;
  if (isSpectating()) { stopSpectating(); return; }
  if (mode === "onlinerace") { openOnlineQuitConfirm(); return; }
  if (onlinePractice) { returnToPracticeRoom(); return; }
  if (mode === "spectate") { backToMainMenu(); return; }

  hideResults();
  hideMsg(true);
  offTrackWarnEl?.classList.add("hidden");
  recoverTrackBtn?.classList.add("hidden");
  releaseFocusAutopilot(true);
  closeTrackModal();
  resetSimClock(0);
  finishAt = 0;
  winner = null;
  started = false;
  updateTopControls();
  updateHelpText();
  showRaceRoom(mode, { trackId: currentTrackId, laps: RACE_LAPS });
  openStartModal();
  syncModalOpen();
}

// ================= 结算大屏 =================
// 在线结算：先展示完整成绩，30 秒后自动回房间；也可随时手动返回，
// 不立刻把人踢回房间，把退出时机交给玩家。
const ONLINE_RESULTS_RETURN_MS = 30000;
let onlineResultsTimer = 0;
let onlineReturnAt = 0;

function clearOnlineResultsTimer() {
  if (onlineResultsTimer) { clearInterval(onlineResultsTimer); onlineResultsTimer = 0; }
  onlineReturnAt = 0;
}

function startOnlineResultsTimer() {
  clearOnlineResultsTimer();
  const uploadEl = document.getElementById("resultsUpload");
  const tick = () => {
    const left = Math.max(0, Math.ceil((onlineReturnAt - performance.now()) / 1000));
    if (uploadEl) uploadEl.textContent = `⏱ ${left} 秒后返回房间 · 操作回放可暂停倒计时`;
    if (left <= 0) returnToOnlineRoom();
  };
  onlineReturnAt = performance.now() + ONLINE_RESULTS_RETURN_MS;
  tick();
  onlineResultsTimer = setInterval(tick, 250);
}

function hideResults() {
  recorder = null;
  replays.reset();
  clearOnlineResultsTimer();
  const homeBtn = document.getElementById("resultsHomeBtn");
  if (homeBtn) {
    homeBtn.textContent = mode === "onlinerace" ? "🚪 返回房间"
      : (mode === "solo" && onlinePractice) ? "🎯 返回练习房" : "🏠 返回大厅";
  }
  const modal = document.getElementById("resultsModal");
  if (modal) modal.classList.remove("open");
  resultsShown = false;
  // 在线流程里结算屏关掉后聊天面板恢复（单机不带聊天）
  if (mode === "onlinerace" || mode === "online" || (mode === "solo" && onlinePractice)) showChat(true);
  syncModalOpen();   // 只在没有其他弹窗打开时解除比赛冻结
}

function showResults() {
  const modal = document.getElementById("resultsModal");
  if (!modal) return;
  // 比赛已结束，退出确认失去意义：关掉弹窗并归还临时自动驾驶
  if (onlineQuitConfirmOpen) closeConfirmModal();
  clearOnlineResultsTimer();
  resultsShown = true;
  syncCameraChoices();
  isModalOpen = true;   // 冻结比赛
  syncTouchControlsVisibility(false);  // 后台节拍也能触发结算，此时可能没有下一次 HUD 更新

  const online = mode === "onlinerace";
  const spectating = online && netSpectating;
  const practice = mode === "solo" && onlinePractice;
  const restartBtn = document.getElementById("resultsRestartBtn");
  const homeBtn = document.getElementById("resultsHomeBtn");
  if (restartBtn) restartBtn.classList.toggle("hidden", online);   // 在线不提供"再来一局"
  if (homeBtn) {
    homeBtn.textContent = online ? "🚪 返回房间" : practice ? "🎯 返回练习房" : "🏠 返回大厅";
    homeBtn.classList.toggle("primary", online || practice);   // 在线/练习只剩一个主要动作
  }

  const maxLaps = mode === "training" ? 1 : effectiveLaps(currentTrack?.laps);
  const trackName = `${currentTrack.flag} ${currentTrack.name}`;
  const title = document.getElementById("resultsTitle");
  const desc = document.getElementById("resultsDesc");
  const trackEl = document.getElementById("resultsTrack");
  const table = document.getElementById("resultsTable");

  // 排名规则：完赛车按总用时升序在前；未完赛车按里程排后
  const order = cars
    .map((car, i) => ({ car, i }))
    .sort((a, b) => {
      const af = a.car.finished ? 1 : 0, bf = b.car.finished ? 1 : 0;
      if (af !== bf) return bf - af;
      if (af) return (a.car.total || 0) - (b.car.total || 0);
      return (b.car.raceDist || 0) - (a.car.raceDist || 0);
    });

  const champ = order[0]?.car;
  if (title) {
    title.textContent = mode === "training" ? "🏁 练习完成" : mode === "solo"
      ? "🏁 计时结束"
      : `🏁 ${champ ? driverLabel(champ) : ""} 夺得冠军`;
  }
  if (desc) {
    const finishedCount = cars.filter(c => c.finished && !c.retired).length;
    desc.textContent = `${trackName} · ${maxLaps} 圈 · ${finishedCount}/${cars.length} 台完赛`;
  }
  if (trackEl) trackEl.textContent = trackName;

  // 全场最快圈（紫色高亮）
  let overallBest = Infinity;
  for (const c of cars) {
    if (c.best && c.best < overallBest) overallBest = c.best;
  }

  let prevTotal = null;
  const rowsHtml = order.map((item, rank) => {
    const c = item.car;
    const isPlayer = !!c.isPlayer;
    const code = driverCode(c) || carNumberLabel(c);
    // 一号车 / 二号车标（vs 模式同队双车才有 seat，观战 / 在线为 0）
    const seatTag = c.seat === 1 ? '<i class="rr-seat">1号</i>'
      : c.seat === 2 ? '<i class="rr-seat second">2号</i>' : "";
    const totalText = c.retired
      ? `<span class="rr-out">退赛</span>`
      : c.finished ? fmt(c.total) : `<span class="rr-out">未完赛</span>`;
    const gapText = rank === 0
      ? (singlePlayer() ? "—" : "WINNER")
      : c.retired ? "OUT"
        : (c.finished && prevTotal != null ? "+" + fmt(c.total - prevTotal) : "—");
    if (c.finished && !c.retired) prevTotal = c.total;
    return `
      <div class="result-row p${rank + 1} ${isPlayer ? "player" : ""}">
        <span class="rr-rank">${rank + 1}</span>
        <span class="rr-color" style="background:${c.color || "#ff4a5e"}"></span>
        <span class="rr-name">${escapeHtml(driverLabel(c))}${seatTag}${code ? `<small class="rr-code">${escapeHtml(code)}</small>` : ""}${isPlayer ? '<i class="rr-you">YOU</i>' : ""}${c.isAI ? '<span class="rr-ai">AI</span>' : ""}</span>
        <span class="rr-car">${escapeHtml(carModelLabel(c))}</span>
        <span class="rr-total">${totalText}</span>
        <span class="rr-best ${c.best === overallBest ? "purple" : ""}">${fmt(c.best)}</span>
        <span class="rr-gap">${gapText}</span>
      </div>
    `;
  }).join("");

  if (table) {
    table.innerHTML = `
      <div class="result-row result-head">
        <span class="rr-rank">#</span>
        <span class="rr-color"></span>
        <span class="rr-name">车手</span>
        <span class="rr-car">车型</span>
        <span class="rr-total">总用时</span>
        <span class="rr-best">最快圈速</span>
        <span class="rr-gap">差距</span>
      </div>
      ${rowsHtml}
    `;
  }

  modal.classList.add("open");
  showChat(false);   // 结算大屏优先，聊天面板先收起来（返回房间/大厅时再显示）

  // 在线单人练习：成绩上传服务器排行榜
  const uploadEl = document.getElementById("resultsUpload");
  if (uploadEl) {
    if (mode === "solo" && onlinePractice && conn.isOpen() && champ) {
      uploadEl.textContent = "⏳ 正在上传成绩到服务器排行榜…";
      uploadResult(champ).then(ok => {
        uploadEl.textContent = ok
          ? "✅ 成绩已上传至服务器排行榜（大厅可查看排名）"
          : "⚠️ 成绩未通过服务器合理性校验，未计入排行榜";
      }).catch(() => {
        uploadEl.textContent = "❌ 上传失败：服务器连接异常";
      });
    } else if (mode === "solo" && onlinePractice) {
      uploadEl.textContent = "⚠️ 未连接服务器，成绩未上传";
    } else if (spectating) {
      // 观赛：没有参赛成绩可入榜，只说明这是观赛画面
      uploadEl.textContent = "👀 观赛模式 · 本局成绩由参赛车手产生，不计入你的成绩";
    } else if (online) {
      // 房间对战：成绩由服务器在 race_end 之前就写库（无需客户端上传），这里只回报结果
      const mySid = conn.session?.sid;
      const me = (netrace.results || []).find(r => r.sessionId === mySid);
      uploadEl.textContent = (me && me.finished && me.valid && me.bestLapMs > 0)
        ? "✅ 个人最快圈已计入排行榜（来源标记：房间对战）"
        : (me && me.finished)
          ? "⚠️ 成绩未通过服务器合理性校验，本次最快圈未计入排行榜"
          : "⚠️ 未完赛，本次没有可入榜的最快圈";
    } else {
      uploadEl.textContent = "";
    }
  }

  replays.results(recorder?.finish());
  recorder = null;
  if (online) startOnlineResultsTimer();
}

// 提交在线练习成绩（REST）
async function uploadResult(car) {
  const res = await fetch(conn.httpBase + "/api/leaderboard", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fingerprint: getFingerprint(),
      nickname: conn.session?.nickname,
      trackId: currentTrackId,
      carId: car.id,
      bestLapMs: Math.round(car.best || 0),
      totalMs: Math.round(car.total || 0),
      laps: car.lapTimes?.length || 1,
    }),
  });
  const data = await res.json();
  return !!(data.ok && data.validated);
}

// 结算大屏按钮：非在线为再来一局；在线只保留"返回房间"
function initResultsModal() {
  replays = initReplayUI({
    renderer: async () => ensureGraphics(await loadGraphics()),
    resize,
    holdResults() {
      if (mode !== "onlinerace") return;
      clearOnlineResultsTimer();
      if (conn.isOpen()) {
        conn.send({ t: "room_set", replaying: true });
        document.getElementById("resultsUpload").textContent = "保留房间席位 · 返回房间前不参加下一场发车";
      }
    },
    releaseResults() {
      if (mode === "onlinerace" && conn.isOpen()) conn.send({ t: "room_set", replaying: false });
    },
  });
  const restartBtn = document.getElementById("resultsRestartBtn");
  if (restartBtn) {
    restartBtn.addEventListener("click", () => {
      if (mode === "onlinerace") { returnToOnlineRoom(); return; }
      hideResults();
      reset();
    });
  }
  const homeBtn = document.getElementById("resultsHomeBtn");
  if (homeBtn) {
    homeBtn.addEventListener("click", () => {
      if (mode === "onlinerace" && conn.isOpen()) returnToOnlineRoom();
      else if (onlinePractice) returnToPracticeRoom();
      else backToMainMenu();
    });
  }
}

// 返回大厅：重置到"选择玩法模式"开局弹窗
function backToMainMenu() {
  hideResults();
  offTrackWarnEl?.classList.add("hidden");
  recoverTrackBtn?.classList.add("hidden");
  playerCarId = null;
  finishAt = 0;
  winner = null;
  hideMsg(true);
  // backToModeStep 内部会先退出在线房间/比赛，再复位到"选择玩法模式"
  backToModeStep();
  syncModalOpen();
}

// ================= 视图工具：AI 探测线开关 + 视野缩放系数 =================
function initViewTools() {
  // 画质：自动按帧率调整渲染分辨率；高/中/低为固定档位（会重建赛道贴图）
  const qualitySelect = document.getElementById("qualitySelect");
  if (qualitySelect) {
    qualitySelect.value = getQualityMode();
    qualitySelect.addEventListener("change", () => setQualityMode(qualitySelect.value));
  }
  updateQualityInfo();

  // 比赛倍速 chips
  const speedWrap = document.getElementById("speedChips");
  if (speedWrap) {
    speedWrap.innerHTML = SPEED_STEPS.map(s =>
      `<button class="speed-chip ${s === speedMult ? "active" : ""}" data-speed="${s}" title="${s}× 速度">${s}×</button>`).join("");
    speedWrap.addEventListener("click", (e) => {
      const chip = e.target.closest("[data-speed]");
      if (chip) setSpeedMult(Number(chip.getAttribute("data-speed")));
    });
  }

  const toggle = document.getElementById("aiLineToggle");
  if (toggle) {
    const sync = () => {
      toggle.classList.toggle("on", showAILine);
      toggle.setAttribute("aria-pressed", String(showAILine));
    };
    toggle.addEventListener("click", () => {
      showAILine = !showAILine;
      sync();
    });
    sync();
  }

  const range = document.getElementById("zoomRange");
  const val = document.getElementById("zoomVal");
  const applyZoom = () => {
    const z = Number(range.value) || 1;
    setZoomScale(z);
    if (val) val.textContent = z.toFixed(2) + "×";
  };
  if (range) {
    range.addEventListener("input", applyZoom);
    applyZoom();
  }

  // 小地图上方一键进入场边，也可以还原进入前的跟车视角。
  document.getElementById("tracksideToggle").addEventListener("click", () => {
    selectLiveCamera(liveStations.current ? currentCameraMode() : TRACKSIDE_MODE, isMobileRaceUI());
  });
  const camChips = document.getElementById("camChips");
  if (camChips) {
    camChips.addEventListener("click", (e) => {
      const chip = e.target.closest("[data-cam]");
      if (!chip) return;
      const next = cameraChoices.find(m => m.id === chip.dataset.cam);
      if (next && next !== liveCameraMode()) selectLiveCamera(next);
    });
  }

  // 左右看车按钮：按住生效，松开/移出立即回正
  const bindLookBtn = (btn, side) => {
    if (!btn) return;
    const down = (e) => { e.preventDefault(); setLookDirectionUi(side, true); };
    const up = () => setLookDirectionUi(side, false);
    btn.addEventListener("pointerdown", down);
    btn.addEventListener("click", e => {
      if (liveStations.current && !e.detail) setLookDirectionUi(side, true);
    });
    btn.addEventListener("pointerup", up);
    btn.addEventListener("pointerleave", up);
    btn.addEventListener("pointercancel", up);
    btn.addEventListener("blur", up);
    btn.addEventListener("contextmenu", (e) => e.preventDefault());
  };
  bindLookBtn(document.getElementById("lookLeftBtn"), "left");
  bindLookBtn(document.getElementById("lookRightBtn"), "right");

  const resetBtn = document.getElementById("zoomReset");
  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      if (range) {
        range.value = "1";
        applyZoom();
      }
      // 滑杆归位之外，镜头也要立刻吸附回当前焦点车：
      // 只改缩放系数时，若本来就接近 1× 会"看起来毫无反应"
      const car = cars[focusIndex];
      if (car) resetCamera(car);

      resetBtn.textContent = "已复位";
      resetBtn.classList.add("is-done");
      clearTimeout(resetBtn._doneTimer);
      resetBtn._doneTimer = setTimeout(() => {
        resetBtn.textContent = "复位视图";
        resetBtn.classList.remove("is-done");
      }, 900);
    });
  }

  // 视图工具 / 操作说明：点击标题栏折叠展开（HTML 里默认 collapsed）
  for (const id of ["viewTools", "help"]) {
    const panel = document.getElementById(id);
    panel?.querySelector(".panel-header")?.addEventListener("click", () => {
      panel.classList.toggle("collapsed");
    });
  }
}

// 设置比赛倍速（并刷新 chips 高亮）
function setSpeedMult(mult) {
  speedMult = SPEED_STEPS.includes(mult) ? mult : 1;
  document.querySelectorAll("#speedChips .speed-chip").forEach(chip => {
    chip.classList.toggle("active", Number(chip.getAttribute("data-speed")) === speedMult);
  });
}

function cycleSpeed(dir) {
  const idx = SPEED_STEPS.indexOf(speedMult);
  const next = Math.max(0, Math.min(SPEED_STEPS.length - 1, idx + dir));
  setSpeedMult(SPEED_STEPS[next]);
}

// ================= 在线对战的模拟节拍 =================
// 物理推进和 car_state 上报都不能只挂在 rAF 上：浏览器会把"被遮挡/后台"窗口的 rAF
// 降到 ~2Hz（实测 2.3Hz，而同一时刻 setInterval 仍有 61Hz）。一旦 rAF 停摆，
// 自车几乎不动、上报也一起停发，别人屏幕上的你就会变成
// "250ms 直线外推 → 定格 → 瞬移"。这里用 16ms 定时器兜底：
//   · rAF 健康（60ms 内有帧）→ 定时器只做一次时间比较就返回，零影响
//   · rAF 被节流 → 由定时器按真实流逝时间接管，物理与上报始终保持 60Hz
const NET_FALLBACK_GAP_MS = 60;
let lastRafAt = 0;
let lastNetSimAt = 0;
let netFallbackTimer = 0;
// 两次绘制之间累计推进的模拟时间（秒）。
// 镜头/特效用它而不是 rAF 的 dt：物理可能被 16ms 定时器、或被掉帧补偿推进了 66~250ms，
// 画面若只按 rAF dt（还被钳在 50ms）走，自车就会在屏幕上"先窜一段、再被镜头追回来"。
let netSimAccum = 0;
let lastNetGapMs = 0;
let lastNetSteps = 0;
let lastVisualDt = 0;

// 帧节奏诊断（__gp.perf）：最近 120 帧的真实间隔 + 上一帧模拟/画面推进时间。
// 判断"自车抖"到底是帧率问题还是时钟不同步：sim.gapMs ≈ sim.visualMs 才说明两者同源。
const FRAME_WIN = 120;
const frameGaps = new Float32Array(FRAME_WIN);
let frameGapIdx = 0;
let frameGapCount = 0;
function recordFrameGap(ms) {
  frameGaps[frameGapIdx] = ms;
  frameGapIdx = (frameGapIdx + 1) % FRAME_WIN;
  if (frameGapCount < FRAME_WIN) frameGapCount++;
}

function advanceNetSim(nowMs) {
  if (race.state === "loading") { lastNetSimAt = nowMs; return; }
  if (!lastNetSimAt) { lastNetSimAt = nowMs; return; }
  const prevMs = lastNetSimAt;
  let gap = (nowMs - prevMs) / 1000;
  lastNetSimAt = nowMs;
  if (gap <= 0) return;
  if (gap > 0.25) gap = 0.25;   // 长卡顿/切后台：最多补 250ms，避免物理积分爆掉
  const steps = Math.min(8, Math.max(1, Math.ceil(gap / MAX_SUBSTEP_DT)));
  const stepDt = gap / steps;
  netSimAccum += gap;
  lastNetGapMs = gap * 1000;
  lastNetSteps = steps;
  // 碰撞只在最后一步解算：拆步是"补时间"，不是"多撞几次"。
  // 旧写法每步都跑一次非对称碰撞，掉帧补 3 步时自车会被 -45% 速度差和硬分离惩罚 3 次。
  for (let i = 0; i < steps; i++) {
    // 上报时间戳一律用【真实时间】nowMs，不能用"补推后的模拟时刻"。
    // 因为 gap 被钳到 250ms 时，模拟时刻会比真实时间永久落后一大截（卡死 14.5 秒就是落后 14 秒），
    // 于是样本时间戳出现 14 秒的年代断层；接收端的最小值锁相会被这条断层污染，
    // 之后这辆车的样本永远"偏老"，别人只能一直替它直线外推（现象：位置提前 + 车头不转 + 抽搐）。
    // 位置与时间戳的微小不一致（补推那一段走得少）由接收端的时间轴断层检测兜掉。
    update(stepDt, i === steps - 1, nowMs);
  }
}

function startNetFallback() {
  if (netFallbackTimer) return;
  netFallbackTimer = setInterval(() => {
    if (mode !== "onlinerace" || !started || resultsShown || replays.active) return;
    const now = performance.now();
    if (now - lastRafAt < NET_FALLBACK_GAP_MS) return;   // rAF 正常 → 完全让位
    advanceNetSim(now);
  }, 16);
}

let prevTs = 0;
function frame(ts) {
  requestAnimationFrame(frame);
  if (!prevTs) prevTs = ts;
  const now = performance.now();
  // 用回调真实开始时刻而不是 ts：ts 是"帧起点"，回调真正执行时已经晚了几毫秒到几十毫秒，
  // 混用会让 30fps（每帧 JS 约 30ms）的机器被误判成"rAF 已停摆"，定时器跟着多推一遍模拟。
  lastRafAt = now;
  const rawDt = (ts - prevTs) / 1000;
  prevTs = ts;
  if (replays.active) {
    replays.render(ts);
    return;
  }
  if (resultsShown && (mode === "onlinerace" || mode === "vs")) {
    audio.silenceAudio();
    return;
  }
  if (started && !preparingGrid) recordFrameGap(rawDt * 1000);
  // 自动画质：只在真正跑比赛、无弹窗、页面可见时采样真实帧间隔。
  // 降档会立刻重建后备画布；升档有长冷却，避免在 60Hz 边界来回抖。
  if (started && !preparingGrid && !isModalOpen && document.visibilityState === "visible") {
    if (sampleFrameQuality(rawDt * 1000, now)) resize();
  }
  let dt = rawDt;
  if (dt > 0.05) dt = 0.05;

  // 帧率与联机延迟：每 500ms 统计一次，避免逐帧数字抖动
  if (fpsValueEl) {
    if (!fpsWindowStart) fpsWindowStart = ts;
    else fpsFrames++;
    const fpsSpan = ts - fpsWindowStart;
    if (fpsSpan >= 500) {
      fpsValueEl.textContent = String(Math.round((fpsFrames * 1000) / fpsSpan));
      updateNetworkDisplay();
      fpsFrames = 0;
      fpsWindowStart = ts;
    }
  }

  if (!started) {
    updatePitNotice(null);
    audio.silenceAudio();
    return;   // 开局选择阶段（模式 / 赛车弹窗）不渲染比赛且保持绝对静音
  }
  if (mode === "onlinerace") {
    // 等待名单和比赛阶段由网络消息驱动。保留已绘制的发车格，等待期间不重复渲染。
    if (!netSpectating && race.state === "loading") {
      lastNetSimAt = now;
      return;
    }
  } else if (preparingGrid) return;

  // 倍速快进：本地模式的比赛时间 ×N，切成固定物理子步推进
  // （在线对战是服务器实时权威模拟，倍速只作用于本地单机类模式）
  // visualDt = 本帧画面（镜头/粒子）应该推进的时间，必须与自车物理推进的时间严格一致：
  //   · 在线：两次绘制之间物理实际推进了多少（可能来自定时器 + 掉帧补偿），画面就用多少
  //   · 单机：模拟时间 = 真实时间 × 倍速
  let visualDt;
  const tUpd0 = performance.now();
  if (mode === "onlinerace") {
    // 在线对战统一走"真实时间"节拍：rAF 正常时就是这里推进，被节流时由定时器接管
    advanceNetSim(now);
    visualDt = netSimAccum > 0 ? Math.min(0.25, netSimAccum) : dt;
    netSimAccum = 0;
  } else {
    lastNetSimAt = 0;   // 离开在线模式：清掉时间基准，避免下次带着旧时间戳补帧
    netSimAccum = 0;
    const scaled = dt * speedMult;
    const steps = Math.min(32, Math.max(1, Math.ceil(scaled / MAX_SUBSTEP_DT)));
    const stepDt = scaled / steps;
    for (let i = 0; i < steps; i++) {
      update(stepDt);
      if (isModalOpen) break;   // 弹窗打开（结算/选赛道）后停止剩余子步
    }
    visualDt = scaled;
  }
  markSection("update", performance.now() - tUpd0);
  lastVisualDt = visualDt;
  syncTuner(cars[focusIndex]);   // 切车时把调校面板同步到当前焦点赛车

  // 场边机位不显示画外车手的冲出赛道警告或进站操作提示。
  const station = liveStations.current;
  const offTrack = !station && !isModalOpen && cars[focusIndex]?.surf >= 2;
  updatePitNotice(!station && !isModalOpen && !offTrack && started && !resultsShown && !isAIDriven(focusIndex)
    ? cars[focusIndex] : null);
  offTrackWarnEl?.classList.toggle("hidden", !offTrack);
  const canRecover = !isModalOpen && canRecoverToTrack();
  recoverTrackBtn?.classList.toggle("hidden", !canRecover);

  // 全 AI 观战模式：全员完赛后自动重开（结算大屏弹出时暂停自动重开）
  if (mode === "spectate" && finishAt && !resultsShown && performance.now() - finishAt > AI_RESTART_DELAY) reset();

  const activeCar = cars[focusIndex] || cars[0];
  if (!activeCar) return;   // 极端情况下车辆池已清空（退出比赛途中）：本帧跳过渲染，避免空引用
  // AI 输入池只在与 cars 同源建立时才有对应项（在线模式/切视角后可能为空），缺项时退回玩家输入
  const activeCtrl = (isAIDriven(focusIndex) ? aiInputs[focusIndex] : input) || input;

  // 倍速下镜头/粒子必须按"模拟时间"推进：
  // 车辆以 N 倍速前进，若镜头仍按真实时间慢慢追（时间常数 ~0.24s），
  // 4× 时稳态滞后就会被放大 4 倍，车会被甩到画面边缘甚至屏幕外。
  // 在线模式同理（见上方 visualDt）：镜头与自车必须走同一个时钟，否则掉帧时车会"窜一下再被追回"。
  if (!station) updateCamera(activeCar, visualDt);
  fx.updateEffects(visualDt);
  // 弹窗（赛道选择 / 开局重选 / 结算大屏）打开时引擎声回落怠速；
  // 在线退出确认是例外：自动驾驶仍在跑，引擎声继续
  const anyModalOpen = syncModalOpen();
  const canTouchDrive = started && !anyModalOpen && !resultsShown
    && mode !== "spectate" && !isSpectating() && !isAutopilotOn()
    && (mode === "solo" || Boolean(activeCar?.isPlayer));
  syncTouchControlsVisibility(canTouchDrive);
  mobileRaceControls.sync({
    started,
    anyModalOpen,
    resultsShown,
    mode,
    isSpectating: isSpectating(),
    isAutopilotOn: isAutopilotOn(),
    cars,
    focusIndex,
    camLabel: liveCameraMode().label,
    fixed: !!station,
    speedMult,
    qualityMode: getQualityMode(),
  });
  draw(dt, station);
  const raceAudible = started && !document.hidden && !resultsShown && (!anyModalOpen || onlineQuitConfirmOpen)
    && (race.state === "racing" || (!!station && race.state === "countdown"));
  if (station && raceAudible) audio.updateTracksideAudio(cars, station, visualDt);
  else audio.updateAudio(activeCar, activeCtrl, visualDt, raceAudible, cars, graphics?.getAudioView3D());
  if (raceAudible) audio.playImpacts(station?.listener ?? activeCar, fx.impacts);
  tickMsg(performance.now());

  // 刷新 HUD（对战/观战模式刷新多车排位与实时 G 值遥测；单人模式刷新单人 HUD）
  // 计时塔属于低频信息：10~12Hz 肉眼完全够用。144Hz 屏上每帧刷 8 行 DOM（约 160 次写操作）
  // 会把 6.9ms 的单帧预算吃掉一大块，这是双人联机掉到 30fps 的主要来源之一。
  const tHud0 = performance.now();
  // 方向盘和 HUD 同帧显示相同的车速，不提高整座计时塔的刷新频率。
  if (!station && currentCameraMode().id === "first") updateSpeedHUD(activeCar);
  if (!singlePlayer()) {
    if (now - lastAiHudAt >= AI_HUD_INTERVAL_MS) {
      lastAiHudAt = now;
      updateAIHUD(cars, focusIndex, switchFocusCar, !!station);
    }
  } else if (now - lastSoloHudAt >= SOLO_HUD_INTERVAL_MS) {
    lastSoloHudAt = now;
    updateHUD(activeCar);
  }
  markSection("hud", performance.now() - tHud0);
}

resize();
// 键盘 Q/E 与 VIEW 面板按钮共用。
function setLookDirectionUi(side, on) {
  if (liveStations.current) {
    if (on) liveStations.step(side === "left" ? -1 : 1);
    return;
  }
  const active = !!on;
  if (side === "left") graphics?.setLookLeft3D(active);
  else graphics?.setLookRight3D(active);
  document.getElementById(side === "left" ? "lookLeftBtn" : "lookRightBtn")
    ?.classList.toggle("active", active);
}

window.addEventListener("keyup", (e) => {
  if (e.key === "q" || e.key === "Q") setLookDirectionUi("left", false);
  if (e.key === "e" || e.key === "E") setLookDirectionUi("right", false);
});
window.addEventListener("blur", () => {
  setLookDirectionUi("left", false);
  setLookDirectionUi("right", false);
});

// 只为真正的观众扩展机位。参赛车手切去看其他车时仍是原来的五个视角。
let cameraChoices;
function liveCameraMode() {
  return liveStations.current ? TRACKSIDE_MODE : currentCameraMode();
}

function syncCameraChoices() {
  const watching = canUseTrackside();
  const choices = watching ? SPECTATOR_CAMERAS : CAMERA_MODES;
  if (choices === cameraChoices) return;
  cameraChoices = choices;
  if (!watching) liveStations.dispose();
  document.body.classList.toggle("spectating", watching);
  document.getElementById("tracksideToggle").hidden = !watching;
  document.getElementById("camToast").classList.remove("show");
  document.getElementById("camToastDots").innerHTML = choices.map(() => "<i></i>").join("");
  document.getElementById("camChips").innerHTML = choices.map(m =>
    `<button type="button" class="speed-chip" data-cam="${m.id}" title="${m.label}">${m.short || m.label}</button>`).join("");
  syncCamChips();
}

function syncCamChips() {
  const { id } = liveCameraMode();
  const fixed = !!liveStations.current;
  document.body.classList.toggle("driver-view", id === "first");
  document.body.classList.toggle("trackside-active", fixed);
  const toggle = document.getElementById("tracksideToggle");
  toggle.setAttribute("aria-expanded", String(fixed));
  toggle.querySelector("span").textContent = fixed ? "返回跟车" : "固定机位";
  document.getElementById("camIndicator").textContent = fixed ? "遥测" : "● CAM";
  document.getElementById("liveFocusLabel").textContent = fixed ? "选中车手" : "当前镜头";
  document.querySelector("#standingsPanel .legend-hint").textContent = fixed ? "点击查看车手数据" : "点击行切换车手";
  document.querySelector("#lookRow .vt-name").textContent = fixed ? "切换机位" : "左右看车";
  for (const [side, key, label, step] of [["Left", "Q", "左", "上一台"], ["Right", "E", "右", "下一台"]]) {
    const button = document.getElementById("look" + side + "Btn");
    button.textContent = key + " " + (fixed ? step : label + "看");
    button.title = (fixed ? step + "摄像机" : "按住向" + label + "看车") + "（快捷键 " + key + "）";
  }
  document.querySelectorAll("#camChips .speed-chip").forEach(chip => {
    chip.classList.toggle("active", chip.getAttribute("data-cam") === id);
  });
}

let camToastTimer = 0;
function showCamToast(label, sub = "") {
  const toast = document.getElementById("camToast");
  if (!toast) {
    showMsg("📷 " + label, sub, 1000);
    return;
  }
  const nameEl = document.getElementById("camToastName");
  const subEl = document.getElementById("camToastSub");
  if (nameEl) nameEl.textContent = label;
  if (subEl) subEl.textContent = sub;
  const idx = cameraChoices.indexOf(liveCameraMode());
  toast.querySelectorAll("#camToastDots i").forEach((dot, i) => dot.classList.toggle("active", i === idx));
  // 连续切换只更新文字和指示条，沿用正在播放的动画，避免键盘事件强制布局。
  toast.classList.add("show");
  clearTimeout(camToastTimer);
  camToastTimer = setTimeout(() => toast.classList.remove("show"), 1400);
}

function selectLiveCamera(next, fromTouch = false) {
  const fixed = next === TRACKSIDE_MODE;
  if (fixed && !canUseTrackside()) return;
  if (fixed !== !!liveStations.current) {
    setLookDirectionUi("left", false);
    setLookDirectionUi("right", false);
    graphics?.resetLookDirection3D(true);
    liveStations.show(fixed);
    if (!fixed && cars[focusIndex]) resetCamera(cars[focusIndex]);
    updateHelpText();
  }
  if (!fixed) setCameraMode3D(next.id);
  syncCamChips();
  const sub = fixed ? (fromTouch ? "左右拖动画面 · 点地图或箭头换机位" : "按住左键拖动画面 · Q / E 换机位")
    : fromTouch ? `点击「视角」继续切换 ${cameraChoices.length} 种机位` : "按 V 继续切换 · VIEW 面板可选机位";
  showCamToast(next.label, sub);
  return next.label;
}

function cycleCameraWithToast(fromTouch = false) {
  const index = cameraChoices.indexOf(liveCameraMode());
  return selectLiveCamera(cameraChoices[(index + 1) % cameraChoices.length], fromTouch);
}

const mobileRaceControls = new MobileRaceControls({
  onCycleCamera: () => cycleCameraWithToast(true),
  onQualitySelect: (q) => setQualityMode(q),
  onCycleSpeed: () => {
    if (mode === "onlinerace") return;
    const mobileSteps = [1, 2, 4, 8];
    const cur = mobileSteps.indexOf(speedMult);
    const next = mobileSteps[(cur + 1) % mobileSteps.length];
    setSpeedMult(next);
    showMsg("⏩ 观战倍速 " + next + "×", "", 850);
  },
  onStepCar: (dir) => {
    if (liveStations.current) return liveStations.step(dir);
    if (mode !== "vs" && mode !== "spectate" && mode !== "onlinerace") return;
    const nextIdx = stepCarByRank(cars, focusIndex, dir);
    if (nextIdx !== focusIndex) switchFocusCar(nextIdx);
  },
  onReturnMyCar: () => {
    const myIdx = cars.findIndex(c => c.isPlayer);
    if (myIdx >= 0) switchFocusCar(myIdx);
  },
  shouldAutoCloseStandings: () => {
    const cur = cars[focusIndex];
    return Boolean(cur?.isPlayer && !isAutopilotOn() && mode !== "spectate" && !isSpectating());
  },
});

initInput(reset);
initScreenWakeLock();   // 手机端屏幕常亮：优先 Wake Lock API，HTTP 非安全上下文退化为静音循环视频
initTouchControls();
mobileRaceControls.mount();
audio.setupAudio();
document.addEventListener("visibilitychange", () => {
  if (document.hidden) audio.silenceAudio();
});
initTrackSelector();
initStartFlow();
initViewTools();
initTuner();
initAutopilot();
// 自动驾驶开关变化时，把最新算法同步给在线对战的本地模拟
onAutopilotChange(() => setNetAutopilot(isAutopilotOn(), getAutopilotDriver()));

updateHelpText();

updateTopControls();
if (SPECTATE) {
  setHashRoute("#/spectate");
  startGame();
} else if (!runInviteFlow()) {
  // 邀请链接（#/join?h=..&k=..）优先：解析后自动连接并进房，其余情况走常规 hash 路由
  handleRoute();
}

startNetFallback();   // 在线模式：rAF 被浏览器节流时由它保持 60Hz 模拟与上报
requestAnimationFrame(frame);

window.__gp = {
  get cars() { return cars; },
  net: netrace,   // 在线对战诊断（net.stats：播放延迟 / 抖动峰值 / 各远端车新鲜度）
  conn,           // 连接诊断（conn.transport: udp / websocket；conn.rtcState）
  rtc,            // UDP 通道诊断（rtc.debugInfo(): ICE/连接状态）
  // 帧节奏诊断：frame.avgMs/maxMs/hitches 是 rAF 真实间隔；sim.gapMs 是上一帧物理推进的时间，
  // sim.visualMs 是同一帧画面推进的时间 —— 两者相等才说明自车与镜头同源（不再"窜一下再追回"）。
  perf: {
    get frame() {
      if (!frameGapCount) return null;
      let sum = 0, max = 0, hitches = 0;
      for (let i = 0; i < frameGapCount; i++) {
        const g = frameGaps[i];
        sum += g;
        if (g > max) max = g;
        if (g > 50) hitches++;
      }
      return { avgMs: +(sum / frameGapCount).toFixed(1), maxMs: +max.toFixed(1), hitches, n: frameGapCount };
    },
    get sim() {
      return { gapMs: +lastNetGapMs.toFixed(1), steps: lastNetSteps, visualMs: +(lastVisualDt * 1000).toFixed(1) };
    },
    // 当前渲染档位 / 动态分辨率 / 实际后备像素 / 赛道贴图超采样倍率
    get quality() { return getQualityStats(); },
    // 上一帧总提交量（含阴影和镜面），镜面未刷新时两个 mirror 字段均为 0。
    get draw() { return graphics?.getRenderStats3D() ?? null; },
    // 每帧分段耗时（ms，指数平滑）。render3D 为 CPU 端更新和提交耗时，不含异步 GPU 执行时间。
    get sections() {
      const r = {};
      for (const k in secAvg) r[k] = +secAvg[k].toFixed(2);
      return r;
    },
    // 画布实际像素：填充成本与像素面积成正比，4K/Retina 上这是最容易失控的一项
    get canvas() {
      return {
        w: canvas.width, h: canvas.height,
        cssW: Math.round(canvas.getBoundingClientRect().width),
        dpr: +(canvas.width / Math.max(1, canvas.getBoundingClientRect().width)).toFixed(2),
        px: Math.round(canvas.width * canvas.height / 1e6 * 10) / 10,
      };
    },
  },
  race, input, aiInputs, pts,
  get mode() { return mode; },
  get camera3d() { return liveCameraMode().label; },
  get ai() { return !singlePlayer(); },
  get started() { return started; },
  get speedMult() { return speedMult; },
  audio: audio.audioState
};
