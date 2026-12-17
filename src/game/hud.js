function escapeHtml(s) {
  return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
import { M, effectiveLaps } from "../config.js";
import { brakeDecel } from "../car/braking.js";
import { N, currentTrack, pitLane } from "../track/geometry.js";
import { PIT_KMH, bayAt, pitDistance } from "../track/pitLane.js";
import { race, simClock, START_LIGHT_COUNT } from "./race.js";
import { driverLabel, driverCode, carModelLabel, carNumberLabel } from "../ui/labels.js";

const el = {};
let msgTimer = 0;
let isAI = false;
let onSelectCarCallback = null;

export function initHud(aiMode = false, onSelectCar = null) {
  isAI = aiMode;
  onSelectCarCallback = onSelectCar;
  const ids = [
    "lap", "time", "best", "last", "speed", "msg", "msgMain", "msgSub",
    "standingsList", "standingsHint", "carColorDot", "carBadgeName", "carBadgeModel",
    "speedVal", "speedLabel", "slipstream", "gVal", "gLatVal", "gLonVal", "statusPos", "statusLap", "statusTime",
    "statusBest", "statusLast", "soloDriver", "soloCar", "pitNotice"
  ];
  for (const id of ids) {
    el[id] = document.getElementById(id);
  }

  // 必须"跟着模式走"而不是只加不删：否则打过一局在线/对战之后，
  // 回到单人时 #stats / #speedo 仍被 ai-mode 隐藏，排位榜和遥测条却一直挂着
  // （显示的还是上一局的旧数据）
  document.body.classList.toggle("ai-mode", !!isAI);

  if (isAI) {
    // 在排行榜容器上使用一次性事件委托，避免重开比赛重复绑定及触摸设备双触发
    if (el.standingsList && !el.standingsList._bound) {
      el.standingsList._bound = true;
      let lastTapAt = 0;
      const handleRowSelect = (e) => {
        const now = performance.now();
        if (now - lastTapAt < 180) return;
        const row = e.target.closest(".standing-row");
        if (row && onSelectCarCallback) {
          const idx = Number(row.getAttribute("data-idx"));
          if (!isNaN(idx)) {
            lastTapAt = now;
            onSelectCarCallback(idx);
            window.dispatchEvent(new CustomEvent("standingsrowselect", { detail: { idx } }));
          }
        }
      };
      el.standingsList.addEventListener("pointerdown", handleRowSelect);
      el.standingsList.addEventListener("click", handleRowSelect);
    }
  }
}

export function setOnSelectCar(fn) {
  onSelectCarCallback = fn;
}

function setText(node, v) {
  if (node && node._v !== v) { node._v = v; node.textContent = v; }
}

export function updatePitNotice(car) {
  let text = "";
  if (car && pitLane && !car.finished && race.state === "racing") {
    const p = car.pit;
    const side = pitLane.side > 0 ? "右" : "左";
    const reverse = document.body.classList.contains("is-mobile") ? "长按重刹倒车" : "按住 S / ↓ 倒车";
    if (!p) {
      const ahead = pitLane.start - pitDistance(pitLane,car.trackS);
      if (ahead <= 150 && ahead > -30) {
        const dist = ahead > 5 ? " " + Math.ceil(ahead/10)*10 + " m" : "入口";
        text = "PIT IN  ·  " + side + "侧" + dist + "  ·  " + PIT_KMH + " km/h";
      }
    } else if (p.zone === "garage") {
      const parked = p.v>pitLane.front+2.7 && Math.abs(car.speed)<0.07;
      text = String(p.garage).padStart(2,"0") + " 号车库" + (parked ? " 已停稳" : "") + "  ·  " + reverse;
    } else if (p.zone === "apron") {
      text = bayAt(pitLane,p.u)?.closed ? "卷帘门关闭  ·  " + reverse : "对准黄线入库  ·  " + p.limit + " km/h";
    } else if (p.zone === "exit") {
      text = "PIT OUT  ·  向" + (side === "左" ? "右" : "左") + "并线";
    } else {
      text = (p.zone === "entry" ? "PIT IN" : "PIT LANE") + "  ·  限速 " + p.limit + " km/h  ·  " + side + "侧车库";
    }
  }
  setText(el.pitNotice,text);
}

// 属性 / 行内样式 / display 的脏检查版本：
// 逐帧无条件 setAttribute / style.setProperty 会让浏览器每帧做一次样式重算，
// 在 144Hz（单帧预算 6.9ms）下这部分开销非常可观。
function setAttr(node, name, v) {
  if (!node) return;
  node._a || (node._a = Object.create(null));
  if (node._a[name] !== v) { node._a[name] = v; node.setAttribute(name, v); }
}

function setStyle(node, prop, v) {
  if (!node) return;
  node._s || (node._s = Object.create(null));
  if (node._s[prop] !== v) { node._s[prop] = v; node.style.setProperty(prop, v); }
}

function setDisplay(node, v) {
  if (!node || node._disp === v) return;
  node._disp = v;
  node.style.display = v;
}

// 计时塔每行的子节点一次性缓存：原来每帧每行 9 次 querySelector（8 行 = 72 次/帧），
// 144Hz 下就是 10000+ 次 DOM 查询/秒，纯浪费。
function rowRefs(row) {
  if (row._r) return row._r;
  return (row._r = {
    rank: row.querySelector(".standing-rank"),
    bar: row.querySelector(".standing-color-bar"),
    name: row.querySelector(".standing-name"),
    brand: row.querySelector(".standing-brand"),
    seat: row.querySelector(".standing-seat"),
    code: row.querySelector(".standing-code"),
    you: row.querySelector(".standing-you-tag"),
    cam: row.querySelector(".standing-cam-tag"),
    gap: row.querySelector(".standing-gap"),
    car: row.querySelector(".standing-car"),
    best: row.querySelector(".standing-best"),
  });
}

export function fmt(ms) {
  if (ms == null || !isFinite(ms)) return "--:--.--";
  const t = Math.max(0, ms);
  const m = Math.floor(t / 60000);
  const s = Math.floor(t / 1000) % 60;
  const cs = Math.floor(t / 10) % 100;
  return m + ":" + String(s).padStart(2, "0") + "." + String(cs).padStart(2, "0");
}

export function showMsg(main, sub, dur) {
  if (!el.msgMain) return;
  el.msgMain.textContent = main;
  el.msgSub.textContent = sub || "";
  el.msg.classList.add("show");
  msgTimer = dur ? performance.now() + dur : 0;
}

export function hideMsg(force) {
  if (!el.msg) return;
  el.msg.classList.remove("show");
  if (force) { el.msgMain.textContent = ""; el.msgSub.textContent = ""; }
  msgTimer = 0;
}

/* ================= 发车灯架（F1 五组红灯） =================
   灯组数由 race.lights 驱动（单机 tickCountdown / 在线服务端快照），
   这里只做 DOM 渲染，不参与任何计时。 */
let lightCols = null;      // [[dot, dot], ...]：每组上下两盏
let lightShown = -1;       // 当前已渲染的灯组数（脏检查）

function ensureLights() {
  if (lightCols) return true;
  const box = document.getElementById("startLights");
  if (!box) return false;
  box.innerHTML = "";
  lightCols = [];
  for (let i = 0; i < START_LIGHT_COUNT; i++) {
    const col = document.createElement("div");
    col.className = "sl-col";
    const top = document.createElement("i");
    const bottom = document.createElement("i");
    col.appendChild(top);
    col.appendChild(bottom);
    box.appendChild(col);
    lightCols.push([top, bottom]);
  }
  return true;
}

// lit = 已点亮的灯组数（0 = 全灭）。灯架保持可见，收起由 hideStartLights 负责。
export function showStartLights(lit) {
  if (!ensureLights()) return;
  const box = document.getElementById("startLights");
  const n = Math.max(0, Math.min(START_LIGHT_COUNT, lit | 0));
  box.classList.add("show");
  if (lightShown === n) return;
  lightShown = n;
  for (let i = 0; i < START_LIGHT_COUNT; i++) {
    const on = i < n;
    lightCols[i][0].classList.toggle("on", on);
    lightCols[i][1].classList.toggle("on", on);
  }
}

export function hideStartLights() {
  const box = document.getElementById("startLights");
  if (box) box.classList.remove("show");
  lightShown = -1;
  if (lightCols) {
    for (const c of lightCols) { c[0].classList.remove("on"); c[1].classList.remove("on"); }
  }
}

export function msgText() {
  return el.msgMain ? el.msgMain.textContent : "";
}

// msgTimer 到期自动隐藏
export function tickMsg(now) {
  if (msgTimer && now > msgTimer && race.state !== "finished") hideMsg(false);
}

export function updateSpeedHUD(car) {
  if (!car) return;
  setText(isAI ? el.speedVal : el.speed, String(Math.round(Math.abs(car.speed) / M * 3.6)));
  const label = isAI ? el.slipstream : el.speedLabel;
  const live = race.state === "racing" && !car.finished;
  const reduction = live ? Math.round((car.slipstream || 0) * 100) : 0;
  const braking = car.braking || car.inBrake;
  let warning = "";
  if (live && braking && car.brakeLock > 0.35) {
    warning = "前轮抱死";
  } else if (braking && reduction && !car.perf?.chassis) {
    const clean = brakeDecel(car.perf, car.speed);
    const loss = Math.round(100 * (1 - brakeDecel(car.perf, car.speed, car.slipstream) / clean));
    if (loss > 0) warning = `尾流 · 制动 −${loss}%`;
  }
  label?.classList.toggle("brake-warning", !!warning);
  const normal = isAI ? (reduction && !braking ? `尾流减阻 ${reduction}%` : "") : "SPEED";
  setText(label, warning || normal);
}

// 单人模式 HUD
export function updateHUD(car) {
  if (!car) return;
  updateSpeedHUD(car);
  const maxLaps = effectiveLaps(currentTrack?.laps);
  setText(el.lap, Math.min(car.lap || race.lap, maxLaps) + "/" + maxLaps);
  let t = 0;
  // 与圈速同源：用模拟时钟，倍速下也显示真实比赛用时
  if (race.state === "racing") t = Math.max(0, simClock - (car.raceStart || race.raceStart || 0));
  else if (race.state === "finished") t = car.total || race.total;
  setText(el.time, fmt(t));
  setText(el.best, fmt(car.best || race.best));
  setText(el.last, fmt(car.last || race.last));
  setText(el.soloDriver, driverLabel(car));
  setText(el.soloCar, carModelLabel(car));
}

// F1 计时塔的差距列：同圈用实时距离估算，完赛车用总用时差，落后整圈直接标 LAP。
function fmtGapSeconds(sec) {
  if (!isFinite(sec) || sec < 0) return "—";
  if (sec >= 60) {
    return `+${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
  }
  return `+${sec.toFixed(1)}s`;
}

function gapText(ahead, car, rank) {
  if (car.retired) return "OUT";
  if (rank === 0) return car.finished ? "WINNER" : "LEADER";
  if (car.finished && ahead.finished) {
    return `+${fmt(Math.max(0, (car.total || 0) - (ahead.total || 0)))}`;
  }
  if (car.finished || ahead.finished) return "—";
  const dist = (ahead.raceDist ?? 0) - (car.raceDist ?? 0);
  if (!isFinite(dist) || dist <= 0.5) return "—";
  const lapLen = currentTrack?.length || 5000;
  if (dist >= lapLen) return `+${Math.floor(dist / lapLen)} LAP`;
  const speed = Math.max(12, (Math.abs(ahead.speed || 0) + Math.abs(car.speed || 0)) / 2);
  return fmtGapSeconds(dist / speed);
}

// 稳定 DOM：只在数量不匹配或结构过期时初始化，避免每帧 innerHTML 导致点击事件断触
function ensureStandingRows(count) {
  if (!el.standingsList) return [];
  let rows = Array.from(el.standingsList.children);
  const needsRebuild = rows.length !== count || rows.some(r => !r.querySelector(".standing-main"));
  if (needsRebuild) {
    el.standingsList.innerHTML = "";
    rows = [];
    for (let i = 0; i < count; i++) {
      const row = document.createElement("div");
      row.className = "standing-row";
      row.innerHTML = `
        <span class="standing-rank">P1</span>
        <span class="standing-color-bar"></span>
        <div class="standing-main">
          <div class="standing-top">
            <span class="standing-name">DRIVER</span>
            <span class="standing-brand">CAR</span>
            <span class="standing-seat"></span>
            <span class="standing-code"></span>
            <span class="standing-you-tag">YOU</span>
            <span class="standing-cam-tag">● CAM</span>
            <span class="standing-gap">—</span>
          </div>
          <div class="standing-bottom">
            <span class="standing-car">CAR</span>
            <span class="standing-best">--:--.--</span>
          </div>
        </div>
      `;
      el.standingsList.appendChild(row);
      rows.push(row);
    }
  }
  return rows;
}

// AI 模式多车计时塔与选中赛车遥测更新
export function updateAIHUD(cars, focusIndex, onSelectCar) {
  if (!isAI || !cars || cars.length === 0) return;
  if (onSelectCar) onSelectCarCallback = onSelectCar;

  const activeCar = cars[focusIndex] || cars[0];

  // 按赛道连续里程排序（完赛按总用时，未完赛按里程）
  const getScore = (c) => {
    if (c.finished) return 10000000 - (c.total || 0);
    return c.raceDist != null ? c.raceDist : -9999;
  };
  const sorted = [...cars].map((car, originalIdx) => ({ car, originalIdx })).sort((a, b) => {
    const diff = getScore(b.car) - getScore(a.car);
    if (Math.abs(diff) > 0.001) return diff;
    return a.originalIdx - b.originalIdx;
  });
  const focusRank = sorted.findIndex(x => x.originalIdx === focusIndex);

  // 1. 更新当前赛车遥测状态与 G 值
  setText(el.carBadgeName, driverLabel(activeCar));
  setText(el.carBadgeModel, carModelLabel(activeCar));
  if (el.carColorDot) el.carColorDot.style.backgroundColor = activeCar.color || "#ff3b3b";
  setText(el.statusPos, focusRank >= 0 ? `P${focusRank + 1}` : "P—");
  updateSpeedHUD(activeCar);

  const gTotal = activeCar.gTotal || 0;
  setText(el.gVal, gTotal.toFixed(1));
  if (el.gVal) {
    el.gVal.className = gTotal > 3.2 ? "g-high" : (gTotal > 1.8 ? "g-mid" : "");
  }
  setText(el.gLatVal, `${(activeCar.gLat || 0).toFixed(1)}G`);
  const gLonVal = activeCar.gLon || 0;
  setText(el.gLonVal, `${gLonVal >= 0 ? "+" : ""}${gLonVal.toFixed(1)}G`);

  const maxLaps = effectiveLaps(currentTrack?.laps);
  setText(el.statusLap, `${Math.min(activeCar.lap || 1, maxLaps)}/${maxLaps}`);
  let t = 0;
  if (race.state === "racing") t = Math.max(0, simClock - (activeCar.raceStart || race.raceStart || 0));
  else if (activeCar.finished) t = activeCar.total;
  setText(el.statusTime, fmt(t));
  setText(el.statusBest, fmt(activeCar.best));
  setText(el.statusLast, fmt(activeCar.last));

  // 2. 更新右上角 F1 计时塔
  if (!el.standingsList) return;

  const leader = sorted[0]?.car;
  if (leader && el.standingsHint) {
    const lapNo = Math.min(leader.lap || 1, maxLaps);
    setText(el.standingsHint, `LAP ${lapNo}/${maxLaps}`);
  }

  // 找出全场最快圈速（紫色高亮显示）
  let overallBest = Infinity;
  for (const c of cars) {
    if (c.best && c.best < overallBest) overallBest = c.best;
  }

  const rows = ensureStandingRows(sorted.length);
  for (let rank = 0; rank < sorted.length; rank++) {
    const item = sorted[rank];
    const c = item.car;
    const isFocus = item.originalIdx === focusIndex;
    const row = rows[rank];
    const r = rowRefs(row);

    setAttr(row, "data-idx", String(item.originalIdx));
    row.classList.toggle("active", isFocus);
    row.classList.toggle("is-player", !!c.isPlayer);
    row.classList.toggle("out", !!c.retired);
    row.classList.toggle("pos-1", rank === 0);
    row.classList.toggle("pos-2", rank === 1);
    row.classList.toggle("pos-3", rank === 2);
    setStyle(row, "--team-color", c.color || "#e10600");

    setText(r.rank, `P${rank + 1}`);
    setStyle(r.bar, "background-color", c.color || "#ff4a5e");

    const name = driverLabel(c);
    const model = carModelLabel(c);
    setText(r.name, name);
    setAttr(r.name, "title", `${name} · ${model}`);
    setText(r.brand, model);
    setAttr(r.brand, "title", `${model} · ${name}`);
    // 一号车 / 二号车标：vs 模式同队双车一眼分清主将与队友（观战/在线单车参赛时 seat = 0，不显示）
    const seatText = c.seat === 1 ? "1号" : c.seat === 2 ? "2号" : "";
    setText(r.seat, seatText);
    r.seat?.classList.toggle("second", c.seat === 2);
    // 显示时清空行内 display，让窄屏媒体查询能把它藏掉（行内样式会盖过 CSS）
    setDisplay(r.seat, seatText ? "" : "none");
    if (seatText) setAttr(r.seat, "title", c.seat === 1 ? "一号车（车队主将）" : "二号车（同队队友）");
    setText(r.code, c.retired ? "OUT" : (driverCode(c) || carNumberLabel(c)));
    setDisplay(r.you, c.isPlayer ? "inline-block" : "none");
    setDisplay(r.cam, isFocus ? "inline-block" : "none");
    setText(r.car, model);

    setText(r.gap, gapText(sorted[rank - 1]?.car, c, rank));
    r.gap?.classList.toggle("leader", rank === 0);

    if (c.best) {
      setText(r.best, fmt(c.best));
      r.best?.classList.toggle("purple", c.best === overallBest);
    } else {
      setText(r.best, "--:--.--");
      r.best?.classList.remove("purple");
    }
  }
}
