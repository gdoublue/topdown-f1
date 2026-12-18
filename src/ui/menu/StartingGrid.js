import { BUILTIN_DRIVERS } from "../../game/builtinDrivers.js";
import { defaultBot } from "../../game/startingGrid.js";
import { AI_CONFIGS, carPreview } from "./menuData.js";
import { icon } from "./LobbyView.js";

const cars = AI_CONFIGS.map(c => [c.id, c.team + " " + c.model]);
const drivers = Object.values(BUILTIN_DRIVERS).map(d => [d.id, d.name + " · " + (d.style || d.badge)]);

function select(field, label, choices, current, enabled) {
  if (!enabled) return `<span class="grid-value">${choices.find(([id]) => id === current)?.[1] || "选车中"}</span>`;
  return `<select aria-label="${label}" data-field="${field}">
    ${choices.map(([id, name]) => `<option value="${id}" ${id === current ? "selected" : ""}>${name}</option>`).join("")}
  </select>`;
}

function slotContent(pos, state, player, canMove) {
  const { aiSlots, admin, fillAI, sameCar } = state;
  const bot = aiSlots[pos];
  const carId = (player || bot)?.carId;
  const car = AI_CONFIGS.find(c => c.id === carId);
  const p = "P" + (pos + 1);
  const occupant = player ? '<strong class="grid-player"></strong>'
    : select("type", p + " 占位", [["ai", "电脑"], ["empty", "空位"]], bot ? "ai" : "empty", admin && fillAI);
  const canPick = player ? player.mine : admin && !sameCar;
  const model = player || bot ? select("car", p + " 赛车", cars, carId, canPick) : "";
  const algorithm = bot ? select("driver", p + " 驾驶算法", drivers, bot.driverId, admin)
    : player ? '<span class="grid-human">玩家驾驶</span>' : "";
  const move = !player && canMove
    ? `<button data-move aria-label="换到 ${p}">换到这里</button>`
    : player?.mine ? `<b class="grid-here">${icon("done")} 我的位置</b>` : "";
  return `<b class="grid-rank">${p}</b><div class="grid-who">${occupant}</div>
    <div class="grid-car">${car ? `<img src="${carPreview(car)}" alt="">` : ""}${model}</div>
    <div class="grid-algo">${algorithm}</div>${move}`;
}

export function closeStartingGrid() {
  document.querySelector("dialog.starting-grid[open]")?.close();
}

// 本地由备赛页保留草稿，联机以服务端的 room_update 为准。刷新时只替换发生变化的行。
export function openStartingGrid(initial, actions) {
  const dialog = document.createElement("dialog");
  dialog.className = "starting-grid";
  dialog.setAttribute("aria-labelledby", "gridTitle");
  dialog.innerHTML = `
    <div class="grid-shell">
      <header>
        <h2 id="gridTitle">发车位与 AI 对手</h2>
        <span class="grid-total"></span>
        <button class="grid-close" aria-label="关闭">${icon("close")}</button>
      </header>
      <div class="grid-legend"><span>发车位</span><span>占位</span><span>赛车</span><span>驾驶算法</span><span></span></div>
      <div class="grid-rows"></div>
      <footer>
        ${initial.online ? '<label class="grid-fill"><input type="checkbox"> AI 补位</label>'
          : '<button class="grid-reset">恢复默认</button>'}
        <span class="grid-tip" role="status"></span>
        <button class="grid-save" autofocus>${initial.online ? "完成" : "确认阵容"} ${icon("done")}</button>
      </footer>
    </div>`;
  const list = dialog.querySelector(".grid-rows");
  const fill = dialog.querySelector(".grid-fill input");
  const tip = dialog.querySelector(".grid-tip");
  let state;
  function update(next) {
    state = next;
    const { players, aiSlots, online, admin, fillAI, sameCar, error } = state;
    const me = players.find(p => p.mine);
    const count = aiSlots.filter(Boolean).length;
    dialog.querySelector(".grid-total").textContent = (me ? `P${me.gridPos + 1}  ·  ` : "") + `${players.length} 玩家  /  ${count} AI`;
    if (fill) {
      fill.checked = fillAI;
      fill.disabled = !admin;
    }
    tip.classList.toggle("grid-error", !!error);
    tip.textContent = error || (online && !admin
      ? (me ? "可换位和选车，房主设置电脑" : "观赛中，仅可查看阵容")
      : sameCar ? "同车竞技，电脑使用统一车型"
      : online ? "设置实时同步，编辑时暂停自动发车" : "可与电脑交换位置，空位保留到发车");
    aiSlots.forEach((bot, pos) => {
      const player = players.find(p => p.gridPos === pos);
      let row = list.children[pos];
      if (!row) {
        row = document.createElement("div");
        row.dataset.pos = pos;
        list.append(row);
      }
      const key = JSON.stringify([player?.id, player?.mine, player?.carId, player?.nickname,
        bot, admin, fillAI, sameCar, !!me, error]);
      if (row.dataset.key === key) return;
      row.dataset.key = key;
      row.className = "grid-slot" + (player?.mine ? " grid-mine" : !player && !bot ? " grid-empty" : "");
      const focus = row.contains(document.activeElement) && document.activeElement.dataset.field;
      row.innerHTML = slotContent(pos, state, player, !!me);
      if (player) row.querySelector(".grid-player").textContent = player.mine ? "我" : player.nickname || "玩家";
      if (focus) row.querySelector(`[data-field="${focus}"]`)?.focus({ preventScroll: true });
    });
  }

  dialog.addEventListener("change", e => {
    const el = e.target;
    if (el === fill) return actions.change({ fillAI: fill.checked });
    const row = el.closest(".grid-slot");
    if (!row) return;
    const pos = Number(row.dataset.pos);
    const field = el.dataset.field;
    if (field === "car" && row.classList.contains("grid-mine")) return actions.change({ carId: el.value });
    const bot = field === "type"
      ? (el.value === "ai" ? defaultBot(pos) : { carId: null })
      : { carId: row.querySelector('[data-field="car"]')?.value || state.aiSlots[pos].carId,
          driverId: row.querySelector('[data-field="driver"]').value };
    actions.change({ aiSlot: { gridPos: pos, ...bot } });
  });
  dialog.addEventListener("click", e => {
    if (e.target === dialog || e.target.closest(".grid-close")) dialog.close();
    else if (e.target.closest(".grid-save")) {
      actions.confirm?.();
      dialog.close();
    } else if (e.target.closest(".grid-reset")) actions.reset();
    else if (e.target.closest("[data-move]")) actions.change({ gridPos: Number(e.target.closest(".grid-slot").dataset.pos) });
  });
  dialog.addEventListener("keydown", e => e.stopPropagation());
  dialog.addEventListener("close", () => {
    dialog.remove();
    actions.close?.();
  }, { once: true });
  update(initial);
  document.getElementById("startModal").append(dialog);
  dialog.showModal();
  list.children[actions.pos]?.scrollIntoView({ block: "nearest" });
  return { update, close: () => dialog.close() };
}
