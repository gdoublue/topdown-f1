import {
  currentTrackId, isLinear, LAP_LENGTH, pts, nor, hw, curvS, roadElev, indexAtDistance, pitLane,
} from "../track/geometry.js";
import { pitOpening } from "../track/pitLane.js";

// 取景中心在赛道上的里程（米），按行驶方向排列。直线赛只布置到计时终点。
const sights = {
  shanghai: [0, 270, 530, 810, 965, 1370, 1615, 2035, 2350, 2595, 2880, 3190, 3480, 4140, 4835, 5160],
  monza: [0, 420, 490, 960, 1380, 1660, 2035, 2380, 2880, 3455, 3580, 3960, 4655, 4940, 5430],
  silverstone: [0, 110, 325, 595, 755, 1240, 1690, 1930, 2255, 2810, 3415, 3590, 3730, 4280, 4715, 5210, 5320],
  spa: [0, 430, 1090, 1195, 1325, 1920, 2465, 2570, 2710, 3085, 3350, 3925, 4560, 4730, 5030, 5240, 5960, 6270, 6840],
  redbullring: [0, 420, 830, 1200, 1645, 2185, 2440, 2610, 2910, 3220, 3440, 3790, 4210],
  stadiumring: [0, 500, 1000, 1270, 1650, 2040, 2450, 2900, 3270, 3530, 3900, 4310],
  dragstrip: [0, 200, 500, 1000, 1500, 2000, 3000, 4000, 5000, 6000, 7000, 7500, 8000],
};

function makeStation(s, index) {
  const apex = indexAtDistance(s);
  const turn = curvS[apex];
  const bend = Math.abs(turn) > .002;
  const finish = isLinear && s === LAP_LENGTH;
  const start = s === 0;
  // 急弯从外侧高位俯看弯心，直道沿来车方向取景。避开维修房和发车灯架立柱。
  const offset = isLinear ? 74 : start ? 38 : bend ? Math.min(34, .65 / Math.abs(turn)) : 52;
  const baseS = s + offset;
  const base = indexAtDistance(baseS);
  const side = pitLane && pitOpening(pitLane, baseS) ? -pitLane.side
    : bend ? -Math.sign(turn) : (index % 2 ? 1 : -1);
  const lateral = side * (hw[base] + (start ? 1 : bend ? 5 : 3.5));
  const height = start ? 4.8 : bend ? 8.5 : index % 2 ? 5.4 : 7;
  const position = {
    x: pts[base].x + nor[base].x * lateral,
    y: roadElev(base, lateral) + height,
    z: pts[base].y + nor[base].y * lateral,
  };
  // target 与赛道渲染使用同一地面坐标系。所有参数仅在生成机位时采样。
  const inside = bend ? Math.sign(turn) * hw[apex] * .2 : 0;
  const target = {
    x: pts[apex].x + nor[apex].x * inside,
    y: pts[apex].y + nor[apex].y * inside,
    roadY: roadElev(apex, inside),
  };
  const homeAngle = Math.atan2(target.y - position.z, target.x - position.x);
  const reach = Math.hypot(target.x - position.x, target.y - position.z);
  const distance = Math.hypot(reach, position.y - target.roadY - .7);
  const width = isLinear ? 49 : bend ? 36 : start ? 29 : 31;
  const label = start ? (isLinear ? "发车区" : "起终点直道") : finish ? "终点线"
    : bend ? (turn > 0 ? "右弯" : "左弯") : "直道";
  return {
    s, label, number: String(index + 1).padStart(2, "0"),
    position, target, homeAngle, reach, halfWidth: width * .5 / distance,
    nearPits: !!pitLane && pitOpening(pitLane, baseS),
    listener: { x: position.x, y: position.z, angle: homeAngle },
  };
}

// 只在用户进入场边模式时创建。切机位由用户操作，播放时间和车手选择都不参与。
export function createTrackside() {
  return (sights[currentTrackId] || [0]).map(makeStation);
}
