// 在线模式 UI：服务器地址 → 大厅（排行榜 / 房间列表）→ 房间详情
// 与 src/main.js 协作：选模式 online 时调用 showOnline()；
// "单人在线练习"通过回调交还 main.js 走 solo 流程（成绩自动上传）。
import { TRACKS } from "../track/tracks.js";
import { AI_CONFIGS, isHeavyModelCar } from "../game/ai.js";
import { conn } from "./connection.js";
import { getFingerprint } from "./fingerprint.js";
import { isAutopilotOn, onAutopilotChange } from "../ui/autopilot.js";
import { trackThumbUrl } from "../ui/trackThumb.js";

const el = {};
let cb = {};                       // { onStartPractice }
let currentTab = "rooms";          // 默认先看房间列表
let room = null;                   // 当前所在房间 view
let lastRoomId = null;             // 重连后尝试重新加入
let myCarId = null;
let myReady = false;
let boardTrackId = null;
let roomLaps = 0;                  // 房主自定义圈数（0 = 赛道默认）
let intentionalClose = false;      // 用户主动断开（不触发自动重连）
let reconnectTries = 0;
let lastLobbyInteract = 0;         // 上次在大厅列表里的操作时间（避免刷新打断点击）
let lobbyRefreshTimer = 0;
let autoCarRoomId = null;          // 已为哪个房间自动同步过默认车（避免重复发送）
let mySpectating = false;          // 自己当前在房间里是否观赛身份（观赛不占发车位、不参与就绪）
let pendingJoinRoomId = null;      // 邀请链接要加入的房间（等 welcome 后自动发 room_join）
let roomError = "";                // 服务端拒绝原因（not_all_ready 等），展示 4 秒
let roomErrorTimer = 0;

// 单人在线练习房：先在房间里选好赛道 / 圈数 / 赛车，再开始比赛
let practiceTrackId = TRACKS[0].id;
let practiceLaps = 0;              // 0 = 赛道默认圈数
let practiceCarId = null;

const ADDR_KEY = "gp_server_url";
const NICK_KEY = "gp_nickname";

function $(id) { return document.getElementById(id); }

// 房间内提示条（服务端拒绝 / 邀请链接失效…）：显示若干秒后自动清掉
function flashRoomError(text, ms = 4000) {
  roomError = text;
  if (roomErrorTimer) clearTimeout(roomErrorTimer);
  roomErrorTimer = setTimeout(() => {
    roomError = "";
    renderRoom();
    renderLobbyBody();
  }, ms);
  if (room && !el.roomView.classList.contains("hidden")) renderRoom();
  else renderLobbyBody();
}

// 昵称：邀请链接进来时如果本机没存过，要先让玩家填一个
export function getSavedNickname() {
  return (localStorage.getItem(NICK_KEY) || "").trim();
}

export function saveNickname(name) {
  const v = String(name || "").replace(/\s+/g, " ").trim().slice(0, 12);
  if (v) localStorage.setItem(NICK_KEY, v);
  if (el.nickInput) el.nickInput.value = v;
  return v;
}

// 历史榜单存的是涂装 id（redbull 等），统一映射到现在的车辆配置 id
const CAR_ALIASES = {
  ferrari: "apex-hunter",
  redbull: "vector-pursuit",
  aston: "classic-baseline",
  mercedes: "mercedes-w15",
  cyber: "AiMotor",
  su7ultra: "smooth-cruiser",
  yangwang: "yangwang-u9x",
  offroad: "trail-rig",
};

function resolveCarId(carId) {
  return CAR_ALIASES[carId] || carId;
}

function carConfig(carId) {
  const id = resolveCarId(carId);
  return AI_CONFIGS.find(c => c.id === id) || null;
}

// 车型显示名（"红牛 · RB20"）：排行榜/房间列表都别直接怼内部 id（vector-pursuit 之类）
function carLabel(carId) {
  if (!carId) return "";
  const cfg = carConfig(carId);
  return cfg ? `${cfg.team} · ${cfg.model}` : String(carId);
}

function carColor(carId) {
  return carConfig(carId)?.color || "#7f8ea3";
}

function carNumber(carId) {
  const n = carConfig(carId)?.number;
  return n ? `#${n}` : "";
}

function trackLabel(trackId) {
  const t = TRACKS.find(x => x.id === trackId);
  return t ? `${t.flag} ${t.name}` : String(trackId || "");
}

// 赛道选择统一配小地图：所有下拉选择器旁边都能直接看到赛道形状
function trackPreview(trackId, imgId = "") {
  const t = TRACKS.find(x => x.id === trackId) || TRACKS[0];
  const idAttr = imgId ? ` id="${imgId}"` : "";
  return `<img${idAttr} class="online-track-mini" src="${trackThumbUrl(t.id)}" alt="${escapeHtml(t.name)} 赛道小地图">`;
}

function syncTrackPreview(imgId, trackId) {
  const img = $(imgId);
  if (!img) return;
  const t = TRACKS.find(x => x.id === trackId) || TRACKS[0];
  img.src = trackThumbUrl(t.id);
  img.alt = `${t.name} 赛道小地图`;
}

// 没填昵称时给一个可编辑的默认昵称（避免大厅里显示成指纹派生的 "Pilot-xxxx"）
function defaultNickname() {
  return "车手" + String(Math.floor(1000 + Math.random() * 9000));
}

function defaultServerAddr() {
  const saved = localStorage.getItem(ADDR_KEY);
  if (saved) return saved;
  // 生产环境：前后端同源部署（nginx 反代 /ws、/api），默认走同源地址
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  if (!location.port || location.port === "80" || location.port === "443") {
    return `${proto}//${location.host}`;
  }
  // 本地 vite dev(8080) 直连后端 8081（仅限本机；生产 :8080 走同源 nginx 反代）
  if (location.port === "8080" && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) {
    return `${proto}//${location.hostname}:8081`;
  }
  return `${proto}//${location.host}`;
}

export function initOnlineUI(callbacks = {}) {
  cb = callbacks;
  Object.assign(el, {
    wrap: $("onlineWrap"),
    addrStep: $("onlineAddrStep"),
    nickInput: $("nicknameInput"),
    addrInput: $("serverAddrInput"),
    connectBtn: $("serverConnectBtn"),
    status: $("onlineStatus"),
    lobby: $("onlineLobby"),
    connInfo: $("onlineConnInfo"),
    practiceBtn: $("onlinePracticeBtn"),
    disconnectBtn: $("onlineDisconnectBtn"),
    lobbyBody: $("lobbyBody"),
    roomView: $("onlineRoom"),
    practiceView: $("onlinePracticeRoom"),
  });
  if (!el.wrap) return;

  el.addrInput.value = defaultServerAddr();
  el.nickInput.value = localStorage.getItem(NICK_KEY) || defaultNickname();
  el.connectBtn.addEventListener("click", () => connect());
  el.addrInput.addEventListener("keydown", (e) => { if (e.key === "Enter") connect(); });
  el.nickInput.addEventListener("keydown", (e) => { if (e.key === "Enter") connect(); });
  el.disconnectBtn.addEventListener("click", () => {
    intentionalClose = true;
    conn.close();
    showAddr("已断开连接");
  });
  el.practiceBtn.addEventListener("click", () => {
    leaveOnlineRoom();
    showOnlinePracticeRoom();
  });

  // Tab 切换按钮是静态 DOM（在 lobbyBody 外），单独绑定
  el.lobby.querySelector(".online-tabs")?.addEventListener("click", (e) => {
    const tab = e.target.closest(".online-tab");
    if (!tab) return;
    currentTab = tab.getAttribute("data-tab");
    el.lobby.querySelectorAll(".online-tab").forEach(t => t.classList.toggle("active", t === tab));
    renderLobbyBody();
  });

  el.lobbyBody.addEventListener("click", onLobbyClick);
  el.lobbyBody.addEventListener("change", onLobbyChange);
  // 玩家正在大厅里操作（点击/选择/输入）时，服务端推送的刷新延后执行，避免把按钮/下拉删掉导致点不中
  el.lobbyBody.addEventListener("pointerdown", markLobbyInteract, true);
  el.lobbyBody.addEventListener("keydown", markLobbyInteract, true);
  el.roomView.addEventListener("click", onRoomClick);
  el.roomView.addEventListener("change", onRoomChange);
  el.practiceView?.addEventListener("click", onPracticeClick);
  el.practiceView?.addEventListener("change", onPracticeChange);
  onAutopilotChange(() => {
    if (activeOnlineView === "room" && room && !el.roomView?.classList.contains("hidden")) renderRoom();
    else if (activeOnlineView === "practice" && !el.practiceView?.classList.contains("hidden")) renderPracticeRoom();
  });

  // 服务端拒绝（not_all_ready / not_host / already_racing ...）必须可见，
  // 否则"点击没反应"根本无从排查
  conn.on("error", (msg) => {
    // 邀请链接进房：房间不存在 → 明确提示「房间已失效」，然后停在该服务器的大厅
    if (pendingJoinRoomId && msg.code === "room_not_found") {
      const target = pendingJoinRoomId;
      pendingJoinRoomId = null;
      room = null;
      renderLobby();
      switchView("lobby");
      flashRoomError(`房间 ${target} 已失效（房主已解散或本局已结束），已进入大厅`, 6000);
      cb.onNotice?.("房间已失效", "已进入该服务器大厅，可以自己开房间或加入其他房间");
      return;
    }
    if (pendingJoinRoomId) pendingJoinRoomId = null;   // 其他失败原因交给通用提示
    if (msg.code === "client_update" && room) renderRoom();
    flashRoomError(errorText(msg), 4000);
  });

  conn.on("room_update", (msg) => {
    room = msg.room || null;
    if (!room) { renderLobby(); switchView("lobby"); cb.onRoomState?.(false); return; }
    lastRoomId = room.id;
    pendingJoinRoomId = null;      // 邀请链接进房成功
    // 圈数进房间状态：房主改完立即广播，非房主只读展示（以前只有开赛瞬间才知道）
    roomLaps = Number(room.laps) || 0;
    // 同步自己在房间内的选车/就绪状态
    const mySid = conn.session?.sid || conn.session?.playerId;
    const me = room.players.find(p => p.id === mySid);
    if (me) {
      myCarId = me.carId;
      myReady = me.ready;
      // 观赛身份切换（观赛 → 普通成员）时选车位被服务端清空了：
      // 必须允许重新自动同步一次，否则会一直显示"未选车"而无法就绪
      if (mySpectating && !me.spectating) autoCarRoomId = null;
      mySpectating = !!me.spectating;
    }
    // 页面上的"选择赛车"下拉默认就显示了一台车 → 同步给服务器，
    // 否则别人看到的是"未选车"（房主也就永远开不了赛）
    syncRoomSelfState(me);
    renderRoom();
    switchView("room");
    cb.onRoomState?.(true);
  });

  // 服务端推送的大厅视图（房间列表 / 在线人数）：房间增删、开赛、结束都会即时下发
  conn.on("lobby", (msg) => {
    const s = conn.session;
    if (!s) return;
    if (Array.isArray(msg.rooms)) s.rooms = msg.rooms;
    if (msg.online != null) s.online = msg.online;
    // 自己所在房间的成员/状态也同步（例如别人加入、房主改赛道、比赛开打）
    if (room) {
      const fresh = (msg.rooms || []).find(r => r.id === room.id);
      if (fresh) {
        room = { ...room, ...fresh };
        roomLaps = Number(room.laps) || 0;
        const me = room.players.find(p => p.id === (conn.session?.sid || conn.session?.playerId));
        if (me) { myCarId = me.carId; myReady = me.ready; }
        if (!el.roomView.classList.contains("hidden")) renderRoom();
      }
    }
    refreshLobby();
  });

  // 服务端推送的榜单变化（练习成绩上传 / 房间比赛完赛）
  conn.on("boards", (msg) => {
    const s = conn.session;
    if (!s || !msg.trackId) return;
    if (!s.leaderboards) s.leaderboards = {};
    s.leaderboards[msg.trackId] = msg.entries || [];
    refreshLobby();
  });

  // 服务端确认退出房间：清掉本地房间态，回到大厅（比赛中的退出由服务端判负并广播）
  conn.on("room_leave_ok", () => {
    room = null;
    myReady = false;
    myCarId = null;
    mySpectating = false;
    lastRoomId = null;
    autoCarRoomId = null;
    cb.onRoomState?.(false);
    if (conn.isOpen()) { renderLobby(); switchView("lobby"); }
  });
  conn.on("_closed", () => {
    room = null;
    autoCarRoomId = null;
    if (intentionalClose) { intentionalClose = false; return; }
    cb.onDisconnected?.();   // 比赛中掉线：主流程退回菜单
    attemptReconnect();
  });
}

// ================= 断线自动重连（同指纹身份不变） =================
function attemptReconnect() {
  const url = conn.url;
  if (!url || reconnectTries >= 3 || intentionalClose) {
    reconnectTries = 0;
    showAddr("连接已断开，请重新连接");
    return;
  }
  reconnectTries++;
  showAddr(`⏳ 连接断开，正在重连（${reconnectTries}/3）…`);
  setTimeout(async () => {
    try {
      const welcome = await conn.connect(url, {
        fingerprint: getFingerprint(),
        nickname: localStorage.getItem(NICK_KEY) || "",
      });
      reconnectTries = 0;
      boardTrackId = welcome.tracks[0]?.id || TRACKS[0].id;
      renderLobby();
      switchView("lobby");
      // 之前的房间还在 → 自动重新加入
      if (lastRoomId && welcome.rooms?.some(r => r.id === lastRoomId)) {
        conn.send({ t: "room_join", roomId: lastRoomId });
      }
    } catch {
      attemptReconnect();
    }
  }, 800 * reconnectTries);
}

// ---- 视图切换 ----
let activeOnlineView = "addr";

function switchView(v) {
  activeOnlineView = v;
  el.addrStep.classList.toggle("hidden", v !== "addr");
  el.lobby.classList.toggle("hidden", v !== "lobby");
  el.roomView.classList.toggle("hidden", v !== "room");
  el.practiceView?.classList.toggle("hidden", v !== "practice");
  cb.onViewChange?.(v);
}

// 统一左上角逐级返回：
//   · 在多人房间 → 离开房间回到联机大厅（返回 true 表示本层已消费）
//   · 在单人练习房 → 回到联机大厅（返回 true）
//   · 在联机大厅 / 连接页 → 返回 false，交由主流程退回竞速主大厅
export function handleOnlineBack() {
  if (activeOnlineView === "room" && room) {
    leaveOnlineRoom();
    return true;
  }
  if (activeOnlineView === "practice") {
    if (conn.isOpen()) {
      renderLobby();
      switchView("lobby");
    } else {
      showAddr();
    }
    return true;
  }
  return false;
}

export function showOnline() {
  el.wrap.classList.remove("hidden");
  room = null;
  cb.onRoomState?.(false);
  if (conn.isOpen()) { renderLobby(); switchView("lobby"); }
  else showAddr();
}

// 比赛结束回到当前房间：保留 room 视图状态，不清空房间
export function showOnlineRoom() {
  el.wrap.classList.remove("hidden");
  if (room) { renderRoom(); switchView("room"); }
  else if (conn.isOpen()) { renderLobby(); switchView("lobby"); }
  else showAddr();
}

// 单人练习房：开赛前统一在这里选赛道 / 圈数 / 赛车，和多人房间保持同一套流程
export function showOnlinePracticeRoom() {
  el.wrap.classList.remove("hidden");
  if (!conn.isOpen()) { showAddr("连接已断开，请重新连接"); return; }
  renderPracticeRoom();
  switchView("practice");
}

function renderPracticeRoom() {
  if (!el.practiceView) return;
  const track = TRACKS.find(t => t.id === practiceTrackId) || TRACKS[0];
  practiceTrackId = track.id;
  if (!AI_CONFIGS.some(c => c.id === practiceCarId)) practiceCarId = AI_CONFIGS[0].id;

  const trackOpts = TRACKS.map(t =>
    `<option value="${t.id}" ${t.id === track.id ? "selected" : ""}>${t.flag} ${t.name}</option>`).join("");
  const lapsOpts = [0, 1, 2, 3, 5, 8, 10, 15, 20].map(n =>
    `<option value="${n}" ${practiceLaps === n ? "selected" : ""}>${n === 0 ? "赛道默认圈数" : n + " 圈"}</option>`).join("");
  const carOpts = AI_CONFIGS.map(c =>
    `<option value="${c.id}" ${c.id === practiceCarId ? "selected" : ""}>${c.team} · ${c.model} (#${c.number})</option>`).join("");
  const laps = practiceLaps || track.laps;

  el.practiceView.innerHTML = `
    <div class="ol-room-cockpit ol-practice-cockpit">
      <div class="ol-cockpit-left ol-practice-hero">
        <div class="ol-cockpit-head">
          <span class="ol-room-badge">⏱ 单人冲榜房</span>
          <span class="ol-room-ai">✓ 完赛自动上传全服榜</span>
        </div>
        <div class="ol-practice-map-box">
          <img class="ol-practice-map" src="${trackThumbUrl(track.id)}" alt="${escapeHtml(track.name)} 赛道图">
        </div>
        <div class="ol-practice-summary">
          <b>${track.flag} ${escapeHtml(track.name)}</b>
          <span>${(track.length / 1000).toFixed(2)} km · ${track.turns} 弯 · ${laps} 圈计时赛</span>
        </div>
      </div>

      <div class="ol-cockpit-right">
        <div class="ol-setup-card">
          <label class="ol-inline-field"><span>🏁 赛道</span><select id="practiceTrackSel">${trackOpts}</select></label>
          <label class="ol-inline-field"><span>🔄 圈数</span><select id="practiceLapsSel">${lapsOpts}</select></label>
        </div>

        <div class="ol-setup-card ol-car-card">
          <div class="ol-box-head">
            <span class="ol-box-title"><i class="ol-mycar-dot" style="background:${carColor(practiceCarId)}"></i>出战座驾</span>
            <button class="qq-pill-btn ol-auto-pill ${isAutopilotOn() ? "on" : ""}" id="practiceAutopilotBtn" type="button">🤖 智驾:${isAutopilotOn() ? "开" : "关"}</button>
          </div>
          <div class="ol-car-stepper">
            <button type="button" class="ol-step-btn" data-practice-car-step="-1" aria-label="上一辆赛车">‹</button>
            <select id="practiceCarSel">${carOpts}</select>
            <button type="button" class="ol-step-btn" data-practice-car-step="1" aria-label="下一辆赛车">›</button>
          </div>
        </div>

        <div class="ol-cockpit-actions">
          <button class="qq-cta-btn qq-cta-fire ol-main-cta" id="practiceStartBtn" type="button"><span>🏁 立即发车冲榜</span><em>▸</em></button>
        </div>
      </div>
    </div>`;
}

function onPracticeClick(e) {
  const stepBtn = e.target.closest("[data-practice-car-step]");
  if (stepBtn) {
    const dir = Number(stepBtn.getAttribute("data-practice-car-step")) || 1;
    const idx = Math.max(0, AI_CONFIGS.findIndex(c => c.id === practiceCarId));
    const next = AI_CONFIGS[(idx + dir + AI_CONFIGS.length) % AI_CONFIGS.length];
    if (next) {
      practiceCarId = next.id;
      renderPracticeRoom();
    }
    return;
  }
  if (e.target.closest("#practiceStartBtn")) {
    cb.onStartPractice?.({
      trackId: practiceTrackId,
      laps: practiceLaps,
      carId: practiceCarId,
    });
    return;
  }
  if (e.target.closest("#practiceAutopilotBtn")) {
    cb.onOpenAutopilot?.();
    return;
  }
  if (e.target.closest("#practiceBackBtn")) {
    renderLobby();
    switchView("lobby");
  }
}

function onPracticeChange(e) {
  const id = e.target.id;
  if (id === "practiceTrackSel") practiceTrackId = e.target.value;
  else if (id === "practiceLapsSel") practiceLaps = Number(e.target.value) || 0;
  else if (id === "practiceCarSel") practiceCarId = e.target.value;
  else return;
  renderPracticeRoom();
}

export function hideOnline() {
  el.wrap.classList.add("hidden");
}

// 主动退出当前房间：服务端在比赛进行中会把这次退出判定为认输，并把房间视图广播给其他人。
// 返回是否真的在房间里（供上层决定是否需要额外提示）。
export function leaveOnlineRoom() {
  if (!room) return false;
  // 先让主流程把自己正在进行的比赛彻底停掉（只退自己这辆车，其他车友的比赛照常进行）
  cb.onBeforeLeaveRoom?.();
  if (conn.isOpen()) conn.send({ t: "room_leave" });
  room = null;
  myReady = false;
  myCarId = null;
  mySpectating = false;
  lastRoomId = null;          // 断线重连后不要自动回到已退出的房间
  autoCarRoomId = null;       // 下次进房重新同步默认选车
  cb.onRoomState?.(false);
  if (conn.isOpen()) { renderLobby(); switchView("lobby"); }
  return true;
}

export function isInRoom() { return !!room; }

function showAddr(statusText = "") {
  room = null;
  switchView("addr");
  el.status.textContent = statusText;
}

// ---- 连接 ----
// joinRoomId：邀请链接进来的，连上服务器后立刻尝试加入这个房间
async function connect(joinRoomId = null) {
  let url = el.addrInput.value.trim();
  if (!/^wss?:\/\//.test(url)) url = "ws://" + url;
  url = url.replace(/\/+$/, "");
  const nickname = el.nickInput.value.trim();
  if (nickname) localStorage.setItem(NICK_KEY, nickname);
  intentionalClose = false;
  reconnectTries = 0;
  el.connectBtn.disabled = true;
  el.status.textContent = "⏳ 连接中…";
  try {
    const welcome = await conn.connect(url, {
      fingerprint: getFingerprint(),
      nickname,
    });
    localStorage.setItem(ADDR_KEY, url);
    boardTrackId = welcome.tracks[0]?.id || TRACKS[0].id;
    renderLobby();
    switchView("lobby");
    if (joinRoomId) {
      pendingJoinRoomId = joinRoomId;
      conn.send({ t: "room_join", roomId: joinRoomId });
    }
  } catch (e) {
    const code = e?.code || e?.message || "";
    el.status.textContent = code === "connect_failed"
      ? "❌ 连接失败：请检查服务器地址与服务端是否启动"
      : `❌ 连接被拒绝：${e?.msg || code}`;
    pendingJoinRoomId = null;
  } finally {
    el.connectBtn.disabled = false;
  }
}

// 邀请链接：用链接里（解密出来的）服务器地址连接，并尝试进入指定房间。
// 房间不存在时由 error 处理：提示「房间已失效」并停在该服务器大厅。
export async function joinSharedRoom({ wsUrl, roomId } = {}) {
  if (!wsUrl) return;
  pendingJoinRoomId = roomId || null;
  // 可能是在别的服务器 / 别的房间里点开的链接：先清掉旧房间视图
  const wasInRoom = !!room;
  room = null;
  myReady = false;
  autoCarRoomId = null;
  cb.onRoomState?.(false);
  el.wrap.classList.remove("hidden");
  if (conn.isOpen() && conn.url === wsUrl) {
    switchView("lobby");
    // 服务端一个连接只能在一个房间：换房必须先 leave（WS 消息保序，join 会排在后面）
    if (wasInRoom) conn.send({ t: "room_leave" });
    if (roomId) conn.send({ t: "room_join", roomId });
    return;
  }
  el.addrInput.value = wsUrl;
  const nick = getSavedNickname();
  if (nick) el.nickInput.value = nick;
  await connect(roomId);
}

// ---- 大厅 ----
function lobbyInfoText() {
  const s = conn.session;
  if (!s) return "";
  const online = s.online != null ? `🟢 ${s.online} 在线 · ` : "🟢 ";
  return `${online}${s.nickname}`;
}

function renderLobby() {
  const s = conn.session;
  if (!s) return;
  el.connInfo.textContent = lobbyInfoText();
  el.connInfo.title = `已连接 ${conn.url} · 身份 ${s.nickname}`;
  renderLobbyBody();
}

function markLobbyInteract() {
  lastLobbyInteract = performance.now();
}

// 实时刷新：数据变了就重绘，但绝不在玩家正在点击/选择的瞬间重建 DOM
function refreshLobby() {
  const s = conn.session;
  if (!s || !el.wrap || el.wrap.classList.contains("hidden")) return;
  el.connInfo.textContent = lobbyInfoText();
  el.connInfo.title = `已连接 ${conn.url} · 身份 ${s.nickname}`;
  if (el.lobby.classList.contains("hidden")) return;
  if (performance.now() - lastLobbyInteract < 500) {
    if (!lobbyRefreshTimer) {
      lobbyRefreshTimer = setTimeout(() => {
        lobbyRefreshTimer = 0;
        refreshLobby();
      }, 450);
    }
    return;
  }
  renderLobbyBody();
}

function renderLobbyBody() {
  const prevTrack = $("createTrackSel")?.value;
  const prevFillAI = $("createFillAI")?.checked;
  const prevAutopilot = $("createAllowAutopilot")?.checked;
  el.lobbyBody.innerHTML = (roomError ? `<p class="online-error">⚠️ ${escapeHtml(roomError)}</p>` : "")
    + (currentTab === "boards" ? boardsHtml() : roomsHtml());
  const trackSel = $("createTrackSel");
  const fillAI = $("createFillAI");
  if (trackSel && prevTrack) trackSel.value = prevTrack;
  if (fillAI && prevFillAI !== undefined) fillAI.checked = prevFillAI;
  if ($("createAllowAutopilot") && prevAutopilot !== undefined) $("createAllowAutopilot").checked = prevAutopilot;
  if (trackSel) syncTrackPreview("createTrackPreview", trackSel.value);
}

function boardsHtml() {
  const s = conn.session;
  const chips = s.tracks.map(t =>
    `<button class="online-chip ${t.id === boardTrackId ? "active" : ""}" type="button" data-board-track="${t.id}">
      ${t.flag} ${t.name}</button>`).join("");
  const entries = (s.leaderboards[boardTrackId] || []);
  const head = `
      <div class="online-row online-head ol-board-row">
        <b class="ol-rank">#</b>
        <span class="ol-color-spacer"></span>
        <span class="ol-name">车手</span>
        <span class="ol-car">车队 · 车型</span>
        <span class="ol-time">最快单圈</span>
        <span class="ol-src">来源</span>
      </div>`;
  const rows = entries.length
    ? entries.map(r => {
      const rankClass = r.rank <= 3 ? ` rank-${r.rank}` : "";
      const num = carNumber(r.carId);
      return `
        <div class="online-row ol-board-row${rankClass}">
          <b class="ol-rank">${r.rank}</b>
          <span class="ol-color" style="background:${carColor(r.carId)}"></span>
          <span class="ol-name">${escapeHtml(r.nickname)}</span>
          <span class="ol-car">${escapeHtml(carLabel(r.carId) || "未知车型")}${num ? `<small class="ol-num">${num}</small>` : ""}</span>
          <span class="ol-time">${fmtMs(r.bestLapMs)}</span>
          <span class="ol-src ${r.source === "online_race" ? "tag-race" : "tag-solo"}"
                title="${r.source === "online_race"
                  ? "房间对战：完赛后由服务器校验名次有效性，有效成绩自动入榜"
                  : "单人练习：客户端上传，经理论最短圈校验后入榜"}">${r.source === "online_race" ? "房间对战" : "单人练习"}</span>
        </div>`;
    }).join("")
    : `<div class="online-empty">🏆 该赛道暂无有效圈速，快去「练习冲榜」或开房破纪录吧！</div>`;
  return `
    <div class="online-chips ol-board-chips">${chips}</div>
    <div class="online-list ol-board-list">${entries.length ? head : ""}${rows}</div>`;
}

function roomsHtml() {
  const s = conn.session;
  const roomRows = s.rooms?.length
    ? s.rooms.map(r => {
      const host = r.players?.find(p => p.id === r.hostId);
      const hostName = host?.nickname || "未命名房主";
      const names = (r.players || []).map(p => p.nickname).filter(Boolean);
      const others = names.filter(n => n !== hostName);
      const racing = r.state === "racing" || r.state === "countdown" || r.state === "loading";
      return `
        <div class="online-row ol-room-card${racing ? " is-racing" : ""}">
          <b class="ol-rank">${racing ? "🔥" : "👑"}</b>
          <span class="ol-color" style="background:${carColor(host?.carId)}"></span>
          <div class="ol-room-main">
            <div class="ol-room-top">
              <b class="ol-room-host">${escapeHtml(hostName)} 的房间</b>
              <span class="ol-room-id">#${escapeHtml(r.id)}</span>
              <span class="ol-src ${racing ? "live" : "ready"}">${racing ? "● 比赛中" : "● 等待中"}</span>
            </div>
            <div class="ol-room-meta">
              <span>${escapeHtml(trackLabel(r.trackId))}</span>
              <span>· ${r.laps ? r.laps + " 圈" : "默认圈"}</span>
              <span>· 👥 ${r.playerCount}/${r.maxPlayers}</span>
              ${r.spectatorCount ? `<span>· 👀 ${r.spectatorCount}</span>` : ""}
              <span>· ${r.fillAI === false ? "纯玩家" : "含 AI"}</span>
              ${r.allowAutopilot === false ? "<span>· 仅手动</span>" : ""}
              ${others.length ? `<span class="ol-mates">· 车手: ${escapeHtml(others.join("、"))}</span>` : ""}
            </div>
          </div>
          <button class="ol-join-btn${racing ? " is-watch" : ""}" type="button" data-join-room="${r.id}"
            title="${racing ? "比赛进行中：以观赛身份进入，可切换任意赛车观看实时画面" : "加入房间，和房主同场竞速"}">${racing ? "👀 观赛" : "加入 ▸"}</button>
        </div>`;
    }).join("")
    : `<div class="online-empty">🏠 当前暂无活跃房间，在上方一键创建房间邀请好友同场 PK！</div>`;
  const trackOpts = s.tracks.map(t => `<option value="${t.id}">${t.flag} ${t.name}</option>`).join("");
  return `
    <div class="online-create ol-create-bar">
      <div class="ol-create-track">
        ${trackPreview(s.tracks[0]?.id, "createTrackPreview")}
        <select id="createTrackSel" aria-label="选择建房赛道">${trackOpts}</select>
      </div>
      <label class="online-ck ol-ai-switch"><input type="checkbox" id="createFillAI" checked><span>🤖 AI 补位</span></label>
      ${s.manualRules ? '<label class="online-ck ol-ai-switch"><input type="checkbox" id="createAllowAutopilot" checked><span>允许智驾</span></label>' : ""}
      <button class="qq-cta-btn ol-create-cta" id="createRoomBtn" type="button"><span>➕ 创建房间</span><em>▸</em></button>
    </div>
    <div class="online-list ol-rooms-list">${roomRows}</div>`;
}

function onLobbyClick(e) {
  const chip = e.target.closest("[data-board-track]");
  if (chip) {
    boardTrackId = chip.getAttribute("data-board-track");
    renderLobbyBody();
    return;
  }
  if (e.target.closest("#createRoomBtn")) {
    const trackId = $("createTrackSel")?.value || "shanghai";
    const fillAI = $("createFillAI")?.checked ?? true;   // 不勾选就没有电脑，纯玩家 PK
    const allowAutopilot = $("createAllowAutopilot")?.checked ?? true;
    conn.send({ t: "room_create", trackId, fillAI, allowAutopilot });
    return;
  }
  const join = e.target.closest("[data-join-room]");
  if (join) conn.send({ t: "room_join", roomId: join.getAttribute("data-join-room") });
}

function onLobbyChange(e) {
  if (e.target.id === "createTrackSel") syncTrackPreview("createTrackPreview", e.target.value);
}

// 服务端错误码 → 人话
function errorText(msg) {
  if (msg.code === "not_all_ready" && msg.msg) return "无法开赛：" + msg.msg;
  const map = {
    not_all_ready: "还有玩家未选车或未就绪，暂时无法开赛",
    already_racing: "比赛已经在进行中",
    not_host: "只有房主可以开赛",
    room_full: "房间已满员",
    spectator_full: "观赛人数已满，稍后再试",
    not_racing: "当前没有正在进行的比赛，无需观战",
    room_not_found: "房间已解散",
    not_in_room: "你已不在房间里，请重新进入",
    not_authed: "连接尚未完成认证，请重新连接",
    already_authed: "连接已认证，无需重复握手",
    invalid_fingerprint: "客户端身份信息无效，请刷新页面重试",
    invalid_track: "赛道无效，请重新选择",
    already_in_room: "你已经在一个房间里，请先退出当前房间",
    rate_limited: "操作太频繁，请稍后再试",
    player_capacity: "服务器玩家容量已满，请稍后再试",
    server_full: "服务器房间数已满，稍后再试",
    start_failed: "开赛失败" + (msg.msg ? "：" + msg.msg : ""),
  };
  return map[msg.code] || ("操作失败：" + (msg.msg || msg.code || "未知错误"));
}

// ---- 房间 ----
// 进房时的自状态同步：
//  1) "选择赛车"下拉默认就选中了一台车，但那只是本地 UI 状态，必须发给服务器，
//     否则别人看到的是"未选车"，开赛校验也过不了；
//  2) 房主补发一次 ready=true —— 新服务端虽然免房主就绪，但这样对旧服务端也兼容，
//     房主永远不会因为"没就绪"卡住开赛。
function syncRoomSelfState(me) {
  if (!room) return;
  // 观赛身份不占发车位：不要自动帮他选车/就绪（否则会挤掉真正参赛的人的可选车型）
  if (me?.spectating) return;
  const mySid = conn.session?.sid || conn.session?.playerId;
  const isHost = room.hostId === mySid;
  const needCar = !me?.carId && autoCarRoomId !== room.id;
  const needReady = isHost && me != null && !me.ready;
  if (!needCar && !needReady) {
    if (me?.carId) autoCarRoomId = room.id;
    return;
  }
  autoCarRoomId = room.id;
  const patch = {};
  if (needCar) {
    const used = new Set(room.players.map(p => p.carId).filter(Boolean));
    const picked = (AI_CONFIGS.find(c => !used.has(c.id)) || AI_CONFIGS[0]).id;
    myCarId = picked;
    patch.carId = picked;
  }
  if (needReady) { myReady = true; patch.ready = true; }
  if (conn.isOpen() && Object.keys(patch).length) conn.send({ t: "room_set", ...patch });
}

function renderRoom() {
  if (!room) return;
  const mySid = conn.session?.sid || conn.session?.playerId;
  const isHost = room.hostId === mySid;
  const me = room.players.find(p => p.id === mySid);
  const iAmSpectating = !!me?.spectating;
  const racers = room.players.filter(p => !p.spectating);
  const viewers = room.players.filter(p => p.spectating);

  const players = racers.map(p => {
    const isHostRow = p.id === room.hostId;
    const isMe = p.id === mySid;
    const num = p.carId ? carNumber(p.carId) : "";
    return `
    <div class="online-row room-player ol-seat-card${isMe ? " is-me" : ""}">
      <b class="ol-rank">${isHostRow ? "👑" : (p.ready ? "✔" : "·")}</b>
      <span class="ol-color" style="background:${p.carId ? carColor(p.carId) : "rgba(255,255,255,.18)"}"></span>
      <div class="ol-seat-main">
        <div class="ol-seat-top">
          <span class="ol-seat-nick">${escapeHtml(p.nickname || "车手")}${isMe ? '<small class="ol-you">YOU</small>' : ""}</span>
          <span class="ol-src ${isHostRow ? "tag-race" : (p.ready ? "ready" : "")}">${isHostRow ? "👑 房主" : (p.ready ? "✔ 已就绪" : "⏳ 未就绪")}</span>
        </div>
        <div class="ol-seat-car">${p.carId ? escapeHtml(carLabel(p.carId)) + `<small class="ol-num">${num}</small>` : '<span class="ol-none">正在挑选赛车…</span>'}</div>
      </div>
    </div>`;
  }).join("") + viewers.map(p => {
    const isMe = p.id === mySid;
    return `
    <div class="online-row room-player ol-seat-card is-viewer${isMe ? " is-me" : ""}">
      <b class="ol-rank">👀</b>
      <span class="ol-color" style="background:rgba(125,211,252,.35)"></span>
      <div class="ol-seat-main">
        <div class="ol-seat-top">
          <span class="ol-seat-nick">${escapeHtml(p.nickname || "车手")}${isMe ? '<small class="ol-you">YOU</small>' : ""}</span>
          <span class="ol-src live">👀 观赛席</span>
        </div>
        <div class="ol-seat-car"><span class="ol-none">观赛中 · 不占发车位</span></div>
      </div>
    </div>`;
  }).join("");

  const track = TRACKS.find(t => t.id === room.trackId);
  const trackOpts = TRACKS.map(t =>
    `<option value="${t.id}" ${t.id === room.trackId ? "selected" : ""}>${t.flag} ${t.name}</option>`).join("");
  const carOpts = AI_CONFIGS.map(c =>
    `<option value="${c.id}" ${c.id === myCarId ? "selected" : ""}>${c.team} · ${c.model} (#${c.number})</option>`).join("");
  const inRace = room.state === "racing" || room.state === "countdown" || room.state === "loading";
  const othersReady = racers.filter(p => p.id !== room.hostId).every(p => p.carId && p.ready);
  const canStart = !inRace && isHost && racers.length > 0 && !!myCarId && othersReady;
  const waitingNames = racers
    .filter(p => p.id !== room.hostId && (!p.carId || !p.ready))
    .map(p => p.nickname || "车手");
  const startReason = inRace
    ? "本场比赛进行中"
    : !myCarId
      ? "请先选择赛车"
      : (waitingNames.length ? `等待 ${waitingNames.join("、")} 就绪` : "全员就绪，开赛！");

  const humanCarIds = new Set(racers.map(p => p.carId).filter(Boolean));
  const aiPool = AI_CONFIGS.filter(c => !isHeavyModelCar(c) || humanCarIds.has(c.id));
  const aiCount = room.fillAI
    ? Math.max(0, Math.min(aiPool.length, (room.maxPlayers || 8) - racers.length))
    : 0;
  const lapsOpts = [0, 1, 2, 3, 5, 8, 10, 15, 20].map(n =>
    `<option value="${n}" ${roomLaps === n ? "selected" : ""}>${n === 0 ? "默认(" + (track?.laps || 3) + "圈)" : n + " 圈"}</option>`).join("");
  const lapsText = roomLaps ? `${roomLaps} 圈` : `默认 ${track?.laps || 3} 圈`;
  const viewerText = viewers.length ? ` · 👀${viewers.length}` : "";
  const autoStartMs = Number(room.autoStartInMs) || 0;
  const autoStartText = autoStartMs > 0 ? ` (${Math.ceil(autoStartMs / 1000)}s)` : "";
  const hasOtherRacers = racers.some(p => p.id !== room.hostId);
  const startBtnHint = hasOtherRacers
    ? "房主无需准备 · 全员就绪 5 秒后自动开始"
    : "单人房主可直接点击开始比赛";

  const hintHtml = iAmSpectating
    ? `<p class="online-error viewer-hint">👀 当前为观赛席位 · 点右下方「加入下一局」回到参赛车位</p>`
    : inRace
      ? `<p class="online-error">⏳ 赛道激战中，可点「观战本场比赛」观看实时画面</p>`
      : autoStartMs > 0
        ? `<p class="online-error viewer-hint">⏱ 全员已就绪 · ${Math.ceil(autoStartMs / 1000)} 秒后自动发车</p>`
        : "";

  const manualOnly = room.allowAutopilot === false;
  const trackSetupHtml = isHost
    ? `<div class="ol-setup-card ol-track-card">
        <div class="ol-track-card-row">
          ${trackPreview(room.trackId, "roomTrackPreview")}
          <div class="ol-track-fields">
            <label class="ol-inline-field"><span>赛道</span><select id="roomTrackSel">${trackOpts}</select></label>
            <div class="ol-inline-split">
              <label class="ol-inline-field"><span>圈数</span><select id="roomLapsSel">${lapsOpts}</select></label>
              <label class="online-ck ol-ai-switch"><input type="checkbox" id="roomFillAI" ${room.fillAI ? "checked" : ""}><span>AI补位</span></label>
            </div>
          </div>
        </div>
        ${conn.session?.manualRules ? `<label class="online-ck ol-ai-switch ol-driving-rule">
          <input type="checkbox" id="roomAllowAutopilot" ${manualOnly ? "" : "checked"} ${inRace ? "disabled" : ""}>
          <span>允许智驾</span><small>${manualOnly ? "所有车手须手动驾驶" : "车手可自行开关"}</small>
        </label>` : ""}
      </div>`
    : `<div class="ol-setup-card ol-track-card is-guest">
        <div class="ol-track-card-row">
          ${trackPreview(room.trackId, "roomTrackPreview")}
          <div class="ol-guest-track">
            <span class="ol-guest-kicker">🏁 本场赛道（房主设定）</span>
            <b>${track ? track.flag + " " + escapeHtml(track.name) : escapeHtml(room.trackId)}</b>
            <small>${lapsText} · ${room.fillAI ? `AI 补位 ${aiCount} 台` : "纯玩家对战"} · ${manualOnly ? "仅手动" : "允许智驾"}</small>
          </div>
        </div>
      </div>`;

  const myCarHtml = iAmSpectating
    ? `<div class="ol-setup-card ol-car-card is-spectating">
        <span class="ol-box-title">👀 观赛模式</span>
        <p class="ol-spec-note">观赛不占用参赛席位，可随时在比赛中自由切换跟随任意车手。</p>
      </div>`
    : `<div class="ol-setup-card ol-car-card">
        <div class="ol-box-head">
          <span class="ol-box-title"><i class="ol-mycar-dot" style="background:${carColor(myCarId)}"></i>我的出战赛车</span>
          ${manualOnly ? '<span class="ol-manual-badge">仅限手动</span>' : `
          <button class="qq-pill-btn ol-auto-pill ${isAutopilotOn() ? "on" : ""}" id="roomAutopilotBtn" type="button"
            title="开启后由算法驾驶你的赛车">🤖 智驾:${isAutopilotOn() ? "开" : "关"}</button>`}
        </div>
        <div class="ol-car-stepper">
          <button type="button" class="ol-step-btn" data-room-car-step="-1" aria-label="上一辆赛车">‹</button>
          <select id="roomCarSel" aria-label="选择出战赛车">${carOpts}</select>
          <button type="button" class="ol-step-btn" data-room-car-step="1" aria-label="下一辆赛车">›</button>
        </div>
      </div>`;

  let primaryActionHtml = "";
  if (iAmSpectating) {
    primaryActionHtml = `<button class="qq-cta-btn ol-main-cta" id="roomJoinNextBtn" type="button" title="回到参赛名单，参加下一局"><span>🏁 加入下一局参赛</span><em>▸</em></button>`;
  } else if (inRace) {
    primaryActionHtml = `<button class="qq-cta-btn ol-main-cta" id="roomSpectateBtn" type="button" title="以观赛身份进入本场比赛观看实时画面"><span>👀 观战本场比赛</span><em>▸</em></button>`;
  } else if (isHost) {
    primaryActionHtml = `<button class="qq-cta-btn qq-cta-fire ol-main-cta" id="roomStartBtn" type="button" ${canStart ? "" : "disabled"} title="${startReason}（${startBtnHint}）"><span>${canStart ? `🏁 开始比赛${autoStartText}` : `⏳ ${startReason}`}</span>${canStart ? "<em>▸</em>" : ""}</button>`;
  } else {
    primaryActionHtml = myReady
      ? `<button class="qq-btn-secondary ol-main-cta is-ready" id="roomReadyBtn" type="button">✔ 已准备就绪（点击取消）</button>`
      : `<button class="qq-cta-btn qq-cta-fire ol-main-cta" id="roomReadyBtn" type="button" title="准备就绪后等待房主发车"><span>✔ 准备就绪</span><em>▸</em></button>`;
  }

  el.roomView.innerHTML = `
    <div class="ol-room-cockpit">
      <div class="ol-cockpit-left">
        <div class="ol-cockpit-head">
          <div class="ol-room-meta-pills">
            <span class="ol-room-badge">🏠 房号 #${escapeHtml(room.id)}</span>
            <span class="ol-room-cap">👥 ${racers.length}/${room.maxPlayers}${viewerText}</span>
            <span class="ol-room-ai">${room.fillAI ? `🤖 AI×${aiCount}` : "纯玩家"}</span>
          </div>
          <button class="qq-pill-btn ol-invite-btn" id="roomShareBtn" type="button" title="复制邀请链接发给好友">🔗 邀请好友</button>
        </div>
        ${hintHtml}
        ${roomError ? `<p class="online-error">⚠️ ${escapeHtml(roomError)}</p>` : ""}
        <div class="online-list ol-players-list">${players}</div>
      </div>

      <div class="ol-cockpit-right">
        ${trackSetupHtml}
        ${myCarHtml}
        <div class="ol-cockpit-actions">
          ${primaryActionHtml}
        </div>
      </div>
    </div>`;
}

function onRoomClick(e) {
  const stepBtn = e.target.closest("[data-room-car-step]");
  if (stepBtn) {
    const dir = Number(stepBtn.getAttribute("data-room-car-step")) || 1;
    const idx = Math.max(0, AI_CONFIGS.findIndex(c => c.id === myCarId));
    const next = AI_CONFIGS[(idx + dir + AI_CONFIGS.length) % AI_CONFIGS.length];
    if (next) {
      myCarId = next.id;
      conn.send({ t: "room_set", carId: myCarId });
      renderRoom();
    }
    return;
  }
  if (e.target.closest("#roomStartBtn")) {
    conn.send({ t: "room_start", laps: roomLaps || undefined });
    return;
  }
  if (e.target.closest("#roomSpectateBtn")) {
    conn.send({ t: "room_spectate", on: true });
    return;
  }
  if (e.target.closest("#roomJoinNextBtn")) {
    conn.send({ t: "room_spectate", on: false });
    return;
  }
  if (e.target.closest("#roomAutopilotBtn")) {
    cb.onOpenAutopilot?.();
    return;
  }
  if (e.target.closest("#roomShareBtn")) {
    if (room) cb.onShareRoom?.(room.id);
    return;
  }
  if (e.target.closest("#roomLeaveBtn")) {
    leaveOnlineRoom();
    return;
  }
  if (e.target.closest("#roomReadyBtn")) {
    myReady = !myReady;
    conn.send(myCarId
      ? { t: "room_set", ready: myReady, carId: myCarId }
      : { t: "room_set", ready: myReady });
  }
}

function onRoomChange(e) {
  const id = e.target.id;
  if (id === "roomTrackSel") {
    syncTrackPreview("roomTrackPreview", e.target.value);
    conn.send({ t: "room_set", trackId: e.target.value });
  }
  else if (id === "roomFillAI") conn.send({ t: "room_set", fillAI: e.target.checked });
  else if (id === "roomAllowAutopilot") conn.send({ t: "room_set", allowAutopilot: e.target.checked });
  else if (id === "roomLapsSel") {
    roomLaps = Number(e.target.value) || 0;
    // 圈数也同步给服务器：非房主要能提前看到房主的设定，而不是开赛才知道
    conn.send({ t: "room_set", laps: roomLaps });
  }
  else if (id === "roomCarSel") {
    myCarId = e.target.value;
    conn.send({ t: "room_set", carId: myCarId });
  }
}

function fmtMs(ms) {
  if (!ms) return "--";
  const m = Math.floor(ms / 60000), s = Math.floor(ms / 1000) % 60, cs = Math.floor(ms / 10) % 100;
  return `${m}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
