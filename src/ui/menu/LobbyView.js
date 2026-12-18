// 大厅和房间共用顶栏，屏幕旋转只切换布局，保留当前选择、焦点和联机连接。
const icons = {
  back: '<path d="m15 5-7 7 7 7"/>',
  next: '<path d="m9 5 7 7-7 7"/>',
  race: '<path d="m4 5 7 7-7 7m9-14 7 7-7 7" stroke-width="3.6"/>',
  close: '<path d="M5 5l14 14M5 19 19 5"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3.3"/>',
  replay: '<rect x="2" y="4" width="20" height="16" rx="3"/><path d="M10 8v8l6-4Z" fill="currentColor" stroke="none"/>',
  chat: '<path d="M3 5q0-2 2-2h14q2 0 2 2v11q0 2-2 2h-9l-6 4v-4q-1 0-1-2Z"/><path d="M8 9h8m-8 4h4"/>',
  wheel: '<circle cx="12" cy="12" r="9.5"/><path d="M3 10q9-4 18 0m-18 1q7 1 8 10m10-10q-7 1-8 10"/><circle cx="12" cy="12" r="1"/>',
  switch: '<path d="M3 8h17l-4-4M21 16H4l4 4"/>',
  laps: '<path d="M3.5 12a8.5 8.5 0 1 0 2.4-6L3 9m0-6v6h6M12 8v5l3 2"/>',
  pin: '<path d="M19.5 10C19.5 15 12 22 12 22S4.5 15 4.5 10a7.5 7.5 0 0 1 15 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  done: '<path d="m4 12 5 5L20 6" stroke-width="3"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20v-1a7 6 0 0 1 14 0v1Zm13-8a6 6 0 0 1 7 6v1h-3M15 4a3 3 0 1 1 0 6"/>',
};

export function icon(id) {
  return `<svg class="race-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">${icons[id]}</svg>`;
}

// 玩法图标保持相同的笔触和倾角，避免系统 emoji 在不同平台上风格不一。
const modes = [
  ["vs", "竞速大奖赛", "与 AI 同场争冠",
    `<path stroke-width="5" d="M16 55V9"/>
     <path stroke-width="3" d="M17 11c15-10 25 7 41-2v27c-16 9-26-8-41 2Z"/>
     <path stroke="none" fill="currentColor" d="M17 11q5-3.3 10-3v9q5 0 10 1.7v9q5 1.5 10.5 1.5v9Q42 38 37 36.7v-9Q32 26 27 26v9q-5-.3-10 3v-9q5-3.3 10-3v-9q-5-.3-10 3Zm20-1.3q5 1.5 10.5 1.5v9Q53 20 58 18v9q-5 2-10.5 2.2v-9q-5.5 0-10.5-1.5Z"/>`],
  ["solo", "单人计时赛", "挑战最快单圈",
    `<circle cx="33" cy="35" r="21"/><path d="M27 6h12M33 6v7m17 8 4-4m-2-3 5 5M33 21v2M19 35h2m24 0h2M33 47v2m0-14 8-9"/><circle cx="33" cy="35" r="2.5"/>`],
  ["training", "教学模式", "跟随悬浮箭头练走线",
    `<path d="M5 56 18 10M59 56 46 10" stroke-width="3"/>
     <path fill="currentColor" stroke="none" d="m22 21 10-14 10 14-10-5Zm-4 17 14-18 14 18-14-7Zm-4 21 18-23 18 23-18-9Z"/>`],
  ["online", "联机对战", "好友开房 · 全服排行",
    `<circle cx="25" cy="22" r="10"/><path d="M6 51v-3c0-19 38-19 38 0v3ZM41 12a10 10 0 0 1 0 20m4 4q13 1 13 15h-7"/>`],
];

export function lobbyMarkup(online) {
  return `
    <div class="paddock">
      <header class="paddock-nav">
        <div class="paddock-brand" aria-label="SPEED 3D">
          <svg viewBox="0 0 45 30" aria-hidden="true" fill="currentColor"><path d="M0 0h45l-6 8H11zM5 11h31l-6 8H16zM11 22h16l-6 8z"/></svg>
          <span>SPEED<b>3D</b></span>
        </div>
        <button id="backToModeBtn" class="nav-btn hidden" type="button">${icon("back")}<span id="qqBackLabel">返回大厅</span></button>
        <h1 id="startTitle">竞速大厅</h1>
        <div class="paddock-tools">
          <button id="replayImport" class="nav-btn" type="button" title="打开本地 .gpr 文件">${icon("replay")}<span>导入回放</span></button>
          <button id="qqSpectateBtn" class="nav-btn" type="button" title="观看 AI 比赛">${icon("eye")} AI 观战</button>
          <button id="lobbyChatBtn" class="nav-btn hidden" type="button" aria-label="车手聊天" aria-controls="chatPanel" aria-expanded="false">
            ${icon("chat")}<span>聊天</span><b hidden></b>
          </button>
          <button id="autopilotOpenBtn" class="nav-btn" type="button" title="配置自动驾驶算法">
            ${icon("wheel")}<span>自动驾驶</span><b>关</b>
          </button>
        </div>
      </header>

      <section id="modeCards" aria-label="选择玩法">
        <button type="button" class="home-car" aria-haspopup="dialog"></button>
        <div class="mode-lineup">
          ${modes.map(([id, name, desc, art]) => `
            <button type="button" class="mode-card" data-mode="${id}">
              <svg class="mode-art" viewBox="0 0 64 64" aria-hidden="true" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="4.5" fill="none">${art}</svg>
              <span><strong>${name}</strong><small>${desc}</small></span>
              ${icon("race")}
            </button>`).join("")}
        </div>
      </section>

      <section id="raceRoom" class="race-room hidden" aria-labelledby="startTitle"></section>
      <section id="onlineWrap" class="hidden" aria-labelledby="startTitle">${online}</section>

      <footer class="driving-keys">
        <span><kbd>W / J</kbd> 油门</span><span><kbd>空格</kbd> 轻刹</span>
        <span><kbd>S / ↓</kbd> 重刹 / 倒车</span><span><kbd>A D / ← →</kbd> 转向</span>
        <span><kbd>V</kbd> 切换视角</span><span class="auto-key"><kbd>B</kbd> 自动驾驶</span>
        <span><kbd>Enter</kbd> 复位赛道</span><span><kbd>Esc</kbd> 返回</span>
      </footer>
    </div>`;
}
