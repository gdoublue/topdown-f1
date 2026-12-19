// 赛车渲染：以"米"为单位绘制（车宽 2m、车长 5.6m），再按 M 缩放到世界
import { M } from "../config.js";
import { TAU, rrect } from "../utils.js";
import { KART } from "./handling.js";
import { KART_POSE, kartLeanTarget, kartPitchTarget } from "./kartPose.js";
import { KART_EXHAUST, kartJetPower } from "./kartEffects.js";

// 赛车涂装配色表：键为车型代号（与 AI_CONFIGS 的 livery 字段对应）
// 每个条目的 color 必须与 carConfigs.js 对应品牌的 color 完全一致（品牌主色唯一来源）。
export const CAR_LIVERIES = {
  ferrari: {           // 法拉利 SF-24 · 品牌色 #ff3b3b
    color: "#ff3b3b",
    grad: ["#ff6b6b", "#e02424", "#991b1b"],
    side: "#b91c1c",
    wing: "#e02424",
    stripe: "rgba(255,255,255,.9)",
    helmet: "#ffd166",
    num: "16",
    numColor: "#ffffff"
  },
  redbull: {           // 红牛 RB20 · 品牌色 #00b4d8
    color: "#00b4d8",
    grad: ["#38bdf8", "#0284c7", "#075985"],
    side: "#0369a1",
    wing: "#f59e0b",
    stripe: "rgba(255,255,255,.9)",
    helmet: "#ef4444",
    num: "1",
    numColor: "#ffffff"
  },
  aston: {             // 阿斯顿·马丁 AMR24 · 品牌色 #10b981
    color: "#10b981",
    grad: ["#34d399", "#059669", "#064e3b"],
    side: "#047857",
    wing: "#a3e635",
    stripe: "rgba(255,255,255,.9)",
    helmet: "#f97316",
    num: "14",
    numColor: "#ffffff"
  },
  mercedes: {          // 梅奔 W15 · 品牌色 #e2e8f0
    color: "#e2e8f0",
    grad: ["#f8fafc", "#94a3b8", "#475569"],
    side: "#06b6d4",
    wing: "#06b6d4",
    stripe: "rgba(6,182,212,.95)",
    helmet: "#38bdf8",
    num: "44",
    numColor: "#0f172a"
  },
  su7ultra: {          // 小米 SU7 Ultra（灼烈黄）· 街车车体 · 品牌色 #f5c518
    body: "road",      // road = 封闭座舱街车渲染，与 F1 开放式车体区分
    color: "#f5c518",
    grad: ["#fde047", "#f5c518", "#a16207"],
    side: "#ca8a04",
    wing: "#0a0a0a",
    stripe: "rgba(15,23,42,.9)",
    helmet: "#0ea5e9",
    num: "7",
    numColor: "#0f172a"
  },
  yangwang: {          // 仰望 U9X（曜石黑金）· 街车车体 · 品牌色 #f59e0b
    body: "road",
    color: "#f59e0b",
    grad: ["#475569", "#1e293b", "#020617"],
    side: "#b45309",
    wing: "#f59e0b",
    stripe: "rgba(245,158,11,.92)",
    helmet: "#f43f5e",
    num: "9",
    numColor: "#fbbf24"
  },
  cyber: {             // Ai Motor Cyber · 品牌色 #a855f7
    color: "#a855f7",
    grad: ["#c084fc", "#a855f7", "#581c87"],
    side: "#7c3aed",
    wing: "#f59e0b",
    stripe: "rgba(255,255,255,.9)",
    helmet: "#ef4444",
    num: "55",
    numColor: "#ffffff"
  },
  offroad: {           // 越野卡车 TRAIL RIG · 高底盘方盒子车体 · 品牌色 #c2551d
    body: "truck",
    color: "#c2551d",
    grad: ["#e08a4a", "#c2551d", "#6b2f10"],
    side: "#8a3d13",
    wing: "#2c3238",
    stripe: "rgba(240,240,240,.9)",
    helmet: "#ffd166",
    num: "23",
    numColor: "#f5f6f8"
  },
  kart: {
    body: "kart",
    color: "#009df5",
    grad: ["#7fe5ff", "#009df5", "#0168d2"],
    side: "#0168d2",
    wing: "#009df5",
    stripe: "#ffe000",
    helmet: "#33313a",
    num: "8",
    numColor: "#111932"
  },
};

/* ================= 同款车区分涂装（仅车号，不改品牌主色） =================
  同场出现多辆同车型时，颜色必须严格跟随品牌：车身渐变、主色、侧箱、尾翼、
  头盔等全部沿用 CAR_LIVERIES[liveryKey] 的品牌配色，只通过车号区分各台车。
  seed 保证联机时同一台车在任意客户端算出的号码一致。 */
const LIVERY_NUM_POOL = ["1", "16", "44", "55", "11", "81", "4", "63", "7", "9", "23", "77"];

// 稳定种子：同一台车（sid / 车号）在任何客户端算出的涂装必须完全一样，
// 否则联机时"自己屏幕上是青色车、别人屏幕上是紫色车"。
function hashSeed(v) {
  const s = String(v ?? "");
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
// mulberry32：小而稳的确定性伪随机数发生器（同种子 → 同序列）
function mulberry32(a) {
  let t0 = a >>> 0;
  return function () {
    t0 = (t0 + 0x6D2B79F5) >>> 0;
    let t = t0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// seed == null → 真随机（单机）；给 seed 则确定性生成（联机，靠 sid 对齐）
export function getRandomPartLivery(slotIdx = 0, defaultNum = null, seed = null, liveryKey = "ferrari") {
  const base = CAR_LIVERIES[liveryKey] || CAR_LIVERIES.ferrari;
  const rnd = seed == null ? Math.random : mulberry32(hashSeed(seed));
  const num = defaultNum || LIVERY_NUM_POOL[Math.floor(rnd() * LIVERY_NUM_POOL.length)] || String(slotIdx + 1);
  return {
    ...base,
    grad: [...base.grad],
    color: base.color,       // 品牌主色，禁止随机
    num,
  };
}

export function drawCar(g, car, liveryKey = "ferrari") {
  const baseLivery = CAR_LIVERIES[car.livery || liveryKey] || CAR_LIVERIES.ferrari;
  const livery = car.customLivery ? { ...baseLivery, ...car.customLivery } : baseLivery;

  g.save();
  g.translate(car.x, car.y);
  g.rotate(car.angle);
  g.scale(M, M);          // 之后全部使用米

  // 落地阴影
  g.save();
  g.translate(0.08, 0.1);
  g.fillStyle = "rgba(0,0,0,.30)";
  g.beginPath();
  const kart = livery.body === "kart";
  g.ellipse(0, 0, kart ? KART.halfLength : 2.9, kart ? KART.rearZ + KART.rearW / 2 : .95, 0, 0, TAU);
  g.fill();
  g.restore();

  if (kart) {
    drawKartBody(g, car, livery);
    g.restore();
    return;
  }

  // 街车车体（量产电车超跑）：封闭座舱、贯穿式尾灯，与 F1 开放式车体明显区分
  if (livery.body === "road") {
    drawRoadBody(g, car, livery);
    g.restore();
    return;
  }
  // 越野卡车：高底盘方盒子车体 + 外露越野胎
  if (livery.body === "truck") {
    drawTruckBody(g, car, livery);
    g.restore();
    return;
  }

  // 尾翼
  g.fillStyle = "#1c222a";
  rrect(g, -2.82, -0.74, 0.5, 1.48, 0.06); g.fill();
  g.fillStyle = livery.wing;
  rrect(g, -2.88, -0.76, 0.55, 0.17, 0.05); g.fill();
  rrect(g, -2.88, 0.59, 0.55, 0.17, 0.05); g.fill();

  // 刹车灯（本地车看物理状态，远端车看快照中继的踏板输入）
  if (car.braking || car.inBrake > 0) {
    g.fillStyle = "rgba(255,60,60,.35)";
    rrect(g, -3.05, -0.52, 0.46, 0.32, 0.1); g.fill();
    rrect(g, -3.05, 0.2, 0.46, 0.32, 0.1); g.fill();
    g.fillStyle = "#ff3b3b";
    rrect(g, -2.8, -0.48, 0.24, 0.26, 0.06); g.fill();
    rrect(g, -2.8, 0.22, 0.24, 0.26, 0.06); g.fill();
  }

  // 轮胎
  const tyre = (cx, cy, w, l, rot) => {
    g.save();
    g.translate(cx, cy);
    g.rotate(rot || 0);
    g.fillStyle = "#14181d";
    rrect(g, -l / 2, -w / 2, l, w, 0.09); g.fill();
    g.fillStyle = "rgba(255,255,255,.18)";
    rrect(g, -l / 2 + 0.07, -w / 2 + 0.055, l - 0.14, 0.08, 0.03); g.fill();
    g.restore();
  };
  tyre(-1.75, -0.79, 0.42, 0.74, 0);
  tyre(-1.75, 0.79, 0.42, 0.74, 0);
  tyre(1.75, -0.77, 0.36, 0.62, car.steer * 0.5);
  tyre(1.75, 0.77, 0.36, 0.62, car.steer * 0.5);

  // 车身
  const grad = g.createLinearGradient(0, -0.55, 0, 0.55);
  grad.addColorStop(0, livery.grad[0]);
  grad.addColorStop(0.42, livery.grad[1]);
  grad.addColorStop(1, livery.grad[2]);
  g.beginPath();
  g.moveTo(2.8, -0.12);
  g.bezierCurveTo(2.3, -0.2, 1.4, -0.3, 0.4, -0.36);
  g.lineTo(-0.9, -0.42);
  g.lineTo(-2.1, -0.5);
  g.lineTo(-2.45, -0.47);
  g.lineTo(-2.45, 0.47);
  g.lineTo(-2.1, 0.5);
  g.lineTo(-0.9, 0.42);
  g.lineTo(0.4, 0.36);
  g.bezierCurveTo(1.4, 0.3, 2.3, 0.2, 2.8, 0.12);
  g.closePath();
  g.fillStyle = grad;
  g.fill();
  g.strokeStyle = "rgba(0,0,0,.35)";
  g.lineWidth = 0.03;
  g.stroke();

  // 侧箱
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(0.7, -0.34 * s);
    g.lineTo(-0.3, -0.42 * s);
    g.lineTo(-1.1, -0.52 * s);
    g.lineTo(-1.65, -0.5 * s);
    g.lineTo(-1.4, -0.36 * s);
    g.closePath();
    g.fillStyle = livery.side;
    g.fill();
    g.strokeStyle = "rgba(255,255,255,.22)";
    g.lineWidth = 0.025;
    g.stroke();
  }

  // 车头白色/高光装饰条
  g.fillStyle = livery.stripe;
  rrect(g, 1.25, -0.07, 1.1, 0.14, 0.07); g.fill();

  // 座舱 / 头盔
  g.fillStyle = "#0f1318";
  g.beginPath();
  g.ellipse(-0.45, 0, 0.62, 0.3, 0, 0, TAU);
  g.fill();
  g.strokeStyle = "#2b333d";
  g.lineWidth = 0.05;
  g.beginPath();
  g.ellipse(-0.45, 0, 0.6, 0.32, 0, 0, TAU);
  g.stroke();
  g.fillStyle = livery.helmet;
  g.beginPath();
  g.arc(0.12, 0, 0.2, 0, TAU);
  g.fill();
  g.fillStyle = "#1b2027";
  rrect(g, 0.2, -0.15, 0.16, 0.3, 0.05); g.fill();

  // 车身号码
  g.save();
  g.rotate(Math.PI / 2);
  g.fillStyle = livery.numColor;
  g.font = "bold 0.45px sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(car.number || livery.num, 0, 1.1);
  g.restore();

  // 前翼
  g.fillStyle = "#1c222a";
  rrect(g, 2.28, -0.92, 0.42, 1.84, 0.05); g.fill();
  g.fillStyle = livery.wing;
  rrect(g, 2.62, -0.92, 0.1, 1.84, 0.03); g.fill();
  g.fillStyle = "#1c222a";
  rrect(g, 2.22, -1.0, 0.5, 0.14, 0.04); g.fill();
  rrect(g, 2.22, 0.86, 0.5, 0.14, 0.04); g.fill();

  g.restore();
}

// 街车（量产电车超跑）车体：封闭式玻璃座舱、贯穿式尾灯、鸭尾扰流，
// 无前翼/侧箱/头盔，与 F1 开放式车体形成明显视觉区分
function drawRoadBody(g, car, livery) {
  // 轮胎（比 F1 略窄，收入轮拱）
  const tyre = (cx, cy, w, l, rot) => {
    g.save();
    g.translate(cx, cy);
    g.rotate(rot || 0);
    g.fillStyle = "#14181d";
    rrect(g, -l / 2, -w / 2, l, w, 0.09); g.fill();
    g.fillStyle = "rgba(255,255,255,.18)";
    rrect(g, -l / 2 + 0.07, -w / 2 + 0.055, l - 0.14, 0.08, 0.03); g.fill();
    g.restore();
  };
  tyre(-1.55, -0.86, 0.42, 0.72, 0);
  tyre(-1.55, 0.86, 0.42, 0.72, 0);
  tyre(1.5, -0.84, 0.38, 0.62, car.steer * 0.5);
  tyre(1.5, 0.84, 0.38, 0.62, car.steer * 0.5);

  // 车身：超跑楔形轮廓（前窄后宽的量产街车比例）
  const grad = g.createLinearGradient(0, -1, 0, 1);
  grad.addColorStop(0, livery.grad[0]);
  grad.addColorStop(0.45, livery.grad[1]);
  grad.addColorStop(1, livery.grad[2]);
  g.beginPath();
  g.moveTo(2.6, -0.38);
  g.quadraticCurveTo(2.68, 0, 2.6, 0.38);                      // 圆钝车头（前部宽 0.76m，量产车比例）
  g.bezierCurveTo(2.3, 0.56, 2.05, 0.68, 1.45, 0.78);          // 前翼子板
  g.bezierCurveTo(0.9, 0.9, 0.1, 0.94, -0.6, 0.94);
  g.bezierCurveTo(-1.3, 0.96, -2.0, 0.98, -2.4, 0.82);
  g.quadraticCurveTo(-2.55, 0.72, -2.55, 0.5);
  g.lineTo(-2.55, -0.5);
  g.quadraticCurveTo(-2.55, -0.72, -2.4, -0.82);
  g.bezierCurveTo(-2.0, -0.98, -1.3, -0.96, -0.6, -0.94);
  g.bezierCurveTo(0.1, -0.92, 0.9, -0.88, 1.45, -0.76);
  g.bezierCurveTo(2.05, -0.66, 2.3, -0.54, 2.6, -0.38);
  g.closePath();
  g.fillStyle = grad;
  g.fill();
  g.strokeStyle = "rgba(0,0,0,.4)";
  g.lineWidth = 0.035;
  g.stroke();

  // 鸭尾扰流板
  g.fillStyle = "#11151b";
  rrect(g, -2.42, -0.78, 0.28, 1.56, 0.06); g.fill();
  g.fillStyle = livery.wing;
  rrect(g, -2.48, -0.8, 0.14, 1.6, 0.06); g.fill();

  // 贯穿式尾灯（EV 标志性设计，刹车时高亮泛光）
  const braking = car.braking || car.inBrake > 0;
  if (braking) {
    g.fillStyle = "rgba(255,69,58,.32)";
    rrect(g, -2.72, -0.95, 0.48, 1.9, 0.12); g.fill();
  }
  g.fillStyle = braking ? "#ff453a" : livery.wing;
  rrect(g, -2.56, -0.82, 0.16, 1.64, 0.07); g.fill();

  // 封闭式玻璃座舱
  g.fillStyle = "rgba(10,14,20,.92)";
  g.beginPath();
  g.moveTo(0.75, -0.5);
  g.quadraticCurveTo(-0.1, -0.64, -0.85, -0.58);
  g.quadraticCurveTo(-1.12, -0.52, -1.16, -0.28);
  g.lineTo(-1.16, 0.28);
  g.quadraticCurveTo(-1.12, 0.52, -0.85, 0.58);
  g.quadraticCurveTo(-0.1, 0.64, 0.75, 0.5);
  g.quadraticCurveTo(0.96, 0.32, 0.96, 0);
  g.quadraticCurveTo(0.96, -0.32, 0.75, -0.5);
  g.closePath();
  g.fill();
  g.strokeStyle = "rgba(255,255,255,.18)";
  g.lineWidth = 0.03;
  g.stroke();

  // 前大灯
  g.fillStyle = "rgba(215,238,255,.88)";
  rrect(g, 2.26, -0.44, 0.34, 0.22, 0.09); g.fill();
  rrect(g, 2.26, 0.22, 0.34, 0.22, 0.09); g.fill();

  // 引擎盖拉花
  g.fillStyle = livery.stripe;
  rrect(g, 1.0, -0.08, 1.25, 0.16, 0.08); g.fill();

  // 车身号码（与前翼子板位置一致）
  g.save();
  g.rotate(Math.PI / 2);
  g.fillStyle = livery.numColor;
  g.font = "bold 0.45px sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(car.number || livery.num, 0, 1.1);
  g.restore();
}

// 俯视卡丁车。轮距与碰撞底盘共用，车头朝局部 +X。
function drawKartJet(g, car) {
  const power = kartJetPower(car);
  if (!power) return;
  g.save();
  g.globalCompositeOperation = "lighter";
  const { x, z } = KART_EXHAUST;
  const length = (.425 + .45 * power) * (1 + .05 * Math.sin(performance.now() * .037));
  const jet = g.createLinearGradient(x, z, x - length, z);
  jet.addColorStop(0, "#fff");
  jet.addColorStop(.25, "#b5ffff");
  jet.addColorStop(.48, "#00cbff");
  jet.addColorStop(1, "rgba(7,52,255,0)");
  g.fillStyle = jet;
  g.beginPath();
  g.moveTo(x, z - .058);
  g.quadraticCurveTo(x - length * .25, z - .13, x - length, z);
  g.quadraticCurveTo(x - length * .25, z + .13, x, z + .058);
  g.fill();
  g.restore();
}

function drawKartBody(g, car, livery) {
  const box = (color, x, y, w, h, r) => {
    g.fillStyle = color;
    rrect(g, x - w / 2, y - h / 2, w, h, r);
    g.fill();
  };
  const { color, helmet, stripe, side, numColor: dark } = livery;
  const { shoulder, waist, wheel, grip, head } = KART_POSE;
  const steer = car.isRemote ? (car.inSteer || 0) * .55 : car.steer || 0;
  drawKartJet(g, car);
  box(dark, 0, 0, 1.54, .7, .09);
  const diameter = 2 * KART.wheelRadius;
  box(dark, KART.frontX, 0, .062, 2 * KART.frontZ, .019);
  box(dark, KART.rearX, 0, .062, 2 * KART.rearZ, .019);
  for (const s of [-1, 1]) {
    box(dark, KART.rearX, s * KART.rearZ, diameter, KART.rearW, .052);
    g.save();
    g.translate(KART.frontX, s * KART.frontZ);
    g.rotate(car.wheelAngle ?? steer * .7);
    box(dark, 0, 0, diameter, KART.frontW, .052);
    g.restore();
    box(side, -.103, s * .448, .64, .366, .043);
    box(color, -.115, s * .44, .61, .323, .043);
    box(stripe, -.104, s * .61, .617, .04, .016);
  }
  g.beginPath();
  g.ellipse(.7, 0, .268, .591, 0, -Math.PI / 2, Math.PI / 2);
  g.fillStyle = color;
  g.fill();
  g.strokeStyle = stripe;
  g.lineWidth = .062;
  g.stroke();
  box(color, .515, 0, .586, .419, .094);
  box("#263448", .401, 0, .368, .342, .124);
  box(stripe, .667, 0, .192, .158, .028);
  for (const x of [.812, .865, .918]) {
    g.beginPath();
    g.moveTo(x - .048, -.081);
    g.lineTo(x, 0);
    g.lineTo(x - .048, .081);
    g.lineWidth = .028;
    g.stroke();
  }
  g.save();
  g.translate(.656, 0);
  g.rotate(Math.PI / 2);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = dark;
  g.font = "900 .153px sans-serif";
  g.fillText(car.number ?? livery.num, 0, 0, .125);
  g.restore();
  box(color, -.629, 0, .55, .744, .064);
  box("#a7edff", KART_EXHAUST.x + .048, KART_EXHAUST.z, .096, .154, .019);
  box(livery.wing, -.873, 0, .209, 1.24, .024);
  const lean = Math.sin(kartLeanTarget(steer / .55, car.speed || 0, car.gLat));
  const pitch = Math.sin(kartPitchTarget(car));
  const shoulderHeight = shoulder[1] - waist[1], headHeight = head[1] - waist[1];
  const shoulderX = shoulder[0] - shoulderHeight * pitch, shoulderZ = shoulderHeight * lean;
  const headX = head[0] - headHeight * pitch, headZ = headHeight * lean;
  box(stripe, shoulderX, shoulderZ, .19, .394, .08);
  box(helmet, wheel[0], 0, .052, grip * 2, .025);
  for (const s of [-1, 1]) {
    box(stripe, -.873, s * .198, .209, .135, .012);
    box(car.braking || car.inBrake ? "#ff4033" : "#6afaff", -.964, s * .229, .023, .151, .01);
    const wristX = wheel[0] - s * steer * .085;
    const dx = wristX - shoulderX, length = Math.hypot(dx, shoulderZ);
    g.save();
    g.translate(shoulderX, s * grip + shoulderZ);
    g.rotate(Math.atan2(-shoulderZ, dx));
    box(stripe, length / 2, 0, length, .089, .04);
    g.restore();
    box(helmet, wristX, s * grip, .112, .087, .04);
  }
  box("#983d10", headX - .14, headZ * .65, .34, .294, .12);
  g.translate(headX, headZ);
  g.rotate(steer * .72);
  box(helmet, 0, 0, .24, .211, .103);
  box(stripe, .105, 0, .15, .18, .066);
}

// 越野卡车车体（TRAIL RIG）：高底盘方盒子车身 + 外露块状花纹越野胎。
// 俯视轮廓与 render3d/car/offroad.js 的卡车模型对应：前机盖 / 封闭座舱 / 后货厢 / 车顶灯排。
function drawTruckBody(g, car, livery) {
  const tyre = (cx, cy, w, rot) => {
    g.save();
    g.translate(cx, cy);
    g.rotate(rot || 0);
    g.fillStyle = "#1a1c1f";
    rrect(g, -0.34, -w / 2, 0.68, w, 0.14); g.fill();
    g.fillStyle = "#2b2f34";                       // 块状花纹（前后胎肩各一排）
    for (let i = -1; i <= 1; i++) {
      rrect(g, i * 0.22 - 0.06, -w / 2 - 0.03, 0.12, 0.06, 0.02); g.fill();
      rrect(g, i * 0.22 - 0.06, w / 2 - 0.03, 0.12, 0.06, 0.02); g.fill();
    }
    g.restore();
  };
  tyre(-1.75, -0.84, 0.54, 0);
  tyre(-1.75, 0.84, 0.54, 0);
  tyre(1.75, -0.82, 0.52, car.steer * 0.5);
  tyre(1.75, 0.82, 0.52, car.steer * 0.5);

  // 前后钢制保险杠
  g.fillStyle = "#23262b";
  rrect(g, 2.40, -0.98, 0.22, 1.96, 0.06); g.fill();
  rrect(g, -2.60, -0.94, 0.18, 1.88, 0.06); g.fill();

  // 主车身（方盒子）
  const grad = g.createLinearGradient(0, -1.05, 0, 1.05);
  grad.addColorStop(0, livery.grad[0]);
  grad.addColorStop(0.45, livery.grad[1]);
  grad.addColorStop(1, livery.grad[2]);
  g.fillStyle = grad;
  rrect(g, -2.35, -0.96, 4.70, 1.92, 0.16); g.fill();
  g.strokeStyle = "rgba(0,0,0,.45)";
  g.lineWidth = 0.045;
  g.stroke();

  // 前机盖（略窄，露出轮眉）
  g.fillStyle = livery.side;
  rrect(g, 1.40, -0.82, 1.05, 1.64, 0.12); g.fill();
  // 进气格栅 + 前大灯
  g.fillStyle = "#15181c";
  rrect(g, 2.26, -0.62, 0.16, 1.24, 0.05); g.fill();
  g.fillStyle = "rgba(255,246,220,.95)";
  rrect(g, 2.20, -0.82, 0.18, 0.26, 0.08); g.fill();
  rrect(g, 2.20, 0.56, 0.18, 0.26, 0.08); g.fill();

  // 后货厢（外露防滚架围栏）
  g.fillStyle = "#1d2024";
  rrect(g, -2.02, -0.80, 1.55, 1.60, 0.10); g.fill();
  g.strokeStyle = livery.wing;
  g.lineWidth = 0.07;
  g.strokeRect(-2.02, -0.80, 1.55, 1.60);

  // 封闭式玻璃座舱
  g.fillStyle = "rgba(12,18,24,.92)";
  rrect(g, -0.40, -0.76, 1.50, 1.52, 0.14); g.fill();
  g.strokeStyle = "rgba(255,255,255,.16)";
  g.lineWidth = 0.03;
  g.stroke();

  // 车顶灯排
  g.fillStyle = "#2c3238";
  rrect(g, 0.50, -0.62, 0.16, 1.24, 0.05); g.fill();
  g.fillStyle = "rgba(255,246,220,.95)";
  for (let i = 0; i < 4; i++) {
    rrect(g, 0.55, -0.50 + i * 0.26, 0.07, 0.16, 0.03); g.fill();
  }

  // 尾灯（刹车高亮）
  const braking = car.braking || car.inBrake > 0;
  if (braking) {
    g.fillStyle = "rgba(255,42,26,.30)";
    rrect(g, -2.66, -0.90, 0.42, 1.80, 0.12); g.fill();
  }
  g.fillStyle = braking ? "#ff453a" : "#8a1414";
  rrect(g, -2.50, -0.84, 0.14, 0.34, 0.05); g.fill();
  rrect(g, -2.50, 0.50, 0.14, 0.34, 0.05); g.fill();

  // 侧面拉花
  g.fillStyle = livery.stripe;
  rrect(g, -1.95, -1.0, 1.35, 0.10, 0.04); g.fill();
  rrect(g, -1.95, 0.90, 1.35, 0.10, 0.04); g.fill();

  // 车身号码（货厢两侧，从车侧读正）
  for (const sgn of [1, -1]) {
    g.save();
    g.translate(-1.25, sgn * 0.72);
    g.rotate(sgn * Math.PI / 2);
    g.fillStyle = livery.numColor;
    g.font = "bold 0.42px sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(car.number || livery.num, 0, 0);
    g.restore();
  }
}
