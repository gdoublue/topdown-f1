// 开局菜单门面层：委托给独立封装的 QQ 飞车手游风格组件 LobbyMenu。
// 保持原有导出签名 100% 兼容（main.js 零改动即可无缝接入）。
import { LobbyMenu } from "./LobbyMenu.js";

let lobby = null;

export function currentStep() {
  return lobby ? lobby.step : "mode";
}

export function initMenuPanels(callbacks = {}) {
  const modal = document.getElementById("startModal");
  if (!modal) return;
  if (!lobby) {
    lobby = new LobbyMenu(modal, callbacks);
    lobby.mount();
  }
}

export function showModeStep() {
  lobby?.showModeStep();
}

export function showCarStep(m) {
  lobby?.showCarStep(m);
}

export function showOnlineStep() {
  lobby?.showOnlineStep();
}

export function openStartModal() {
  lobby?.open();
}

export function closeStartModal() {
  lobby?.close();
}

export function renderCarCards() {
  lobby?.renderCarCards();
}
