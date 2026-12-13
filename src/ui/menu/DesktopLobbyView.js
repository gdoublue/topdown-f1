// PC 桌面端专属菜单视图（QQ 飞车手游竞速大厅风格 · 宽屏键鼠交互优化版）
// 包含完整三步单机开局（01 模式大厅 → 02 赛车车库 → 03 赛道发车）与在线大厅外壳，所有返回键 100% 统一在左上角。
import {
  AI_CONFIGS, TRACKS, LAP_CHOICES,
  getCarStats, getTrackStats, currentLapChoice, BACK_CHEVRON_SVG,
} from "./menuData.js";

export function buildDesktopShellMarkup(onlineInnerMarkup) {
  return `
    <div class="qq-bg" aria-hidden="true">
      <div class="qq-bg-glow g1"></div>
      <div class="qq-bg-glow g2"></div>
      <div class="qq-bg-streaks"></div>
      <div class="qq-bg-vignette"></div>
    </div>

    <div class="qq-shell qq-desktop-shell">
      <!-- 统一顶部导航栏：左上角固定为全游戏唯一返回位 -->
      <header class="qq-topbar">
        <div class="qq-top-left">
          <button id="backToModeBtn" class="qq-back-btn hidden" type="button">
            ${BACK_CHEVRON_SVG}
            <span id="qqBackLabel">返回</span>
          </button>
          <div class="qq-brand">
            <span class="qq-brand-badge">SPEED 3D</span>
            <div class="qq-brand-titles">
              <strong id="startTitle">竞速大厅</strong>
              <small id="startDesc">选择玩法模式开启极速对决</small>
            </div>
          </div>
        </div>

        <!-- 可点击回退的步骤导航条 -->
        <nav class="qq-stepper" id="lobbySteps" aria-label="开局步骤">
          <button type="button" class="qq-step active" data-jump-step="mode"><i>01</i><span>模式大厅</span></button>
          <span class="qq-step-arrow">▸</span>
          <button type="button" class="qq-step" data-jump-step="car"><i>02</i><span>赛车车库</span></button>
          <span class="qq-step-arrow">▸</span>
          <button type="button" class="qq-step" data-jump-step="track"><i>03</i><span>赛道发车</span></button>
        </nav>

        <div class="qq-top-right">
          <button id="qqSpectateBtn" class="qq-pill-btn qq-pill-ghost" type="button" title="全 AI 自动同场竞速观战">
            👀 AI 观战
          </button>
          <button id="autopilotOpenBtn" class="qq-pill-btn autopilot-open" type="button" title="配置或开启自动驾驶算法">
            🤖 自动驾驶：关闭
          </button>
        </div>
      </header>

      <!-- 阶段 1：模式大厅（左侧展示台 + 右侧 QQ 飞车斜切模式海报组） -->
      <section id="modeCards" class="qq-stage qq-pc-mode-stage">
        <div class="qq-pc-hero">
          <div class="qq-hero-orbit" aria-hidden="true">
            <span class="orb o1"></span>
            <span class="orb o2"></span>
          </div>
          <div class="qq-hero-kicker">2026 GRAND PRIX SEASON</div>
          <h1 class="qq-hero-title">
            <span>极速飞驰</span>
            <em>BREAK EVERY APEX</em>
          </h1>
          <p class="qq-hero-text">
            拟真四轮载荷转移、循迹刹车锁胎留痕、F1 方程式与 3000Ps 纯电超跑同场竞技。
          </p>

          <div class="qq-hero-preview" id="pcHeroPreview"></div>

          <div class="qq-hero-metrics">
            <div class="qq-metric"><b>8</b><span>传奇座驾</span></div>
            <div class="qq-metric"><b>${TRACKS.length}</b><span>精选赛道</span></div>
            <div class="qq-metric"><b>3D</b><span>实时物理</span></div>
          </div>
        </div>

        <div class="qq-pc-modes">
          <div class="qq-mode-banner mode-card theme-crimson" data-mode="vs" role="button" tabindex="0">
            <div class="qmb-sheen"></div>
            <div class="qmb-head">
              <span class="qmb-tag hot">🔥 主打推荐 · 8 车同场</span>
              <span class="qmb-idx">01</span>
            </div>
            <div class="qmb-main">
              <span class="qmb-ico">🏁</span>
              <div>
                <h3>竞速大奖赛</h3>
                <small>GRAND PRIX · 对战全场 AI</small>
                <p>发车抢位、弯心缠斗、尾流超车，与全场高水平 AI 争夺分站冠军。</p>
              </div>
            </div>
            <div class="qmb-foot">
              <span>含排位发车格 · 实时计时塔</span>
              <b>立即进入 ▸</b>
            </div>
          </div>

          <div class="qq-mode-subgrid">
            <div class="qq-mode-banner mode-card theme-cyan" data-mode="solo" role="button" tabindex="0">
              <div class="qmb-sheen"></div>
              <div class="qmb-head">
                <span class="qmb-tag cyan">⚡ 极限刷圈</span>
                <span class="qmb-idx">02</span>
              </div>
              <div class="qmb-main">
                <span class="qmb-ico">⏱</span>
                <div>
                  <h3>单人计时赛</h3>
                  <small>TIME ATTACK</small>
                  <p>无对手车流干扰，专注打磨走线与刹车点，冲击最快单圈。</p>
                </div>
              </div>
              <div class="qmb-foot">
                <span>自由练习</span>
                <b>挑战纪录 ▸</b>
              </div>
            </div>

            <div class="qq-mode-banner mode-card theme-gold" data-mode="online" role="button" tabindex="0">
              <div class="qmb-sheen"></div>
              <div class="qmb-head">
                <span class="qmb-tag gold">🏆 好友开房</span>
                <span class="qmb-idx">03</span>
              </div>
              <div class="qmb-main">
                <span class="qmb-ico">🌐</span>
                <div>
                  <h3>在线联机对战</h3>
                  <small>ONLINE ARENA</small>
                  <p>查看全服各赛道排行榜，创建或加入房间与好友实时同场 PK。</p>
                </div>
              </div>
              <div class="qmb-foot">
                <span>全服榜单 · 实时碰撞</span>
                <b>连接大厅 ▸</b>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- 阶段 2：赛车车库（左侧战车展示台 + 右侧双列赛车矩阵） -->
      <section id="carSelectWrap" class="qq-stage qq-pc-garage-stage hidden">
        <div class="qq-garage-spotlight" id="garageShowcase"></div>
        <div class="qq-garage-list-pane">
          <div class="qq-pane-head">
            <span>GARAGE ROSTER · 选择出战赛车</span>
            <small>单击预览属性 · 双击卡片或点左侧按钮确认出战</small>
          </div>
          <div id="carCardsGrid" class="qq-pc-car-grid"></div>
        </div>
      </section>

      <!-- 阶段 3：赛道与圈数选择（统一在同一套 QQ 飞车大厅壳内，不再跳旧弹窗！） -->
      <section id="lobbyTrackWrap" class="qq-stage qq-pc-track-stage hidden">
        <div class="qq-track-spotlight" id="lobbyTrackSpotlight"></div>
        <div class="qq-track-list-pane">
          <div class="qq-laps-bar">
            <span class="qq-laps-title">🔄 比赛圈数</span>
            <div class="qq-lap-pills" id="lobbyLapPills"></div>
          </div>
          <div class="qq-pc-track-grid" id="lobbyTrackGrid"></div>
        </div>
      </section>

      <!-- 阶段 4：在线对战容器 -->
      <section id="onlineWrap" class="qq-stage qq-online-stage hidden">
        ${onlineInnerMarkup}
      </section>

      <!-- 桌面底部键位速览条 -->
      <footer class="qq-footer start-footer" aria-hidden="true">
        <div class="qq-key-hints">
          <span><b>J / W</b> 油门</span>
          <span><b>空格</b> 刹车</span>
          <span><b>S / ↓</b> 倒车</span>
          <span><b>A D / ← →</b> 转向</span>
          <span><b>V</b> 切换视角</span>
          <span><b>B</b> 自动驾驶</span>
          <span><b>Enter</b> 复位赛道</span>
          <span><b>Esc</b> 逐级返回</span>
        </div>
        <span class="qq-brand-copy">SPEED 3D GP · FORMULA RACING</span>
      </footer>
    </div>
  `;
}

export function renderDesktopHeroPreview(root, track, carCfg) {
  const el = root.querySelector("#pcHeroPreview");
  if (!el) return;
  const ts = getTrackStats(track || TRACKS[0]);
  const car = carCfg || AI_CONFIGS[0];
  el.innerHTML = `
    <img class="qq-hp-thumb" src="${ts.thumb}" alt="${ts.name}">
    <div class="qq-hp-info">
      <small>当前赛场 · READY CIRCUIT</small>
      <b>${ts.flag} ${ts.name}</b>
      <span>${ts.km} km · ${ts.turns} 弯 · 默认座驾 ${car.team} ${car.model}</span>
    </div>
  `;
}

export function renderDesktopCarGarage(root, selectedCarId) {
  const grid = root.querySelector("#carCardsGrid");
  if (!grid) return;
  const active = AI_CONFIGS.find(c => c.id === selectedCarId) || AI_CONFIGS[0];

  grid.innerHTML = AI_CONFIGS.map((cfg) => {
    const m = getCarStats(cfg);
    const isSel = cfg.id === active.id;
    return `
      <div class="qq-car-tile car-card ${isSel ? "selected" : ""}" data-car-id="${cfg.id}"
           role="button" tabindex="0" style="--team-color:${cfg.color}">
        <div class="qct-accent"></div>
        <div class="qct-head">
          <span class="qq-grade grade-${m.grade.replace("+", "p")}">${m.grade}</span>
          <span class="qct-team">${cfg.team}</span>
          <span class="qct-num">#${cfg.number}</span>
        </div>
        <div class="qct-model">${cfg.model}</div>
        <div class="qct-trait">${m.trait}</div>
        <div class="qct-foot">
          <span>${cfg.driverShort || cfg.driverName}</span>
          <b>${m.vmax} km/h · ${m.grip}g</b>
        </div>
      </div>
    `;
  }).join("");

  renderDesktopCarSpotlight(root, active);
}

export function renderDesktopCarSpotlight(root, cfg) {
  const box = root.querySelector("#garageShowcase");
  if (!box || !cfg) return;
  const m = getCarStats(cfg);
  box.style.setProperty("--team-color", cfg.color);
  box.innerHTML = `
    <div class="qgs-glow"></div>
    <div class="qgs-top">
      <span class="qq-grade grade-${m.grade.replace("+", "p")}">${m.grade}</span>
      <span class="qgs-cat">${m.category}</span>
      <span class="qgs-num">#${cfg.number}</span>
    </div>
    <div class="qgs-names">
      <span class="qgs-team">${cfg.team}</span>
      <h2 class="qgs-model">${cfg.model}</h2>
      <div class="qgs-trait">✦ ${m.trait}</div>
      <div class="qgs-driver">车手：<b>${cfg.driverShort || cfg.driverName}</b> <span>(${cfg.driverCode || ""})</span></div>
    </div>

    <div class="qgs-stats">
      <div class="qgs-stat">
        <div class="qgs-stat-row"><span>极速 TOP SPEED</span><b>${m.vmax} km/h</b></div>
        <div class="qq-bar"><i style="width:${m.speedPct}%"></i></div>
      </div>
      <div class="qgs-stat">
        <div class="qgs-stat-row"><span>加速 ACCEL</span><b>${m.accelScore}</b></div>
        <div class="qq-bar"><i style="width:${m.accelScore}%"></i></div>
      </div>
      <div class="qgs-stat">
        <div class="qgs-stat-row"><span>过弯抓地 GRIP</span><b>${m.grip} G</b></div>
        <div class="qq-bar"><i style="width:${m.gripPct}%"></i></div>
      </div>
      <div class="qgs-stat">
        <div class="qgs-stat-row"><span>制动效能 BRAKE</span><b>${m.brake}%</b></div>
        <div class="qq-bar"><i style="width:${m.brakePct}%"></i></div>
      </div>
    </div>

    <button id="garageLaunchBtn" class="qq-cta-btn" type="button">
      <span>选定战车 · 下一步选赛道</span>
      <em>▸</em>
    </button>
  `;
}

export function renderDesktopTrackStage(root, selectedTrackId, selectedCarId) {
  const track = TRACKS.find(t => t.id === selectedTrackId) || TRACKS[0];
  const car = AI_CONFIGS.find(c => c.id === selectedCarId) || AI_CONFIGS[0];
  const lapVal = currentLapChoice();

  const pills = root.querySelector("#lobbyLapPills");
  if (pills) {
    pills.innerHTML = LAP_CHOICES.map(n => `
      <button type="button" class="qq-chip ${lapVal === n ? "active" : ""}" data-lobby-laps="${n}">
        ${n === 0 ? `推荐 (${track.laps || 3}圈)` : `${n} 圈`}
      </button>
    `).join("");
  }

  const grid = root.querySelector("#lobbyTrackGrid");
  if (grid) {
    grid.innerHTML = TRACKS.map(t => {
      const ts = getTrackStats(t);
      const isSel = t.id === track.id;
      return `
        <div class="qq-track-tile lobby-track-card ${isSel ? "selected" : ""}" data-lobby-track="${t.id}" role="button" tabindex="0">
          <div class="qtt-top">
            <span class="qtt-flag">${ts.flag}</span>
            <span class="qtt-meta">${ts.km} km · ${ts.turns} 弯</span>
          </div>
          <img class="qtt-thumb" src="${ts.thumb}" alt="${ts.name}">
          <div class="qtt-name">${ts.name}</div>
          <div class="qtt-tag">${ts.tag || ""}</div>
        </div>
      `;
    }).join("");
  }

  const spot = root.querySelector("#lobbyTrackSpotlight");
  if (spot) {
    const ts = getTrackStats(track);
    spot.innerHTML = `
      <div class="qts-badge">STEP 03 · 赛前确认</div>
      <div class="qts-head">
        <span class="qts-flag">${ts.flag}</span>
        <div>
          <h2 class="qts-name">${ts.name}</h2>
          <small class="qts-en">${ts.nameEn || ""}</small>
        </div>
      </div>
      <div class="qts-map-box">
        <img src="${ts.thumb}" alt="${ts.name}">
      </div>
      <div class="qts-specs">
        <div><span>单圈全长</span><b>${ts.km} km</b></div>
        <div><span>弯道数量</span><b>${ts.turns} 弯</b></div>
        <div><span>比赛圈数</span><b>${ts.effLaps} 圈</b></div>
      </div>
      <p class="qts-desc">${ts.desc || ""}</p>
      <div class="qts-car-pill" style="--team-color:${car.color}">
        <i></i>
        <span>出战座驾：<b>${car.team} · ${car.model}</b> (#${car.number})</span>
      </div>
      <button id="lobbyRaceStartBtn" class="qq-cta-btn qq-cta-fire" type="button">
        <span>🏁 立即发车 · START RACE</span>
        <em>▸</em>
      </button>
    `;
  }
}
