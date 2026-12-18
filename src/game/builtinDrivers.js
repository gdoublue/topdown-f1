// 自动驾驶、大奖赛和联机服务端共享同一份内置算法清单。房间只传递算法 ID。
import { superDriver, driveApexHunter, driveVectorPursuit, driveClassicBaseline, driveSmoothCruiser } from "./ai.js";
import { geminiDriver } from "./geminiDriver.js";
import { zenithDriver } from "./zenithDriver.js";
import { astraDriver } from "./astraDriver.js";
import { astraDriverV2 } from "./astraDriverV2.js";

// 内置算法元数据表
export const BUILTIN_DRIVERS = {
  zenithDriver: {
    id: "zenithDriver",
    name: "zenithDriver",
    label: "🏆 zenithDriver (内置·默认最速 / 等弧长精确规划)",
    badge: "默认推荐",
    style: "精准走线",
    desc: "全新一代默认算法：等弧长赛道网格 + 摩擦圆弯速表 + 连续模拟量刹车/油门 + 曲率自适应纯追踪，全赛道稳定快于 superDriver。",
    fn: zenithDriver,
    template: [
      "// 内置 zenithDriver 算法直接调用（默认推荐）",
      "// 可在下方按需微调控制量：",
      "const driver = (car, out, dt, otherCars) => {",
      "  zenithDriver(car, out, dt, otherCars);",
      "};"
    ].join("\n")
  },
  astraDriver: {
    id: "astraDriver",
    name: "astraDriver",
    label: "🌠 astraDriver (内置·方程式混战)",
    badge: "混战推荐",
    style: "混战超车",
    desc: "为方程式赛车优化。预测邻车走向，提前选择超车空间，并排入弯时留出车宽，脱离车群后回到快速赛车线。",
    fn: astraDriver,
    template: [
      "// 内置 astraDriver 混战算法",
      "const driver = (car, out, dt, otherCars) => {",
      "  astraDriver(car, out, dt, otherCars);",
      "};"
    ].join("\n")
  },
  astraDriverV2: {
    id: "astraDriverV2",
    name: "astraDriverV2",
    label: "🌠 astraDriverV2 (内置·尾流超车 / 草地防滑)",
    badge: "方程式混战",
    style: "尾流超车",
    desc: "方程式混战中利用前车尾流加速，判断抽头超车时机。驶上草地时收油防滑，回到赛道后恢复加速。",
    fn: astraDriverV2,
    template: [
      "// 内置 astraDriverV2 方程式混战算法",
      "const driver = (car, out, dt, otherCars) => {",
      "  astraDriverV2(car, out, dt, otherCars);",
      "};"
    ].join("\n")
  },
  superDriver: {
    id: "superDriver",
    name: "superDriver",
    label: "⚡ superDriver (内置·F1出弯极速)",
    badge: "推荐最速",
    style: "出弯加速",
    desc: "2026 最新优化成果：平滑赛车线 + 紧凑不对称弯心释放（Apex-Release）+ 3D 坡度下压力补偿，出弯全油门早开，全赛道速度王者且 0 草地率违规。",
    fn: superDriver,
    template: [
      "// 内置 superDriver 算法直接调用",
      "// 可直接运行，或在下方按需微调控制量：",
      "const driver = (car, out, dt, otherCars) => {",
      "  superDriver(car, out, dt, otherCars);",
      "  // 例：在特定条件下微调输出",
      "  // out.up = Math.min(1.0, out.up);",
      "};"
    ].join("\n")
  },
  geminiDriver: {
    id: "geminiDriver",
    name: "geminiDriver",
    label: "🎯 geminiDriver (内置·双前瞻弯心释放)",
    badge: "双前瞻",
    desc: "采用双前瞻和非对称弯速窗口，过弯心后尽早加速。",
    fn: geminiDriver,
    template: [
      "// 内置 geminiDriver 算法调用",
      "const driver = (car, out, dt, otherCars) => {",
      "  geminiDriver(car, out, dt, otherCars);",
      "};"
    ].join("\n")
  },
  apexHunter: {
    id: "apexHunter",
    name: "apexHunter",
    label: "🏎️ apexHunter (内置·激进贴内切弯)",
    badge: "激进切弯",
    desc: "激进走线算法，入弯角度大、深刹车极限贴内弯心，适合超轻量化高下压力赛车。",
    fn: driveApexHunter,
    template: [
      "// 内置 apexHunter 激进贴内切弯算法",
      "const driver = (car, out, dt, otherCars) => {",
      "  driveApexHunter(car, out, dt, otherCars);",
      "};"
    ].join("\n")
  },
  vectorPursuit: {
    id: "vectorPursuit",
    name: "vectorPursuit",
    label: "📐 vectorPursuit (内置·几何纯追踪)",
    badge: "平稳追踪",
    desc: "纯几何航向角误差补偿算法，出弯循迹平稳，适合防打滑与稳定行车。",
    fn: driveVectorPursuit,
    template: [
      "// 内置 vectorPursuit 几何追踪算法",
      "const driver = (car, out, dt, otherCars) => {",
      "  driveVectorPursuit(car, out, dt, otherCars);",
      "};"
    ].join("\n")
  },
  classicBaseline: {
    id: "classicBaseline",
    name: "classicBaseline",
    label: "🏁 classicBaseline (内置·经典单点前瞻)",
    badge: "经典基准",
    desc: "单点距离前瞻经典循迹算法，逻辑清晰透明，适合作为自主算法开发的极简参照物。",
    fn: driveClassicBaseline,
    template: [
      "// 内置 classicBaseline 经典单点前瞻算法",
      "const driver = (car, out, dt, otherCars) => {",
      "  driveClassicBaseline(car, out, dt, otherCars);",
      "};"
    ].join("\n")
  },
  smoothCruiser: {
    id: "smoothCruiser",
    name: "smoothCruiser",
    label: "🚗 smoothCruiser (内置·重车平滑巡航)",
    badge: "重车巡航",
    desc: "专门针对大马力、大车重车辆（如小米 SU7 Ultra / 仰望 U9X）调优的防打滑平滑巡航算法。",
    fn: driveSmoothCruiser,
    template: [
      "// 内置 smoothCruiser 重车平滑巡航算法",
      "const driver = (car, out, dt, otherCars) => {",
      "  driveSmoothCruiser(car, out, dt, otherCars);",
      "};"
    ].join("\n")
  }
};
