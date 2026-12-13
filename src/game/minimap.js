// 左上角小地图：统一固定尺寸、自适应等比例居中、镜头视野框、赛车位置
import { HW } from "../config.js";
import { WORLD, pts, N, nor, currentTrack, isLinear, pitLane } from "../track/geometry.js";
import { pitWorld } from "../track/pitLane.js";
import { cam } from "./camera.js";

export const MINI_W = 210;
export const MINI_H = 135;

let miniScale = 1;
let miniOffX = 0;
let miniOffY = 0;
let staticCv = null;
let mctx = null;

export function initMinimap() {
  const miniCanvas = document.getElementById("mini");
  if (miniCanvas) {
    miniCanvas.width = MINI_W;
    miniCanvas.height = MINI_H;
  }

  const miniTrackName = document.getElementById("miniTrackName");
  if (miniTrackName && currentTrack) {
    miniTrackName.textContent = currentTrack.flag + " " + currentTrack.name;
  }

  // 严格等比例居中计算：不论赛道是细长形还是方形，均保持 1:1 物理比例居中，绝不拉伸挤压
  const PAD = 10;
  const availW = MINI_W - PAD * 2;
  const availH = MINI_H - PAD * 2;
  miniScale = Math.min(availW / Math.max(1, WORLD.w), availH / Math.max(1, WORLD.h));
  miniOffX = PAD + (availW - WORLD.w * miniScale) / 2;
  miniOffY = PAD + (availH - WORLD.h * miniScale) / 2;

  staticCv = document.createElement("canvas");
  staticCv.width = MINI_W;
  staticCv.height = MINI_H;
  const m = staticCv.getContext("2d");

  // 半透明暗底：不铺满实心黑，让面板毛玻璃与身后赛道透出来（小地图本身也是半透明的），
  // 只在四周压一层很淡的暗角，保证浅色路面仍有对比。
  const bg = m.createRadialGradient(
    MINI_W * 0.5, MINI_H * 0.5, 0,
    MINI_W * 0.5, MINI_H * 0.5, Math.max(MINI_W, MINI_H) * 0.62
  );
  bg.addColorStop(0, "rgba(6,11,18,0.06)");
  bg.addColorStop(1, "rgba(3,6,11,0.22)");
  m.fillStyle = bg;
  m.fillRect(0, 0, MINI_W, MINI_H);

  m.save();
  m.translate(miniOffX, miniOffY);
  m.scale(miniScale, miniScale);
  m.lineJoin = "round";
  m.lineCap = "round";

  const loop = () => {
    m.beginPath();
    const last = isLinear ? N - 1 : N;
    for (let i = 0; i <= last; i++) {
      const k = isLinear ? Math.min(i, N - 1) : i % N;
      if (i === 0) m.moveTo(pts[k].x, pts[k].y); else m.lineTo(pts[k].x, pts[k].y);
    }
    if (!isLinear) m.closePath();
  };

  // 世界坐标 → 保证在极小比例尺（如 6km 直线）下仍占足屏幕像素：
  // 路面至少 5px、描边至少 2.4px、赛车线至少 1.1px。
  const wx = (pxW) => pxW / Math.max(1e-6, miniScale);
  const roadW = Math.max(HW * 2, wx(5));
  const casingW = roadW + wx(2.4);

  // 深色描边：浅色路面压在亮背景/亮赛道时也有清晰轮廓
  m.strokeStyle = "rgba(2,6,12,0.82)";
  m.lineWidth = casingW;
  loop(); m.stroke();

  // 沥青路面（提亮到浅石板灰，和半透明深底拉开对比）
  m.strokeStyle = "#aebfd0";
  m.lineWidth = roadW;
  loop(); m.stroke();

  // 赛车线：路面正中一条细实线，浅色路面用深色，一眼能看清赛道走向
  // （不用虚线：直线赛道下路面只有几像素宽，虚线会变成"铁轨"）
  m.strokeStyle = "rgba(8,14,24,0.5)";
  m.lineWidth = Math.max(wx(1.1), HW * 0.12);
  loop(); m.stroke();

  // 进站支路在小比例尺下至少保留一个像素。
  if (pitLane) {
    m.strokeStyle = "#ffbd34";
    m.lineWidth = Math.max(4, 1/miniScale);
    m.beginPath();
    for (const row of pitLane.rows) {
      const p = pitWorld(pitLane,row.u,row.path);
      m.lineTo(p.x,p.y);
    }
    m.stroke();
  }

  // 起终点线
  m.strokeStyle = "#f8fafc";
  m.lineWidth = Math.max(3.5, wx(3.5));
  m.beginPath();
  m.moveTo(pts[0].x - nor[0].x * HW, pts[0].y - nor[0].y * HW);
  m.lineTo(pts[0].x + nor[0].x * HW, pts[0].y + nor[0].y * HW);
  m.stroke();

  // 线性赛道：终点决胜线（棋盘格双色）
  if (isLinear) {
    m.strokeStyle = "#ffd166";
    m.beginPath();
    m.moveTo(pts[N - 1].x - nor[N - 1].x * HW, pts[N - 1].y - nor[N - 1].y * HW);
    m.lineTo(pts[N - 1].x + nor[N - 1].x * HW, pts[N - 1].y + nor[N - 1].y * HW);
    m.stroke();
  }

  m.restore();

  const el = document.getElementById("mini");
  if (el) mctx = el.getContext("2d");
}

export function drawMinimap(cars, activeIdx = 0) {
  if (!mctx || !staticCv) return;
  mctx.clearRect(0, 0, MINI_W, MINI_H);
  mctx.drawImage(staticCv, 0, 0);

  // 镜头视野框 (等比例投射)
  mctx.strokeStyle = "rgba(0, 229, 255, 0.55)";
  mctx.lineWidth = 1.2;
  mctx.strokeRect(
    miniOffX + cam.view.x * miniScale,
    miniOffY + cam.view.y * miniScale,
    cam.view.w * miniScale,
    cam.view.h * miniScale
  );

  // 赛车位置标记 (像素空间精确渲染，避免极小/极大)
  const carList = Array.isArray(cars) ? cars : [cars];
  for (let i = 0; i < carList.length; i++) {
    const c = carList[i];
    if (!c || c.retired) continue;
    const isFollow = i === activeIdx;
    const px = miniOffX + c.x * miniScale;
    const py = miniOffY + c.y * miniScale;
    const color = c.color || (c.livery === "redbull" ? "#00b4d8" : c.livery === "aston" ? "#10b981" : c.livery === "mercedes" ? "#e2e8f0" : c.livery === "su7ultra" ? "#f5c518" : c.livery === "yangwang" ? "#f59e0b" : c.livery === "offroad" ? "#c2551d" : "#ff3b3b");

    mctx.fillStyle = color;
    mctx.beginPath();
    mctx.arc(px, py, isFollow ? 4.2 : 3.0, 0, Math.PI * 2);
    mctx.fill();

    mctx.lineWidth = isFollow ? 1.6 : 0.9;
    mctx.strokeStyle = isFollow ? "#ffffff" : "rgba(0,0,0,0.8)";
    mctx.stroke();
  }
}
