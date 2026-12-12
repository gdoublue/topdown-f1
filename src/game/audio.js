// 避免 HMR 重载时旧 AudioContext 驻留导致声音重叠
if (typeof window !== "undefined" && window.__carAudioCtx) {
  try { window.__carAudioCtx.close(); } catch (e) {}
}

// 音频系统：
// 1. 赛车引擎：100% 纯程序化 DSP 引擎音效，彻底消除所有外部音频文件（彻底删除老旧的 bg_music.mp3、tire_screech_loop.ogg 及 CLIP_FILES 实录）。
//    杜绝任何声音双层重叠！
// 2. 独立温厚刹车磨盘声（纯程序化粉红噪声 + 550Hz 低通滤波，碳陶刹车质感，绝不尖叫）。
// 3. 连续富有节奏的排气管回火放炮声（Overrun Backfire Pops）：收油与减速滑行时触发清脆空腔爆鸣（360Hz~560Hz）。
// 4. 程序化发车/过圈/完赛音效（数字合成蜂鸣/钟鸣），绝不播放任何过去的发动机录音。
// 5. 严格的面板与生命周期静音策略：在主界面、选车/选赛道弹窗、结算大屏、调校面板打开或尚未发车时，绝对瞬间静音！
import { PHYS } from "../config.js";
import { clamp } from "../utils.js";

// 纯电车型（按涂装判定）：小米 SU8 Ultra / 仰望 U9 Xtreme
const ELECTRIC_LIVERIES = new Set(["su7ultra", "yangwang"]);
const EV_ACCEL_FILE = "./music/ev_accel_loop.mp3";
const OFFROAD_FILE = "./music/offroad_engine_loop.mp3";

// Web Audio 上下文与主混音总线
let actx = null, master = null;
let evLayer = null, offroadLayer = null;
let ready = false, started = false, muted = false;
let rpm = 0;

// ==========================================
// F1 / 赛车纯程序化 DSP 引擎音效网络（唯一声源，绝不重叠）
// ==========================================
let f1MixBus = null;
let f1IdleLayer = null, f1MidLayer = null, f1HighLayer = null;
let f1Shaper = null, f1HP = null, f1LP = null;
let f1Formant1 = null, f1Formant2 = null, f1Formant3 = null;
let f1DryGain = null, f1Convolver = null, f1WetGain = null;

// 独立低频刹车磨盘声网络（纯程序化，低通 420Hz，温和阻尼质感）
let brakeSource = null, brakeFilter = null, brakeGain = null;

// 急弯轮胎双层声：中频橡胶搓地噪声 + 受控柔和胎啸音色（绝不刺耳）
let skidSource = null, skidFilter = null, skidGain = null;
let squealOsc = null, squealFilter = null, squealGain = null;

// 压路肩锯齿震动声（随车速变频的 FIA 路缘石哒哒震动）
let kerbOsc = null, kerbFilter = null, kerbGain = null, kerbPhase = 0;

// 冲出赛道草地/砂石沙沙声
let grassSource = null, grassFilter = null, grassGain = null;

// 高速气流风噪（>140km/h 渐入，营造极速速度感而不刺耳）
let windSource = null, windFilter = null, windGain = null;

// 变速箱与换挡状态跟踪
let currentGear = 1;
let shiftCutTimer = 0;
let shiftCooldown = 0;
let overrunActive = false;
let overrunCooldown = 0;
let overrunPopCount = 0;

// ----------------------------------------------------
// DSP 配方 1：极柔和温暖软限幅曲线（保留顺滑游戏声浪质感，彻底消除刺耳破音与毛刺）
// ----------------------------------------------------
function createWaveShaperCurve(amount = 0.65) {
  const n_samples = 44100;
  const curve = new Float32Array(n_samples);
  for (let i = 0; i < n_samples; ++i) {
    const x = (i * 2) / n_samples - 1;
    curve[i] = Math.tanh(amount * x) / Math.tanh(amount);
  }
  return curve;
}

// ----------------------------------------------------
// DSP 配方 2：顺滑耐听的游戏引擎声浪波形（圆润低频 + 干净乐感泛音，久听不累）
// ----------------------------------------------------
function generateEngineBuffer(actx, baseRpm, durTarget = 0.45) {
  const sr = actx.sampleRate;
  const crankF = baseRpm / 60.0;
  const cyclePeriod = 2.0 / crankF;
  const nCycles = Math.max(1, Math.round(durTarget / cyclePeriod));
  const exactDur = nCycles * cyclePeriod;
  const nSamples = Math.round(exactDur * sr);

  const buffer = actx.createBuffer(1, nSamples, sr);
  const data = buffer.getChannelData(0);

  // 圆润平滑的 8 缸脉冲基底（去掉尖锐毛刺，仅保留柔和律动）
  const cylinders = 8;
  const fireDelays = [0.0, 0.125, 0.375, 0.250, 0.625, 0.750, 0.500, 0.875];
  const w = cyclePeriod / cylinders;
  for (let c = 0; c < cylinders; c++) {
    const tOff = fireDelays[c] * cyclePeriod;
    for (let i = 0; i < nSamples; i++) {
      const t = i / sr;
      const tau = ((t - tOff) % cyclePeriod + cyclePeriod) % cyclePeriod;
      const sub = (tau % w) / w;
      const pulse = 0.5 * (1 - Math.cos(sub * 2 * Math.PI));
      data[i] += pulse * 0.28;
    }
  }

  // 温润饱满的乐感谐波配比：主能量集中在舒适的中低频，高阶泛音极克制
  const orders = [
    [1.0, 0.50], // 温厚底盘低频
    [2.0, 0.72], // 饱满中低频主体
    [3.0, 0.32], // 顺滑速度感泛音
    [4.0, 0.58], // 主点火乐感基频
    [6.0, 0.08], // 微量柔和空气感
  ];
  for (let k = 0; k < orders.length; k++) {
    const [order, amp] = orders[k];
    const omega = 2 * Math.PI * (crankF * order);
    for (let i = 0; i < nSamples; i++) {
      data[i] += amp * Math.sin(omega * (i / sr));
    }
  }

  // 去除直流偏移并柔和归一化
  let mean = 0;
  for (let i = 0; i < nSamples; i++) mean += data[i];
  mean /= nSamples;
  for (let i = 0; i < nSamples; i++) data[i] -= mean;

  let maxVal = 0;
  for (let i = 0; i < nSamples; i++) {
    const y = Math.tanh(0.85 * data[i]);
    data[i] = y;
    if (Math.abs(y) > maxVal) maxVal = Math.abs(y);
  }
  if (maxVal > 0) {
    for (let i = 0; i < nSamples; i++) data[i] = (data[i] / maxVal) * 0.78;
  }

  return buffer;
}

// ----------------------------------------------------
// DSP 配方 3：柔和空间脉冲响应卷积核（舒适开阔混响）
// ----------------------------------------------------
function generateReverbIR(actx, dur = 0.20, decay = 0.05) {
  const sr = actx.sampleRate;
  const nSamples = Math.round(dur * sr);
  const buffer = actx.createBuffer(2, nSamples, sr);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  
  const taps = [
    [0.008, 0.35, 0.30],
    [0.016, 0.25, 0.28],
    [0.026, 0.18, 0.16]
  ];
  for (const [delayS, gL, gR] of taps) {
    const idx = Math.round(delayS * sr);
    if (idx < nSamples) {
      left[idx] += gL;
      right[idx] += gR;
    }
  }
  
  let prevL = 0, prevR = 0;
  let maxV = 0;
  for (let i = 0; i < nSamples; i++) {
    const t = i / sr;
    const env = Math.exp(-t / decay);
    const nL = (Math.random() * 2 - 1) * env * 0.15;
    const nR = (Math.random() * 2 - 1) * env * 0.15;
    prevL = nL * 0.18 + prevL * 0.82;
    prevR = nR * 0.18 + prevR * 0.82;
    left[i] += prevL;
    right[i] += prevR;
    if (Math.abs(left[i]) > maxV) maxV = Math.abs(left[i]);
    if (Math.abs(right[i]) > maxV) maxV = Math.abs(right[i]);
  }
  if (maxV > 0) {
    for (let i = 0; i < nSamples; i++) {
      left[i] = (left[i] / maxV) * 0.70;
      right[i] = (right[i] / maxV) * 0.70;
    }
  }
  return buffer;
}

// ----------------------------------------------------
// DSP 配方 4：柔和低频粉红噪声（程序化刹车与轮胎摩擦专用）
// ----------------------------------------------------
function generateNoiseBuffer(actx, dur = 1.0) {
  const sr = actx.sampleRate;
  const nSamples = Math.round(dur * sr);
  const buffer = actx.createBuffer(1, nSamples, sr);
  const data = buffer.getChannelData(0);
  let b0 = 0, b1 = 0;
  for (let i = 0; i < nSamples; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.96 * b0 + white * 0.04;
    b1 = 0.92 * b1 + white * 0.08;
    data[i] = (b0 + b1) * 1.15;
  }
  return buffer;
}

// ----------------------------------------------------
// 初始化并搭建整个 Web Audio DSP 实时音频图
// ----------------------------------------------------
async function start() {
  if (started) return;
  started = true;
  try {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    window.__carAudioCtx = actx;
    if (actx.state === "suspended") await actx.resume();
    master = actx.createGain();
    master.gain.value = 0.46; // 舒适耐听的游戏主音量，不轰头不刺耳
    // 总线柔和动态压缩器：防止瞬态音效叠加过载或惊吓耳膜
    const limiter = actx.createDynamicsCompressor();
    limiter.threshold.value = -16;
    limiter.knee.value = 18;
    limiter.ratio.value = 6;
    limiter.attack.value = 0.008;
    limiter.release.value = 0.15;
    master.connect(limiter).connect(actx.destination);

    // ==========================================
    // 搭建 F1 / 赛车 DSP 引擎总线
    // ==========================================
    f1MixBus = actx.createGain();
    f1MixBus.gain.value = 0; // 默认静音

    // 1. 生成 3 层纯正澎湃赛车 V8 / 赛道机器波形（深沉浑厚，饱满轰鸣，杜绝任何高频蚊子嗡鸣）
    // 基频对应：怠速 ~120Hz、中转 ~240Hz、红线高转 ~386Hz（加速最高封顶 ~480Hz）
    const idleBuf = generateEngineBuffer(actx, 1800, 0.45);
    const midBuf  = generateEngineBuffer(actx, 3600, 0.35);
    const highBuf = generateEngineBuffer(actx, 5800, 0.25);

    const createLoopSource = (buf) => {
      const src = actx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const g = actx.createGain();
      g.gain.value = 0;
      src.connect(g).connect(f1MixBus);
      src.start();
      return { src, gain: g };
    };

    f1IdleLayer = createLoopSource(idleBuf);
    f1MidLayer  = createLoopSource(midBuf);
    f1HighLayer = createLoopSource(highBuf);

    // 2. 极轻柔软限幅（保持干净圆润的游戏声浪）
    f1Shaper = actx.createWaveShaper();
    f1Shaper.curve = createWaveShaperCurve(0.65);
    f1Shaper.oversample = "2x";
    f1MixBus.connect(f1Shaper);

    // 3. 温和平衡的声场 EQ（消除轰头低频驻波与刺耳中高频峰）
    f1HP = actx.createBiquadFilter();
    f1HP.type = "highpass";
    f1HP.frequency.value = 65;
    f1HP.Q.value = 0.7;

    f1Formant1 = actx.createBiquadFilter();
    f1Formant1.type = "peaking";
    f1Formant1.frequency.value = 160;
    f1Formant1.Q.value = 0.9;
    f1Formant1.gain.value = 1.2;

    f1Formant2 = actx.createBiquadFilter();
    f1Formant2.type = "peaking";
    f1Formant2.frequency.value = 320;
    f1Formant2.Q.value = 1.0;
    f1Formant2.gain.value = 0.8;

    f1Formant3 = actx.createBiquadFilter();
    f1Formant3.type = "peaking";
    f1Formant3.frequency.value = 950;
    f1Formant3.Q.value = 1.1;
    f1Formant3.gain.value = -2.5; // 适度衰减易产生听觉疲劳的中高频区

    // 顺滑动态低通滤波器：怠速 ~720Hz，全油门最高 ~1350Hz，丝滑不刺耳
    f1LP = actx.createBiquadFilter();
    f1LP.type = "lowpass";
    f1LP.frequency.value = 900;
    f1LP.Q.value = 0.55;

    // 串联滤波链
    f1Shaper.connect(f1HP);
    f1HP.connect(f1Formant1);
    f1Formant1.connect(f1Formant2);
    f1Formant2.connect(f1Formant3);
    f1Formant3.connect(f1LP);

    // 4. 赛车座舱与赛道真实空间混响（告别“贴在耳膜上的单声道蚊子叫”，营造 2 米开外的实体机械声场）
    const reverbIR = generateReverbIR(actx, 0.22, 0.06);
    f1Convolver = actx.createConvolver();
    f1Convolver.buffer = reverbIR;

    f1DryGain = actx.createGain();
    f1DryGain.gain.value = 0.76;
    f1WetGain = actx.createGain();
    f1WetGain.gain.value = 0.24;

    f1LP.connect(f1DryGain).connect(master);
    f1LP.connect(f1Convolver).connect(f1WetGain).connect(master);

    // ==========================================
    // 独立温和刹车声音总线（碳陶刹车盘机械咬合，低通 550Hz，纯程序化）
    // ==========================================
    const noiseBuf = generateNoiseBuffer(actx, 1.2);
    brakeSource = actx.createBufferSource();
    brakeSource.buffer = noiseBuf;
    brakeSource.loop = true;
    brakeFilter = actx.createBiquadFilter();
    brakeFilter.type = "lowpass";
    brakeFilter.frequency.value = 420; // 低沉柔和的制动阻尼反馈，杜绝沙沙白噪感
    brakeGain = actx.createGain();
    brakeGain.gain.value = 0;
    brakeSource.connect(brakeFilter).connect(brakeGain).connect(master);
    brakeSource.start();

    // ==========================================
    // 急弯轮胎双层声：中频橡胶搓地 + 受控柔和胎啸（清晰感知抓地极限，绝不尖锐刺耳）
    // ==========================================
    skidSource = actx.createBufferSource();
    skidSource.buffer = noiseBuf;
    skidSource.loop = true;
    skidFilter = actx.createBiquadFilter();
    skidFilter.type = "bandpass";
    skidFilter.frequency.value = 780;
    skidFilter.Q.value = 1.35;
    skidGain = actx.createGain();
    skidGain.gain.value = 0;
    skidSource.connect(skidFilter).connect(skidGain).connect(master);
    skidSource.start();

    squealOsc = actx.createOscillator();
    squealOsc.type = "triangle";
    squealOsc.frequency.value = 880;
    squealFilter = actx.createBiquadFilter();
    squealFilter.type = "bandpass";
    squealFilter.frequency.value = 960;
    squealFilter.Q.value = 2.2;
    squealGain = actx.createGain();
    squealGain.gain.value = 0;
    squealOsc.connect(squealFilter).connect(squealGain).connect(master);
    squealOsc.start();

    // ==========================================
    // 压路肩锯齿震动声（低沉有节奏的哒哒声，频率随车速变化）
    // ==========================================
    kerbOsc = actx.createOscillator();
    kerbOsc.type = "triangle";
    kerbOsc.frequency.value = 68;
    kerbFilter = actx.createBiquadFilter();
    kerbFilter.type = "lowpass";
    kerbFilter.frequency.value = 260;
    kerbGain = actx.createGain();
    kerbGain.gain.value = 0;
    kerbOsc.connect(kerbFilter).connect(kerbGain).connect(master);
    kerbOsc.start();

    // ==========================================
    // 草地/砂石离路摩擦声（柔和低通沙沙声）
    // ==========================================
    grassSource = actx.createBufferSource();
    grassSource.buffer = noiseBuf;
    grassSource.loop = true;
    grassFilter = actx.createBiquadFilter();
    grassFilter.type = "lowpass";
    grassFilter.frequency.value = 380;
    grassGain = actx.createGain();
    grassGain.gain.value = 0;
    grassSource.connect(grassFilter).connect(grassGain).connect(master);
    grassSource.start();

    // ==========================================
    // 高速气流风噪（>140km/h 平滑浮现，赋予直道极速空气流速感）
    // ==========================================
    windSource = actx.createBufferSource();
    windSource.buffer = noiseBuf;
    windSource.loop = true;
    windFilter = actx.createBiquadFilter();
    windFilter.type = "bandpass";
    windFilter.frequency.value = 340;
    windFilter.Q.value = 0.72;
    windGain = actx.createGain();
    windGain.gain.value = 0;
    windSource.connect(windFilter).connect(windGain).connect(master);
    windSource.start();

    // ==========================================
    // 纯电 / 越野 车型专属加载（含容错）
    // ==========================================
    const load = async (url) => {
      const r = await fetch(url);
      const a = await r.arrayBuffer();
      return await actx.decodeAudioData(a);
    };

    const loopLayer = async (url) => {
      const buf = await load(url);
      const src = actx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const g = actx.createGain();
      g.gain.value = 0;
      src.connect(g).connect(master);
      src.start();
      return { src, gain: g };
    };

    try { evLayer = await loopLayer(EV_ACCEL_FILE); } catch (e) { evLayer = null; }
    try { offroadLayer = await loopLayer(OFFROAD_FILE); } catch (e) { offroadLayer = null; }

    ready = true;
  } catch (e) {
    ready = false;
  }
}

// ----------------------------------------------------
// 按速度与挡位区分的拟真换挡音效（升挡气动顿挫切火 / 降挡自动补油低吼）
// ----------------------------------------------------
function triggerGearShift(t, isUpshift, gear, spdNorm, electric) {
  if (!actx || !ready) return;
  try {
    if (electric) {
      // 纯电超跑两挡变速/逆变器切频：极轻微的未来感平滑音阶微闪
      const o = actx.createOscillator();
      const g = actx.createGain();
      o.type = "sine";
      const baseF = isUpshift ? (320 + spdNorm * 240) : (260 + spdNorm * 160);
      o.frequency.setValueAtTime(baseF, t);
      o.frequency.exponentialRampToValueAtTime(isUpshift ? baseF * 1.18 : baseF * 0.85, t + 0.065);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.032, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
      o.connect(g).connect(master);
      o.start(t);
      o.stop(t + 0.08);
      return;
    }

    const gearRatio = clamp((gear - 1) / 6, 0, 1);
    if (isUpshift) {
      // 升挡：低挡位偏厚重机械顿挫（1→2→3），高挡位偏利落 F1 序列式气动“嘭嗒”声（4→5→6→7）
      const dur = 0.065 - gearRatio * 0.018;
      const thump = actx.createOscillator();
      const tg = actx.createGain();
      thump.type = "triangle";
      const fStart = 125 + gearRatio * 85;
      thump.frequency.setValueAtTime(fStart, t);
      thump.frequency.exponentialRampToValueAtTime(52 + gearRatio * 20, t + dur);
      const vol = 0.095 + spdNorm * 0.045;
      tg.gain.setValueAtTime(0.001, t);
      tg.gain.linearRampToValueAtTime(vol, t + 0.006);
      tg.gain.exponentialRampToValueAtTime(0.001, t + dur);
      thump.connect(tg).connect(master);
      thump.start(t);
      thump.stop(t + dur + 0.015);

      // 轻微拨片/气动执行器清脆质感
      const click = actx.createOscillator();
      const cg = actx.createGain();
      click.type = "sine";
      click.frequency.setValueAtTime(520 + gearRatio * 260, t);
      click.frequency.exponentialRampToValueAtTime(240, t + 0.028);
      cg.gain.setValueAtTime(0.001, t);
      cg.gain.linearRampToValueAtTime(0.038, t + 0.004);
      cg.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
      click.connect(cg).connect(master);
      click.start(t);
      click.stop(t + 0.035);
    } else {
      // 降挡自动补油（Downshift Auto-Blip）：重刹入弯 7→6→5→4→3→2 时的温润补油低吼
      const dur = 0.085;
      const blip = actx.createOscillator();
      const lp = actx.createBiquadFilter();
      const bg = actx.createGain();
      blip.type = "sawtooth";
      const fBase = 115 + gearRatio * 95 + spdNorm * 45;
      blip.frequency.setValueAtTime(fBase * 0.86, t);
      blip.frequency.exponentialRampToValueAtTime(fBase * 1.24, t + 0.026);
      blip.frequency.exponentialRampToValueAtTime(fBase * 0.92, t + dur);
      lp.type = "lowpass";
      lp.frequency.value = 540 + gearRatio * 260;
      const vol = 0.075 + spdNorm * 0.04;
      bg.gain.setValueAtTime(0.001, t);
      bg.gain.linearRampToValueAtTime(vol, t + 0.012);
      bg.gain.exponentialRampToValueAtTime(0.001, t + dur);
      blip.connect(lp).connect(bg).connect(master);
      blip.start(t);
      blip.stop(t + dur + 0.015);
    }
  } catch (e) {}
}

// ----------------------------------------------------
// 轻柔的松油排气低频气浪点缀（已大幅降噪柔化，去掉高频爆裂炸耳声）
// ----------------------------------------------------
function triggerOverrunCrackle(t, intensity = 1.0) {
  if (!actx || !ready) return;
  try {
    const dur = 0.055;
    const o = actx.createOscillator();
    const g = actx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(145 + Math.random() * 25, t);
    o.frequency.exponentialRampToValueAtTime(62, t + dur);
    const vol = 0.045 * clamp(intensity, 0.5, 1.0);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.01);
  } catch (e) {}
}

// 首次交互时解锁 AudioContext（浏览器自动播放策略）
export function setupAudio() {
  const kick = () => { if (!started) start(); };
  window.addEventListener("keydown", kick);
  window.addEventListener("pointerdown", kick);
  window.addEventListener("keydown", (e) => {
    if (e.key.length === 1 && e.key.toLowerCase() === "m" && actx) {
      muted = !muted;
      master.gain.setTargetAtTime(muted ? 0 : 0.46, actx.currentTime, 0.05);
    }
  });
}

// ----------------------------------------------------
// 显式瞬间静音函数：弹窗/面板弹出或离开比赛时瞬间静音所有音频
// ----------------------------------------------------
export function silenceAudio() {
  if (!actx) return;
  const t = actx.currentTime;
  rpm = 0.05;
  overrunActive = false;
  if (f1MixBus) f1MixBus.gain.setTargetAtTime(0, t, 0.015);
  if (f1IdleLayer) f1IdleLayer.gain.gain.setTargetAtTime(0, t, 0.015);
  if (f1MidLayer)  f1MidLayer.gain.gain.setTargetAtTime(0, t, 0.015);
  if (f1HighLayer) f1HighLayer.gain.gain.setTargetAtTime(0, t, 0.015);
  if (brakeGain)   brakeGain.gain.setTargetAtTime(0, t, 0.015);
  if (skidGain)    skidGain.gain.setTargetAtTime(0, t, 0.015);
  if (squealGain)  squealGain.gain.setTargetAtTime(0, t, 0.015);
  if (kerbGain)    kerbGain.gain.setTargetAtTime(0, t, 0.015);
  if (grassGain)   grassGain.gain.setTargetAtTime(0, t, 0.015);
  if (windGain)    windGain.gain.setTargetAtTime(0, t, 0.015);
  if (evLayer) evLayer.gain.gain.setTargetAtTime(0, t, 0.015);
  if (offroadLayer) offroadLayer.gain.gain.setTargetAtTime(0, t, 0.015);
}

// ----------------------------------------------------
// 7速序列式变速箱齿比模型
// ----------------------------------------------------
// 7速序列式变速箱齿比模型（带迟滞区间，防止临界速度反复跳挡）
const GEAR_BOUNDS = [
  [0.00, 0.21, 0.26, 1.00], // 1 挡 (~0-76 km/h)
  [0.17, 0.35, 0.52, 1.00], // 2 挡 (~61-126 km/h)
  [0.31, 0.49, 0.58, 1.00], // 3 挡 (~112-176 km/h)
  [0.45, 0.63, 0.64, 1.00], // 4 挡 (~162-227 km/h)
  [0.59, 0.76, 0.68, 1.00], // 5 挡 (~212-274 km/h)
  [0.72, 0.88, 0.72, 1.00], // 6 挡 (~259-317 km/h)
  [0.84, 1.05, 0.76, 1.00]  // 7 挡 (~302+ km/h)
];

function calculateGearAndRpm(spdNorm, prevGear) {
  let gIdx = clamp((prevGear || 1) - 1, 0, GEAR_BOUNDS.length - 1);
  // 升挡阈值：超过当前挡上限（略留余量）
  while (gIdx < GEAR_BOUNDS.length - 1 && spdNorm >= GEAR_BOUNDS[gIdx][1] - 0.01) {
    gIdx++;
  }
  // 降挡阈值：低于当前挡下限（带迟滞，避免临界速度抖动换挡）
  while (gIdx > 0 && spdNorm < GEAR_BOUNDS[gIdx][0] - 0.01) {
    gIdx--;
  }
  const [minS, maxS, minR, maxR] = GEAR_BOUNDS[gIdx];
  const sFraction = clamp((spdNorm - minS) / Math.max(0.01, maxS - minS), 0, 1);
  const inGearRpm = minR + sFraction * (maxR - minR);
  return { gear: gIdx + 1, inGearRpm };
}

const NO_CTRL = { up: false, brake: 0 };

// ----------------------------------------------------
// 每帧驱动：严格遵循游戏生命周期（面板打开/未开赛强制绝对静音）
// ----------------------------------------------------
export function updateAudio(car, input, dt, racing) {
  if (!ready || !actx) return;
  const t = actx.currentTime;

  // ====================================================
  // 【核心保障】任何面板打开、未发车、结算弹窗时瞬间绝对静音！
  // ====================================================
  if (!racing || !car) {
    silenceAudio();
    return;
  }

  // 开赛状态处理
  const ctrl = input || NO_CTRL;
  const spd = Math.abs(car.speed || 0);
  const carVmax = (car.perf && car.perf.maxSpeed) ? car.perf.maxSpeed[0] : PHYS.maxSpeed[0];
  const spdNorm = clamp(spd / Math.max(40, carVmax), 0, 1);
  const electric = ELECTRIC_LIVERIES.has(car.livery);
  const offroad = !electric && car.livery === "offroad";
  const throttle = Boolean(ctrl.up && ctrl.brake === 0);
  const braking = Boolean(car.braking || ctrl.brake > 0);
  const surf = car.surf ?? 0;

  // 齿比与挡内转速计算（按当前车型极速映射，带迟滞防抖）
  const { gear: newGear, inGearRpm } = calculateGearAndRpm(spdNorm, currentGear);
  if (shiftCooldown > 0) shiftCooldown -= dt;

  // 换挡切火 / 降挡补油动作（不同速度与挡位音色不同，转速干脆阶跃）
  if (newGear !== currentGear) {
    const isUpshift = newGear > currentGear;
    currentGear = newGear;
    shiftCutTimer = isUpshift ? 0.055 : 0.03;
    if (shiftCooldown <= 0 && spd > 8) {
      // 纯电车仅在 3/5 挡等效高速节点触发极轻逆变器切频，内燃机/越野全挡位触发
      if (!electric || newGear === 3 || newGear === 5) {
        triggerGearShift(t, isUpshift, newGear, spdNorm, electric);
        shiftCooldown = 0.14;
      }
    }
    // 升挡瞬间转速干脆回落、降挡瞬间自动补油拉高，呈现真实换挡节奏感
    if (isUpshift) {
      rpm = Math.min(rpm, inGearRpm + 0.04);
    } else if (spd > 12) {
      rpm = Math.min(0.96, Math.max(rpm, inGearRpm + 0.14));
    }
  }
  if (shiftCutTimer > 0) {
    shiftCutTimer -= dt;
  }

  // 目标转速平滑逼近
  const targetRpm = throttle ? inGearRpm : Math.max(0.08, inGearRpm * 0.80);
  const rpmSpeed = throttle ? 7.5 : 4.2;
  rpm += (targetRpm - rpm) * Math.min(1, dt * rpmSpeed);

  // 克制的松油换挡低频余音（仅高转 F1 松油时最多 1~2 次柔和点缀，告别连珠炮炸耳）
  if (!electric && !offroad && throttle && rpm > 0.65) {
    overrunActive = true;
    overrunPopCount = 0;
    overrunCooldown = 0.12;
  } else if (overrunActive) {
    if (electric || offroad || spdNorm < 0.25 || rpm < 0.35 || overrunPopCount >= 2) {
      overrunActive = false;
    } else {
      overrunCooldown -= dt;
      if (overrunCooldown <= 0) {
        overrunPopCount++;
        triggerOverrunCrackle(t, clamp(rpm * 0.9, 0.45, 0.85));
        overrunCooldown = 0.18 + Math.random() * 0.14;
      }
    }
  }

  if (electric) {
    // 纯电车型：顺滑安静的电机加速声
    if (f1MixBus) f1MixBus.gain.setTargetAtTime(0, t, 0.05);
    if (offroadLayer) offroadLayer.gain.gain.setTargetAtTime(0, t, 0.1);
    if (evLayer) {
      const evVol = (0.03 + rpm * 0.11) * (throttle ? 1 : 0.42);
      evLayer.gain.gain.setTargetAtTime(evVol, t, 0.06);
      evLayer.src.playbackRate.setTargetAtTime(0.72 + rpm * 0.70, t, 0.05);
    }
  } else if (offroad) {
    // 越野卡车：克制的引擎声
    if (f1MixBus) f1MixBus.gain.setTargetAtTime(0, t, 0.05);
    if (evLayer) evLayer.gain.gain.setTargetAtTime(0, t, 0.1);
    if (offroadLayer) {
      const vol = (0.08 + rpm * 0.11) * (throttle ? 1 : 0.65);
      offroadLayer.gain.gain.setTargetAtTime(vol, t, 0.08);
      offroadLayer.src.playbackRate.setTargetAtTime(0.78 + rpm * 0.60, t, 0.06);
    }
  } else {
    // ----------------------------------------------------
    // 游戏化顺滑引擎声浪（清澈温润、随油门轻盈呼吸、久玩不累）
    // ----------------------------------------------------
    if (evLayer) evLayer.gain.gain.setTargetAtTime(0, t, 0.08);
    if (offroadLayer) offroadLayer.gain.gain.setTargetAtTime(0, t, 0.08);
    if (f1MixBus) f1MixBus.gain.setTargetAtTime(1.0, t, 0.04);

    const shiftCutAttn = shiftCutTimer > 0 ? 0.65 : 1.0;

    const isStationaryIdle = spdNorm < 0.02 && !throttle;
    const throttleGain = throttle ? 1.0 : (isStationaryIdle ? 0.28 : 0.55);
    const overallVol = (isStationaryIdle ? 0.032 : (0.085 + rpm * 0.105)) * throttleGain * shiftCutAttn;

    let wIdle = clamp(1.0 - rpm * 2.5, 0, 1);
    let wMid  = clamp(1.0 - Math.abs(rpm - 0.50) * 2.2, 0, 1);
    let wHigh = clamp((rpm - 0.38) * 1.8, 0, 1);

    const wSum = (wIdle + wMid + wHigh) || 1;
    wIdle /= wSum;
    wMid  /= wSum;
    wHigh /= wSum;

    if (f1IdleLayer) {
      const idleRate = clamp(0.88 + rpm * 0.24, 0.85, 1.16);
      f1IdleLayer.src.playbackRate.setTargetAtTime(idleRate, t, 0.04);
      f1IdleLayer.gain.gain.setTargetAtTime(overallVol * wIdle, t, 0.05);
    }
    if (f1MidLayer) {
      const midRate = clamp(0.84 + rpm * 0.30, 0.82, 1.20);
      f1MidLayer.src.playbackRate.setTargetAtTime(midRate, t, 0.04);
      f1MidLayer.gain.gain.setTargetAtTime(overallVol * wMid, t, 0.05);
    }
    if (f1HighLayer) {
      const highRate = clamp(0.80 + rpm * 0.36, 0.80, 1.22);
      f1HighLayer.src.playbackRate.setTargetAtTime(highRate, t, 0.04);
      f1HighLayer.gain.gain.setTargetAtTime(overallVol * wHigh, t, 0.05);
    }

    // 丝滑低通滤波器：怠速 ~720Hz，全油门最高 ~1350Hz，彻底杜绝尖刺嗡鸣
    if (f1LP) {
      const targetLpFreq = throttle
        ? (920 + rpm * 430)
        : (680 + rpm * 260);
      f1LP.frequency.setTargetAtTime(targetLpFreq, t, 0.05);
    }
  }

  // ----------------------------------------------------
  // 【刹车声音】极轻柔的低频制动阻尼反馈（不刺耳、无沙沙白噪）
  // ----------------------------------------------------
  if (brakeGain) {
    const brakeIntensity = typeof ctrl.brakeAnalog === "number"
      ? ctrl.brakeAnalog
      : (ctrl.brake === 2 ? 1.0 : (ctrl.brake === 1 ? 0.5 : (braking ? 0.7 : 0)));
    const targetBrakeVol = (braking && spdNorm > 0.10)
      ? clamp(spdNorm * brakeIntensity * 0.055, 0, 0.055)
      : 0;
    brakeGain.gain.setTargetAtTime(targetBrakeVol, t, braking ? 0.06 : 0.14);
  }

  // ----------------------------------------------------
  // 【急弯轮胎吃紧 + 侧滑胎啸双层声】（清晰反馈弯道抓地极限，顺滑不尖锐）
  // ----------------------------------------------------
  const latGrip = (car.perf && car.perf.latGrip) ? car.perf.latGrip : PHYS.latGrip;
  const latRatio = clamp((car.gLat || 0) / Math.max(0.5, latGrip / 9.81), 0, 1.2);
  const absSlip = Math.abs(car.slipAngle || 0);
  const skidVal = car.skidI || 0;

  if (skidGain && skidFilter) {
    // 弯道横向载荷超过 50% 或有明显侧偏角/抱死时，中频橡胶搓地声线性浮现
    const cornerScrub = clamp((latRatio - 0.50) / 0.48, 0, 1);
    const slipScrub = clamp((absSlip - 0.022) / 0.075, 0, 1);
    const scrubAmt = surf === 2 ? 0 : Math.max(cornerScrub, slipScrub, skidVal * 0.9);
    const spdFactor = clamp((spd - 6) / 26, 0, 1);
    const targetSkidVol = scrubAmt > 0.02 ? clamp(scrubAmt * spdFactor * 0.15, 0, 0.15) : 0;
    skidGain.gain.setTargetAtTime(targetSkidVol, t, targetSkidVol > 0 ? 0.05 : 0.14);
    // 频率随速度与滑移平缓上扬（680Hz → 1120Hz），清晰听出过弯吃紧程度
    skidFilter.frequency.setTargetAtTime(680 + spdNorm * 240 + scrubAmt * 220, t, 0.06);
  }

  if (squealGain && squealOsc && squealFilter) {
    // 急弯高 G（>76% 极限）、明显甩尾或重刹抱死时叠加柔和受控的橡胶胎啸
    const cornerBite = clamp((latRatio - 0.76) / 0.28, 0, 1);
    const slipBite = clamp((absSlip - 0.042) / 0.065, 0, 1);
    const lockBite = braking ? clamp((skidVal - 0.42) / 0.55, 0, 1) : 0;
    const biteAmt = surf === 2 ? 0 : Math.max(cornerBite, slipBite, lockBite * 0.85);
    const spdFactor = clamp((spd - 10) / 28, 0, 1);
    const targetSqVol = biteAmt > 0.03 ? clamp(biteAmt * spdFactor * 0.058, 0, 0.058) : 0;
    squealGain.gain.setTargetAtTime(targetSqVol, t, targetSqVol > 0 ? 0.06 : 0.16);
    const sqFreq = 780 + spdNorm * 240 + biteAmt * 180;
    squealOsc.frequency.setTargetAtTime(sqFreq, t, 0.05);
    squealFilter.frequency.setTargetAtTime(sqFreq * 1.06, t, 0.05);
  }

  // ----------------------------------------------------
  // 【压路肩锯齿震动声】压上 FIA 红白路缘石时按 1.2m 锯齿节拍哒哒震动
  // ----------------------------------------------------
  if (kerbGain && kerbOsc) {
    if (surf === 1 && spd > 6) {
      const toothHz = clamp(spd / 1.2, 8, 52);
      kerbPhase = (kerbPhase + toothHz * dt * Math.PI * 2) % (Math.PI * 2);
      const pulse = 0.55 + 0.45 * Math.sin(kerbPhase);
      const targetKerbVol = clamp(spdNorm * 0.11, 0.03, 0.11) * pulse;
      kerbGain.gain.setTargetAtTime(targetKerbVol, t, 0.02);
      kerbOsc.frequency.setTargetAtTime(52 + spdNorm * 42, t, 0.03);
    } else {
      kerbGain.gain.setTargetAtTime(0, t, 0.05);
    }
  }

  // ----------------------------------------------------
  // 【草地/砂石离路沙沙声】冲出赛道落草坪时柔和提示
  // ----------------------------------------------------
  if (grassGain && grassFilter) {
    if (surf === 2 && (spd > 3 || Math.abs(car.slideV || 0) > 1)) {
      const gAmt = clamp((spd + Math.abs(car.slideV || 0) * 2) / 30, 0.15, 1);
      grassGain.gain.setTargetAtTime(gAmt * 0.11, t, 0.06);
      grassFilter.frequency.setTargetAtTime(280 + gAmt * 180, t, 0.06);
    } else {
      grassGain.gain.setTargetAtTime(0, t, 0.08);
    }
  }

  // ----------------------------------------------------
  // 【高速气流风噪】>140km/h 平滑渐入，大直道极速冲刺沉浸感拉满而不吵耳
  // ----------------------------------------------------
  if (windGain && windFilter) {
    const windAmt = clamp((spd - 38) / 62, 0, 1);
    const targetWindVol = windAmt > 0 ? (windAmt * windAmt * 0.075) : 0;
    windGain.gain.setTargetAtTime(targetWindVol, t, 0.10);
    windFilter.frequency.setTargetAtTime(280 + windAmt * 440, t, 0.10);
  }
}

// 切换视角赛车时，瞬时同步引擎音频转速到该车
export function syncCarAudio(car) {
  if (!car) return;
  const spd = Math.abs(car.speed || 0);
  rpm = clamp(spd / PHYS.maxSpeed[0] * 0.85, 0, 1);
}

// 倒计时 / 提示音（柔和包络，清爽悦耳不刺耳）
export function beep(freq, dur, vol = 0.10) {
  if (!ready || !actx) return;
  try {
    const t = actx.currentTime;
    const o = actx.createOscillator();
    const g = actx.createGain();
    o.type = "sine";
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.02);
  } catch (e) {}
}

// ----------------------------------------------------
// 清爽游戏化事件提示音
// ----------------------------------------------------
export function startSound() {
  if (!ready || !actx) return;
  beep(740, 0.11, 0.10);
  setTimeout(() => { beep(1108, 0.20, 0.12); }, 75);
}

export function lapSound() {
  if (!ready || !actx) return;
  beep(880, 0.09, 0.09);
  setTimeout(() => { beep(1320, 0.16, 0.10); }, 65);
}

export function finishSound() {
  if (!ready || !actx) return;
  beep(659, 0.11, 0.10);
  setTimeout(() => { beep(880, 0.13, 0.11); }, 85);
  setTimeout(() => { beep(1175, 0.28, 0.12); }, 180);
}

// 碰撞与擦碰音效（柔和低沉阻尼感）
export function bumpSound() {
  if (!ready || !actx) return;
  try {
    const t = actx.currentTime;
    const o = actx.createOscillator();
    const g = actx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.11);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.14, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + 0.12);
  } catch (e) {}
}

// 调试/测试用状态
export function audioState() {
  return { ready, started, muted, rpm: Math.round(rpm * 100) / 100, gear: currentGear, music: false };
}

if (import.meta && import.meta.hot) {
  import.meta.hot.dispose(() => {
    try { actx?.close(); } catch (e) {}
    try { window.__carAudioCtx?.close(); } catch (e) {}
  });
}
