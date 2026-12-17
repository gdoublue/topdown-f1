// 在线聊天面板（QQ 飞车手游风格 · PC 端左下玻璃面板 + 手机端单行弹幕胶囊 / 顶置防遮挡抽屉）：
//  · 大厅：只有全局频道（服务器广播给所有在线会话）
//  · 房间 / 比赛中：可一键切换发送范围「🌐 全局 / 🏠 房间」
//  · 手机端默认收起为轻量单行胶囊（实时滚动最新一条发言 + 未读气泡），绝不遮挡房间列表或驾驶视野；
//    点击胶囊展开顶置聊天抽屉（避开手机底部虚拟键盘遮挡），点空白处或收起键恢复胶囊。
//  · 输入框内的按键一律 stopPropagation：防止打字时误触 R 重开、T 换赛道、Esc 退出等快捷键。
import { conn } from "../net/connection.js";
import { detectMobileUI } from "./menu/menuData.js";

const MAX_LINES = 16;     // 聊天记录保留最近 16 条

let root = null, logEl = null, inputEl = null, scopeSel = null, scopeTagEl = null;
let scopePillsEl = null, miniBarEl = null, miniScopeEl = null, miniPreviewEl = null, unreadEl = null;
let toggleEl = null, sendBtn = null, lobbyChatBtn = null;
let inRoom = false;
let bound = false;
let wantVisible = false;      // 主流程是否处于在线流程（真正显示还要 conn 已连上）
let entries = [];             // { kind:"msg"|"sys", scope, nick, text, ts, mine }
let unreadCount = 0;

const $ = (id) => document.getElementById(id);

function isMobileChatViewport() {
  if (typeof window === "undefined") return false;
  if (document.body.classList.contains("is-mobile")) return true;
  if (detectMobileUI()) return true;
  return window.innerWidth <= 960;
}

function currentScope() {
  return inRoom && scopeSel?.value === "room" ? "room" : "global";
}

function setScopeValue(nextScope) {
  const s = inRoom && nextScope === "room" ? "room" : "global";
  if (scopeSel) scopeSel.value = s;
  syncScopeUi();
  requestHistory(s);
}

function syncScopeUi() {
  const cur = currentScope();
  if (scopeSel) {
    scopeSel.classList.toggle("hidden", !inRoom);
    scopeSel.value = cur;
  }
  if (scopePillsEl) {
    scopePillsEl.classList.toggle("hidden", !inRoom);
    scopePillsEl.querySelectorAll("[data-scope]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-scope") === cur);
    });
  }
  scopeTagEl?.classList.toggle("hidden", inRoom);
  if (miniScopeEl) {
    miniScopeEl.textContent = cur === "room" ? "房间" : "全局";
    miniScopeEl.classList.toggle("is-room", cur === "room");
  }
}

function syncToggleLabel() {
  if (!toggleEl || !root) return;
  const collapsed = root.classList.contains("collapsed");
  toggleEl.textContent = isMobileChatViewport()
    ? (collapsed ? "展开" : "✕ 收起")
    : (collapsed ? "+" : "—");
}

function setCollapsed(collapsed) {
  if (!root) return;
  root.classList.toggle("collapsed", !!collapsed);
  lobbyChatBtn?.setAttribute("aria-expanded", String(!collapsed));
  if (!collapsed) {
    unreadCount = 0;
    syncUnreadUi();
    if (logEl) logEl.scrollTop = logEl.scrollHeight;
  } else {
    inputEl?.blur();
  }
  syncToggleLabel();
  syncHelpOffset();
}

function syncUnreadUi() {
  if (!unreadEl) return;
  unreadEl.textContent = unreadCount > 9 ? "9+" : String(unreadCount);
  unreadEl.classList.toggle("hidden", unreadCount <= 0);
  const badge = lobbyChatBtn?.querySelector("b");
  if (badge) {
    badge.textContent = unreadEl.textContent;
    badge.hidden = !unreadCount;
  }
}

function syncMiniPreview() {
  if (!miniPreviewEl) return;
  if (!entries.length) {
    miniPreviewEl.textContent = "点击打开车手聊天…";
    return;
  }
  const last = entries[entries.length - 1];
  if (last.kind === "sys") {
    miniPreviewEl.textContent = last.text;
  } else {
    miniPreviewEl.textContent = `${last.nick}: ${last.text}`;
  }
}

// 面板展开时才把左下角操作说明顶上去
function syncHelpOffset() {
  const expanded = !!root && !root.classList.contains("hidden") && !root.classList.contains("collapsed");
  document.body.classList.toggle("chat-on", expanded);
}

// 只有真的连上服务器（收到 welcome 且连接未断）才显示面板
function syncVisible() {
  if (!root) return;
  const show = wantVisible && conn.isOpen();
  const wasHidden = root.classList.contains("hidden");
  root.classList.toggle("hidden", !show);
  lobbyChatBtn?.classList.toggle("hidden", !show);
  // 在房间内从顶栏展开聊天，避免左下角的窗口盖住赛车和操作区。
  if (show && wasHidden && (isMobileChatViewport() || $("startModal")?.classList.contains("open"))) {
    setCollapsed(true);
  } else {
    syncToggleLabel();
    syncHelpOffset();
  }
}

function fmtTime(ts) {
  const d = new Date(Number(ts) || Date.now());
  if (Number.isNaN(d.getTime())) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

function buildLine(e) {
  const line = document.createElement("div");
  const time = document.createElement("span");
  time.className = "chat-time";
  time.textContent = fmtTime(e.ts);

  if (e.kind === "sys") {
    line.className = "chat-line sys";
    line.append(time, document.createTextNode(e.text));
    return line;
  }

  line.className = "chat-line " + (e.scope === "room" ? "room" : "global") + (e.mine ? " mine" : "");
  const tag = document.createElement("span");
  tag.className = "chat-tag";
  tag.textContent = e.scope === "room" ? "[房间]" : "[全局]";
  const name = document.createElement("b");
  name.textContent = e.nick;
  const body = document.createElement("span");
  body.textContent = e.text;
  line.append(time, tag, name, body);
  return line;
}

function renderLog() {
  if (!logEl) return;
  logEl.textContent = "";
  for (const e of entries) logEl.appendChild(buildLine(e));
  logEl.scrollTop = logEl.scrollHeight;
  syncMiniPreview();
}

function trim() {
  if (entries.length > MAX_LINES) entries = entries.slice(-MAX_LINES);
}

function pushEntry(entry, { countUnread = false } = {}) {
  entries.push(entry);
  trim();
  if (countUnread && root?.classList.contains("collapsed") && entry.kind === "msg" && !entry.mine) {
    unreadCount++;
    syncUnreadUi();
  }
  renderLog();
}

export function pushSystemChat(text) {
  if (!text) return;
  pushEntry({ kind: "sys", text, ts: Date.now() }, { countUnread: false });
}

function send() {
  const text = (inputEl?.value || "").trim();
  if (!text) return;
  if (!conn.isOpen()) {
    pushSystemChat("⚠️ 未连接服务器，消息没有发出");
    return;
  }
  conn.send({ t: "chat", scope: currentScope(), text });
  inputEl.value = "";
  // 手机端发送完毕自动失焦收起虚拟键盘，避免键盘一直占着半个横屏
  if (isMobileChatViewport()) {
    inputEl.blur();
  }
}

function mySid() {
  return conn.session?.sid || conn.session?.playerId;
}

function toEntry(m, fallbackScope) {
  if (m.sys) {
    return {
      kind: "sys",
      scope: (m.scope || fallbackScope) === "room" ? "room" : "global",
      text: String(m.text || ""),
      ts: Number(m.ts) || Date.now(),
    };
  }
  return {
    kind: "msg",
    scope: (m.scope || fallbackScope) === "room" ? "room" : "global",
    nick: m.from?.nickname || "车手",
    text: String(m.text || ""),
    ts: Number(m.ts) || Date.now(),
    mine: !!mySid() && m.from?.sid === mySid(),
  };
}

function onChatMessage(m) {
  if (!m || !m.text) return;
  pushEntry(toEntry(m, "global"), { countUnread: true });
}

function onChatHistory(m) {
  const scope = m.scope === "room" ? "room" : "global";
  const items = Array.isArray(m.items) ? m.items : [];
  const hist = items
    .map(it => toEntry(it, scope))
    .filter(e => e.text);
  entries = entries.filter(e => e.scope !== scope || (e.kind === "sys" && !e.scope));
  entries = [...hist, ...entries].sort((a, b) => (a.ts || 0) - (b.ts || 0));
  trim();
  renderLog();
}

function requestHistory(scope) {
  if (!conn.isOpen()) return;
  conn.send({ t: "chat_history_req", scope: scope === "room" ? "room" : "global" });
}

export function setChatRoom(isRoom) {
  const next = !!isRoom;
  if (next !== inRoom && scopeSel) scopeSel.value = next ? "room" : "global";
  inRoom = next;
  syncScopeUi();
  requestHistory(currentScope());
}

export function showChat(visible) {
  wantVisible = !!visible;
  syncVisible();
  if (wantVisible) requestHistory(currentScope());
}

export function initChatPanel() {
  if (bound) return;
  root = $("chatPanel");
  if (!root) return;
  bound = true;

  logEl = $("chatLog");
  inputEl = $("chatInput");
  scopeSel = $("chatScope");
  scopePillsEl = $("chatScopePills");
  scopeTagEl = $("chatScopeTag");
  miniBarEl = $("chatMiniBar");
  miniScopeEl = $("chatMiniScope");
  miniPreviewEl = $("chatMiniPreview");
  unreadEl = $("chatUnreadBadge");
  toggleEl = $("chatToggle");
  lobbyChatBtn = $("lobbyChatBtn");
  sendBtn = $("chatSend");

  // 初始若为手机视口，直接设为收起胶囊态
  if (isMobileChatViewport()) {
    root.classList.add("collapsed");
  }

  sendBtn?.addEventListener("click", send);

  scopeSel?.addEventListener("change", () => {
    syncScopeUi();
    requestHistory(currentScope());
  });

  scopePillsEl?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-scope]");
    if (!btn) return;
    setScopeValue(btn.getAttribute("data-scope"));
  });

  miniBarEl?.addEventListener("click", (e) => {
    e.stopPropagation();
    setCollapsed(false);
  });

  toggleEl?.addEventListener("click", (e) => {
    e.stopPropagation();
    setCollapsed(!root.classList.contains("collapsed"));
  });
  lobbyChatBtn?.addEventListener("click", () => setCollapsed(!root.classList.contains("collapsed")));

  // 手机端：聊天抽屉展开时点击面板外部任意区域，自动收起回单行胶囊，绝不阻碍点房间按钮或开车
  document.addEventListener("pointerdown", (e) => {
    if (!root || root.classList.contains("hidden") || root.classList.contains("collapsed")) return;
    if (lobbyChatBtn?.contains(e.target)) return;
    if (!isMobileChatViewport() && !$("startModal")?.classList.contains("open")) return;
    if (!root.contains(e.target)) {
      setCollapsed(true);
    }
  }, { passive: true });

  window.addEventListener("resize", () => {
    syncToggleLabel();
  });

  inputEl?.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") { e.preventDefault(); send(); }
    else if (e.key === "Escape") {
      e.preventDefault();
      inputEl.blur();
      if (isMobileChatViewport()) setCollapsed(true);
    }
  });

  conn.on("chat", onChatMessage);
  conn.on("chat_history", onChatHistory);
  conn.on("chat_slow", () => pushSystemChat("⚠️ 发送太快了，稍等一下再发"));
  conn.on("welcome", () => {
    syncVisible();
    pushSystemChat("已连接服务器 · 大厅为全局频道，进房后可切房间频道");
  });
  conn.on("_closed", () => syncVisible());

  syncScopeUi();
  syncToggleLabel();
  syncVisible();
}
