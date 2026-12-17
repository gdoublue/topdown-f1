// 开局菜单门面层：大厅、备赛房间与联机流程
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

export function showRaceRoom(mode, setup) {
  lobby?.showRaceRoom(mode, setup);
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
