// 开局菜单门面层：委托给统一控制器 LobbyMenu（内含 PC / 手机双套独立视图与三步开局导航栈）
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

export function showCarStep(m, carId = null) {
  lobby?.showCarStep(m, carId);
}

export function showTrackStep(trackId = null) {
  lobby?.showTrackStep(trackId);
}

export function showOnlineStep() {
  lobby?.showOnlineStep();
}

export function setOnlineSubView(subView) {
  lobby?.setOnlineSubView(subView);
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
