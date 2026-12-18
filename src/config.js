// 全局配置：真实比例（1 世界单位 = 1 米）
// 上海国际赛车场：单圈 5451.24 m，T13→T14 直线 1175 m，
// 赛道宽常规 14m、T14/T15 弯心加宽到 20m；赛车宽 2m、长 5.6m（1:7）

export const LAP_LENGTH = 5451.24;   // 单圈总长（米）
export const HW = 7;                 // 常规半宽（14m 路面）
export const HW_WIDE = 10;           // T14/T15 弯心半宽（20m 路面）
export const M = 1;                  // 1 单位 = 1 米（赛车渲染用）
export const MARGIN = 80;            // 世界边界到赛道的草地边距（米）

export const TOTAL_LAPS = 3;
export const GRID_CAPACITY = 12;    // 大奖赛发车表与环形赛道白框共用

// 玩家自定义比赛圈数（0 = 未选择，使用各赛道推荐圈数）
// 有效圈数 = RACE_LAPS || 赛道.laps || TOTAL_LAPS
export let RACE_LAPS = 0;
export function setRaceLaps(n) {
  n = Math.round(Number(n) || 0);
  RACE_LAPS = Math.max(0, Math.min(50, n));
  return RACE_LAPS;
}
export function effectiveLaps(trackLaps) {
  return RACE_LAPS || trackLaps || TOTAL_LAPS;
}

export const ZOOM_HI = 13;           // 镜头近景（低速）：视野约 92m
export const ZOOM_LO = 9;            // 镜头远景（高速）：视野约 133m

// 物理参数（单位：米、米/秒）
export const PHYS = {
  maxSpeed: [100, 90, 33.6],         // 平路平衡速度 / 路肩限速 / 旧版草地参考值（不再限速）
  // 方程式满油门净加速曲线（m/s²），高速段还受轮上功率限制
  accelCurve: [[0, 11.6], [28, 11.0], [56, 8.5], [78.4, 5.5], [100, 1.5]],
  formulaDrag: 0.0008,               // 方程式气动阻力系数，100 m/s 时约 8 m/s²
  formulaAeroShare: 0.8,             // 高速总阻力中受尾流影响的份额
  maxSlipstream: 0.18,               // 最强尾流下的气动减阻比例
  accelKerbFactor: 0.85,
  grassGrip: 4.4,                    // 草地轮胎加速度预算（m/s²）
  grassRolling: 1.25,                // 草皮变形产生的基础滚阻（m/s²）
  brake: 61.6,                       // 非方程式底盘的制动基准和原有驱动摩擦圆标尺（m/s²）
  lightBrakeFactor: 0.45,            // 轻刹（空格 / K）请求 45% 液压
  reverseAccel: 16.8,
  maxReverse: 15.4,                  // 倒挡极速 ≈55km/h（真实 F1 倒挡水平；121km/h 倒车不合理）
  coastDecel: 2.24,                  // 松油门引擎制动 ≈0.23g
  coastDrag: 0.02,
  grassSideFriction: 0.55,           // 草地横向静摩擦系数：坡度 tanφ > 0.55 才开始侧滑下坡
  latGrip: 45,                       // 最大侧向抓地 ≈4.6g → 过弯极限速度 = sqrt(latGrip * 半径)
  // 摩擦圆残余系数（平方项下限）：满刹车时仍保留 sqrt(0.6)≈77% 横向抓地。
  // 取 1 是纯圆（满刹完全无法转向，键盘操作过于苛刻），0 是关闭摩擦圆。
  // 实测（ai-sim 上赛 3 圈）：0.6 时全场圈速与无摩擦圆基线相差 <0.5s，0.35 会让
  // 最吃满抓地的 gemini 车慢 4.7s，故取 0.6 兼顾手感与公平。
  frictionLatFloor: 0.6,
  maxOmega: 3.4,                     // 低速最大转向角速度 rad/s
  skidG: 9.81                        // 轮胎印阈值：纵向加速度超过 1g（锁胎/烧胎）留印
};
