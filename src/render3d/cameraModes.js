// 菜单与比赛共享机位选择，显示按钮时无需加载 WebGL 引擎。
export const CAMERA_MODES = [
  { id: "chase", label: "追尾视角", short: "追尾", dist: 13.5, height: 5.4, look: 11, fov: 60 },
  { id: "close", label: "低机位追车", short: "近景", dist: 7.6, height: 2.05, look: 5, fov: 49 },
  { id: "first", label: "第一人称视角", short: "车手", look: 28, fov: 56 },
  { id: "far",   label: "转播远景", short: "远景", dist: 25,   height: 11.5, look: 7,  fov: 54 },
  { id: "top",   label: "俯瞰视角", short: "俯瞰", dist: 0,    height: 148,  look: 2,  fov: 50 },
];
// 场边机位由赛道决定，不参与驾驶镜头的循环和插值。
export const TRACKSIDE_MODE = { id: "trackside", label: "场边固定机位", short: "固定" };
export const SPECTATOR_CAMERAS = [...CAMERA_MODES, TRACKSIDE_MODE];
let modeIdx = 0;
export function getCamera3DId() {
  return CAMERA_MODES[modeIdx].id;
}

export function currentCameraMode() {
  return CAMERA_MODES[modeIdx];
}

export function cycleCameraMode() {
  modeIdx = (modeIdx + 1) % CAMERA_MODES.length;
  return CAMERA_MODES[modeIdx].label;
}

export function getCamera3DLabel() {
  return CAMERA_MODES[modeIdx].label;
}

// 直接切到指定机位（电脑端 VIEW 面板的固定机位按钮 / 移动端视角循环均可用）
export function setCameraModeById(id) {
  const i = CAMERA_MODES.findIndex(m => m.id === id);
  if (i >= 0) modeIdx = i;
  return CAMERA_MODES[modeIdx].label;
}
