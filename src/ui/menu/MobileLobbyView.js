// 手机端完全独立的一套菜单视图组件（QQ 飞车手游原生横屏体验 · 非电脑缩小版）
// 设计准则：
//   1. 100vw × 100dvh 全屏铺满 + 安全视边距，绝无外层弹窗嵌套与上下裁切；
//   2. 左上角永远是唯一的「‹ 返回」大触控键，逐级返回，全流程手感 100% 一致；
//   3. 选模式（三张全高斜切海报）→ 选车（上方双栏展示 + 底部横向滑动车库坞）→ 选赛道（顶部圈数条 + 横向滑动赛道卡 + 底部发车栏）全部单手/双手大拇指直达。
import {
  AI_CONFIGS, TRACKS, LAP_CHOICES,
  getCarStats, getTrackStats, currentLapChoice, BACK_CHEVRON_SVG,
} from "./menuData.js";

export function buildMobileShellMarkup(onlineInnerMarkup) {
  return `
    <div class="qq-bg" aria-hidden="true">
      <div class="qq-bg-glow g1"></div>
      <div class="qq-bg-glow g2"></div>
      <div class="qq-bg-streaks"></div>
    </div>

    <div class="qqm-shell">
      <!-- 手机端统一 40px 顶栏：左返回 | 中标题+步骤 | 右智驾/观战 -->
      <header class="qqm-topbar">
        <div class="qqm-top-left">
          <button id="backToModeBtn" class="qq-back-btn qqm-back-btn hidden" type="button">
            ${BACK_CHEVRON_SVG}
            <span id="qqBackLabel">返回</span>
          </button>
          <div class="qqm-logo" id="qqmHomeLogo">
            <span class="qq-brand-badge">SPEED 3D</span>
            <b>极速飞车</b>
          </div>
        </div>

        <div class="qqm-top-center">
          <strong id="startTitle">竞速大厅</strong>
          <span id="qqmStepBadge" class="qqm-step-badge hidden">1/3</span>
        </div>

        <div class="qqm-top-right">
          <button id="qqSpectateBtn" class="qqm-pill qqm-pill-ghost" type="button">👀 观战</button>
          <button id="autopilotOpenBtn" class="qqm-pill autopilot-open" type="button">🤖 智驾:关</button>
        </div>
      </header>

      <!-- 手机视图 1：竞速主大厅（三张并排全高斜切海报卡，点按即进） -->
      <section id="modeCards" class="qqm-stage qqm-mode-deck">
        <div class="qqm-poster mode-card theme-crimson" data-mode="vs" role="button" tabindex="0">
          <div class="qqm-poster-top">
            <span class="qmb-tag hot">🔥 8车同场</span>
            <i>01</i>
          </div>
          <div class="qqm-poster-mid">
            <span class="qqm-poster-ico">🏁</span>
            <h3>竞速大奖赛</h3>
            <small>和全场 AI 争冠</small>
          </div>
          <div class="qqm-poster-go">开始排位 ▸</div>
        </div>

        <div class="qqm-poster mode-card theme-cyan" data-mode="solo" role="button" tabindex="0">
          <div class="qqm-poster-top">
            <span class="qmb-tag cyan">⚡ 刷圈</span>
            <i>02</i>
          </div>
          <div class="qqm-poster-mid">
            <span class="qqm-poster-ico">⏱</span>
            <h3>单人计时赛</h3>
            <small>自由练车破纪录</small>
          </div>
          <div class="qqm-poster-go">进入赛道 ▸</div>
        </div>

        <div class="qqm-poster mode-card theme-gold" data-mode="online" role="button" tabindex="0">
          <div class="qqm-poster-top">
            <span class="qmb-tag gold">🏆 联机</span>
            <i>03</i>
          </div>
          <div class="qqm-poster-mid">
            <span class="qqm-poster-ico">🌐</span>
            <h3>在线对战</h3>
            <small>好友房间 & 榜单</small>
          </div>
          <div class="qqm-poster-go">连接大厅 ▸</div>
        </div>
      </section>

      <!-- 手机视图 2：赛车车库（上方左右分栏展示 + 底部横向滑动车库坞） -->
      <section id="carSelectWrap" class="qqm-stage qqm-garage-stage hidden">
        <div class="qqm-car-showcase" id="garageShowcase"></div>
        <div class="qqm-dock-wrap">
          <div class="qqm-dock-head">
            <span>车库 · <b>${AI_CONFIGS.length}</b> 台可选</span>
            <em>左右滑动 · 点按卡片预览</em>
          </div>
          <div id="mobileCarDock" class="qqm-car-dock"></div>
        </div>
      </section>

      <!-- 手机视图 3：选择赛道与圈数（顶部圈数滑条 + 中部横向赛道海报 + 底部固定发车栏） -->
      <section id="lobbyTrackWrap" class="qqm-stage qqm-track-stage hidden">
        <div class="qqm-laps-strip">
          <span class="qqm-laps-lbl">圈数</span>
          <div class="qqm-laps-scroll" id="lobbyLapPills"></div>
        </div>
        <div class="qqm-track-carousel" id="lobbyTrackGrid"></div>
        <div class="qqm-launch-bar" id="lobbyTrackSpotlight"></div>
      </section>

      <!-- 手机视图 4：在线联机大厅/房间 -->
      <section id="onlineWrap" class="qqm-stage qqm-online-stage hidden">
        ${onlineInnerMarkup}
      </section>
    </div>
  `;
}

// 车库坞单张车卡：等级 + 车队 + 车号 / 车型 / 极速·抓地，保证待选卡一眼能分辨
function dockCardMarkup(cfg, isSel) {
  const m = getCarStats(cfg);
  return `
    <div class="qqm-dock-card ${isSel ? "selected" : ""}" data-car-id="${cfg.id}"
         role="button" tabindex="0" aria-pressed="${isSel}"
         aria-label="${cfg.team} ${cfg.model} #${cfg.number}，极速 ${m.vmax} km/h，抓地 ${m.grip}G${isSel ? "，当前已选中" : ""}"
         style="--team-color:${cfg.color}">
      <span class="qdc-bar" aria-hidden="true"></span>
      <div class="qdc-row1">
        <span class="qq-grade grade-${m.grade.replace("+", "p")}">${m.grade}</span>
        <span class="qdc-team">${cfg.team}</span>
        <span class="qdc-num">#${cfg.number}</span>
      </div>
      <div class="qdc-model">${cfg.model}</div>
      <div class="qdc-specs"><b>${m.vmax}</b><i>km/h</i><span class="qdc-sep">·</span><b>${m.grip}</b><i>G</i></div>
      ${isSel ? '<span class="qdc-check" aria-hidden="true">✓</span>' : ""}
    </div>`;
}

export function renderMobileCarGarage(root, selectedCarId) {
  const dock = root.querySelector("#mobileCarDock");
  if (!dock) return;
  const active = AI_CONFIGS.find(c => c.id === selectedCarId) || AI_CONFIGS[0];

  dock.innerHTML = AI_CONFIGS.map(cfg => dockCardMarkup(cfg, cfg.id === active.id)).join("");

  // 让已选中的卡片在坞内居中显示（进入车库时若选中靠后的车也一目了然）
  const card = dock.querySelector(".qqm-dock-card.selected");
  if (card) {
    dock.scrollLeft = Math.max(0, card.offsetLeft - (dock.clientWidth - card.offsetWidth) / 2);
  }

  renderMobileCarSpotlight(root, active);
}

// 点按车库坞切换预览：只切换选中态与展示台，不重建 DOM，避免横向滚动位置被重置
export function previewMobileCar(root, carId) {
  const cfg = AI_CONFIGS.find(c => c.id === carId);
  const dock = root.querySelector("#mobileCarDock");
  if (!cfg || !dock) return false;

  dock.querySelectorAll(".qqm-dock-card").forEach((el) => {
    const on = el.getAttribute("data-car-id") === cfg.id;
    el.classList.toggle("selected", on);
    el.setAttribute("aria-pressed", String(on));
    const check = el.querySelector(".qdc-check");
    if (on && !check) {
      const badge = document.createElement("span");
      badge.className = "qdc-check";
      badge.setAttribute("aria-hidden", "true");
      badge.textContent = "✓";
      el.appendChild(badge);
    } else if (!on && check) {
      check.remove();
    }
    if (on) {
      // 只移动卡片栏，避免浏览器连同外层菜单一起滚动。
      dock.scrollTo({ left: el.offsetLeft - (dock.clientWidth - el.offsetWidth) / 2, behavior: "smooth" });
    }
  });

  renderMobileCarSpotlight(root, cfg);
  return true;
}

export function renderMobileCarSpotlight(root, cfg) {
  const box = root.querySelector("#garageShowcase");
  if (!box || !cfg) return;
  const m = getCarStats(cfg);
  box.style.setProperty("--team-color", cfg.color);
  box.innerHTML = `
    <div class="qmcs-left">
      <div class="qmcs-badges">
        <span class="qq-grade grade-${m.grade.replace("+", "p")}">${m.grade}</span>
        <span class="qmcs-cat">${m.category}</span>
        <span class="qmcs-num">#${cfg.number}</span>
      </div>
      <div class="qmcs-team">${cfg.team}</div>
      <h2 class="qmcs-model">${cfg.model}</h2>
      <div class="qmcs-trait">✦ ${m.trait}</div>
    </div>

    <div class="qmcs-right">
      <div class="qmcs-bars">
        <div class="qmcs-bar"><span>极速</span><div class="qq-bar"><i style="width:${m.speedPct}%"></i></div><b>${m.vmax}</b></div>
        <div class="qmcs-bar"><span>加速</span><div class="qq-bar"><i style="width:${m.accelScore}%"></i></div><b>${m.accelScore}</b></div>
        <div class="qmcs-bar"><span>抓地</span><div class="qq-bar"><i style="width:${m.gripPct}%"></i></div><b>${m.grip}G</b></div>
        <div class="qmcs-bar"><span>制动</span><div class="qq-bar"><i style="width:${m.brakePct}%"></i></div><b>${m.brake}%</b></div>
      </div>
      <button id="garageLaunchBtn" class="qq-cta-btn qqm-cta" type="button">
        <span>选定战车 · 下一步选赛道</span>
        <em>▸</em>
      </button>
    </div>
  `;
}

export function renderMobileTrackStage(root, selectedTrackId, selectedCarId) {
  const track = TRACKS.find(t => t.id === selectedTrackId) || TRACKS[0];
  const car = AI_CONFIGS.find(c => c.id === selectedCarId) || AI_CONFIGS[0];
  const lapVal = currentLapChoice();

  const pills = root.querySelector("#lobbyLapPills");
  if (pills) {
    pills.innerHTML = LAP_CHOICES.map(n => `
      <button type="button" class="qq-chip qqm-chip ${lapVal === n ? "active" : ""}" data-lobby-laps="${n}">
        ${n === 0 ? `推荐(${track.laps || 3}圈)` : `${n}圈`}
      </button>
    `).join("");
  }

  const carousel = root.querySelector("#lobbyTrackGrid");
  if (carousel) {
    carousel.innerHTML = TRACKS.map(t => {
      const ts = getTrackStats(t);
      const isSel = t.id === track.id;
      return `
        <div class="qqm-track-card lobby-track-card ${isSel ? "selected" : ""}" data-lobby-track="${t.id}" role="button" tabindex="0">
          <div class="qmtc-top">
            <span class="qmtc-flag">${ts.flag}</span>
            <span class="qmtc-len">${ts.km}km · ${ts.turns}弯</span>
          </div>
          <img class="qmtc-map" src="${ts.thumb}" alt="${ts.name}">
          <div class="qmtc-name">${ts.name}</div>
          <div class="qmtc-tag">${ts.tag || "GRAND PRIX"}</div>
        </div>
      `;
    }).join("");
  }

  const bar = root.querySelector("#lobbyTrackSpotlight");
  if (bar) {
    const ts = getTrackStats(track);
    bar.innerHTML = `
      <div class="qmlb-summary">
        <span class="qmlb-dot" style="background:${car.color}"></span>
        <div class="qmlb-texts">
          <b>${ts.flag} ${ts.name} · ${ts.effLaps} 圈</b>
          <small>${car.team} ${car.model} (#${car.number}) · 单圈 ${ts.km} km</small>
        </div>
      </div>
      <button id="lobbyRaceStartBtn" class="qq-cta-btn qq-cta-fire qqm-start-btn" type="button">
        <span>🏁 立即发车</span>
        <em>▸</em>
      </button>
    `;
  }
}
