// 避免 HMR 重载时旧 AudioContext 驻留导致声音重叠
if (typeof window !== "undefined" && window.__carAudioCtx) {
  try { window.__carAudioCtx.close(); } catch (e) {}
}

import { brakeLoad, chassisFor, FORMULA, KART, TRUCK } from "../car/handling.js";
import { canRollOnWheels } from "../car/crash.js";
import { drivenSpeed } from "../car/grassTraction.js";
import { createElectricMotor } from "./electricMotor.js";
import { createImpactAudio } from "./impactAudio.js";
import { createTracksideMixer, createTrafficMixer } from "./tracksideAudio.js";
import { createFormulaEngine, formulaGear } from "./formulaEngine.js";
import { currentTrackId, LAP_LENGTH } from "../track/geometry.js";
import { PHYS } from "../config.js";
import { clamp } from "../utils.js";

const OFFROAD_FILE = "./music/offroad_engine_loop.mp3";

// Web Audio 上下文与主混音总线
let actx = null, master = null, onboard = null;
let trackside = null, traffic = null;
let carTone, carLevel, feedback;
let cabinMix = 0;
let impactAudio;
let electricMotor = null, offroadLayer = null;
let loadingTruck = false;
let ready = false, started = false, muted = false;
let audibleCar = null;
let rpm = 0;

// ==========================================
// F1 合成引擎、机械录音与空间混响
// ==========================================
let f1MixBus = null;
let driveEngine = null;
let blipTimer = 0;
let f1Shaper = null, f1HP = null, f1LP = null;
let f1Formant1 = null, f1Formant2 = null, f1Formant3 = null;
let f1DryGain = null, f1Convolver = null, f1WetGain = null;

// 独立低频刹车磨盘声网络（纯程序化，低通 420Hz，温和阻尼质感）
let brakeSource = null, brakeFilter = null, brakeGain = null;

// 急弯轮胎双层声：中频橡胶搓地噪声 + 受控柔和胎啸音色（绝不刺耳）
let skidSource = null, skidFilter = null, skidGain = null;
let squealOsc = null, squealFilter = null, squealGain = null;

// 压路肩锯齿震动声（随车速变频的 FIA 路缘石哒哒震动）
let kerbOsc = null, kerbFilter = null, kerbGain = null;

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
// 直接进入观战时可能到高速行驶才第一次按键。加载比赛时先构建音频图，
// 交互前保持暂停，不把波形、混响和各声源的初始化留在切换机位的那一帧。
// ----------------------------------------------------
export function prepareAudio() {
  if (actx) return;
  try {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    window.__carAudioCtx = actx;
    if (!started) actx.suspend().catch(() => {});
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
    onboard = actx.createGain();
    onboard.connect(master);
    impactAudio = createImpactAudio(actx, onboard);

    // 自车单独混音，头盔/车窗滤波和近车让位都不影响提示音、碰撞或对手声道。
    carLevel = actx.createGain();
    carTone = actx.createBiquadFilter();
    carTone.type = "lowpass";
    carTone.frequency.value = 12500;
    carTone.Q.value = .6;
    feedback = actx.createGain();
    feedback.connect(carTone).connect(carLevel).connect(onboard);

    // ==========================================
    // 搭建 F1 / 赛车 DSP 引擎总线
    // ==========================================
    f1MixBus = actx.createGain();
    f1MixBus.gain.value = 0; // 默认静音

    const noiseBuf = generateNoiseBuffer(actx, 1.2);
    electricMotor = createElectricMotor(actx, carTone, noiseBuf);
    driveEngine = createFormulaEngine(actx, f1MixBus, noiseBuf);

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
    f1Formant3.frequency.value = 595;
    f1Formant3.Q.value = 1.1;
    f1Formant3.gain.value = -4.3; // 适度衰减易产生听觉疲劳的中高频区

    // 油门和排气负载控制高频延伸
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

    f1LP.connect(f1DryGain).connect(carTone);
    f1LP.connect(f1Convolver).connect(f1WetGain).connect(carTone);

    // ==========================================
    // 独立温和刹车声音总线（碳陶刹车盘机械咬合，低通 550Hz，纯程序化）
    // ==========================================
    brakeSource = actx.createBufferSource();
    brakeSource.buffer = noiseBuf;
    brakeSource.loop = true;
    brakeFilter = actx.createBiquadFilter();
    brakeFilter.type = "lowpass";
    brakeFilter.frequency.value = 420; // 低沉柔和的制动阻尼反馈，杜绝沙沙白噪感
    brakeGain = actx.createGain();
    brakeGain.gain.value = 0;
    brakeSource.connect(brakeFilter).connect(brakeGain).connect(feedback);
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
    skidSource.connect(skidFilter).connect(skidGain).connect(carTone);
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
    squealOsc.connect(squealFilter).connect(squealGain).connect(carTone);
    squealOsc.start();

    // ==========================================
    // 压路肩锯齿震动声（低沉有节奏的哒哒声，频率随车速变化）
    // ==========================================
    kerbOsc = actx.createOscillator();
    // 在音频时钟上产生路肩撞击脉冲，避免帧率低时发生节拍混叠。
    kerbOsc.setPeriodicWave(actx.createPeriodicWave(
      new Float32Array(9), new Float32Array([0, 0.65, 1, 0.78, 0.55, 0.4, 0.28, 0.19, 0.12])
    ));
    kerbOsc.frequency.value = 68;
    kerbFilter = actx.createBiquadFilter();
    kerbFilter.type = "lowpass";
    kerbFilter.frequency.value = 260;
    kerbGain = actx.createGain();
    kerbGain.gain.value = 0;
    kerbOsc.connect(kerbFilter).connect(kerbGain).connect(feedback);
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
    grassSource.connect(grassFilter).connect(grassGain).connect(carTone);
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
    windSource.connect(windFilter).connect(windGain).connect(carTone);
    windSource.start();
  } catch (e) {
    // 某些浏览器要求在用户手势中创建上下文，允许首次交互时重试。
    actx?.close().catch(() => {});
    actx = master = null;
  }
}

// 只有参赛阵容中有卡车时才下载、解码这段循环音频，切车时可直接使用。
export async function prepareCarAudio(cars) {
  if (!actx || offroadLayer || loadingTruck || !cars.some(car => chassisFor(car) === TRUCK)) return;
  loadingTruck = true;
  try {
    const response = await fetch(OFFROAD_FILE);
    if (!response.ok) return;
    const buffer = await actx.decodeAudioData(await response.arrayBuffer());
    const src = actx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const gain = actx.createGain();
    gain.gain.value = 0;
    src.connect(gain).connect(carTone);
    src.start();
    offroadLayer = { src, gain };
    driveEngine.samples.truck = buffer;
  } catch {
    // 可选录音不可用时保留风噪、轮胎和碰撞声。
  } finally {
    loadingTruck = false;
  }
}

// ----------------------------------------------------
// 按速度与挡位区分的拟真换挡音效（升挡气动顿挫切火 / 降挡自动补油低吼）
// ----------------------------------------------------
function triggerGearShift(t, isUpshift, gear, spdNorm) {
  if (!actx || !ready) return;
  try {
    const gearRatio = clamp((gear - 1) / 7, 0, 1);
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
      thump.connect(tg).connect(feedback);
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
      click.connect(cg).connect(feedback);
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
      blip.connect(lp).connect(bg).connect(carTone);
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
    o.connect(g).connect(carTone);
    o.start(t);
    o.stop(t + dur + 0.01);
  } catch (e) {}
}

// 首次交互时解锁 AudioContext（浏览器自动播放策略）
export function setupAudio() {
  const kick = async () => {
    if (started) return;
    started = true;
    prepareAudio();
    if (!actx) { started = false; return; }
    try {
      await actx.resume();
      ready = true;
    } catch {
      started = false;
    }
  };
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
  if (!ready || !actx) return;
  const t = actx.currentTime;
  stopTrackside(t);
  stopTraffic();
  cabinMix = 0;
  rpm = 0.05;
  audibleCar = null;
  overrunActive = false;
  if (f1MixBus) f1MixBus.gain.setTargetAtTime(0, t, 0.015);
  shiftCutTimer = blipTimer = shiftCooldown = 0;
  currentGear = 1;
  if (f1WetGain) f1WetGain.gain.setTargetAtTime(0, t, 0.012);
  if (brakeGain)   brakeGain.gain.setTargetAtTime(0, t, 0.015);
  if (skidGain)    skidGain.gain.setTargetAtTime(0, t, 0.015);
  if (squealGain)  squealGain.gain.setTargetAtTime(0, t, 0.015);
  if (kerbGain)    kerbGain.gain.setTargetAtTime(0, t, 0.015);
  if (grassGain)   grassGain.gain.setTargetAtTime(0, t, 0.015);
  if (windGain)    windGain.gain.setTargetAtTime(0, t, 0.015);
  electricMotor?.silence(t);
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

function stopTraffic() {
  traffic?.stop();
  traffic = null;
}

function mixFollowView(t, dt, car, cars, view, openCockpit) {
  let proximity = 0;
  if (!muted && cars?.length > 1) {
    traffic ??= createTrafficMixer(actx, onboard, driveEngine.samples, car);
    proximity = traffic.update(cars, dt, view, t);
  } else stopTraffic();

  // 镜头进入座舱时逐渐收掉高频，封闭式车厢的隔音更强。
  cabinMix = view?.cabin ?? 0;
  const cutoff = 12500 * ((openCockpit ? 3200 : 1650) / 12500) ** cabinMix;
  carTone.frequency.setTargetAtTime(cutoff, t, .035);
  feedback.gain.setTargetAtTime(.4 + .6 * cabinMix, t, .035);
  carLevel.gain.setTargetAtTime(1 - .32 * proximity, t, .045);
}

function stopTrackside(t) {
  if (!trackside) return;
  trackside.stop(t);
  trackside = null;
  onboard.gain.setTargetAtTime(1, t, .018);
}

// 只为固定机位创建场边声源。切机位或回放跳转时丢弃前一段的传播历史和反射尾音。
export function updateTracksideAudio(cars, station, dt, reset = false) {
  if (!ready || !actx) return;
  if (!trackside || trackside.station !== station || reset) {
    if (trackside) trackside.stop();
    else {
      silenceAudio();
      onboard.gain.setTargetAtTime(0, actx.currentTime, .012);
    }
    trackside = createTracksideMixer(actx, master, driveEngine.samples, station);
  }
  trackside.update(cars, dt);
}

// ----------------------------------------------------
// 每帧驱动：严格遵循游戏生命周期（面板打开/未开赛强制绝对静音）
// ----------------------------------------------------
export function updateAudio(car, input, dt, racing, cars, view) {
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
  stopTrackside(t);
  if (car !== audibleCar) syncCarAudio(car);
  const ctrl = input || NO_CTRL;
  const spd = Math.abs(car.speed || 0);
  const carVmax = (car.perf && car.perf.maxSpeed) ? car.perf.maxSpeed[0] : PHYS.maxSpeed[0];
  const spdNorm = clamp(spd / Math.max(40, carVmax), 0, 1);
  const wheelSpeed = drivenSpeed(car);
  const wheelNorm = clamp(wheelSpeed / Math.max(40, carVmax), 0, 1);
  const chassis = chassisFor(car);
  const offroad = chassis === TRUCK;
  const formula = chassis === FORMULA;
  const electric = !formula && !offroad;
  mixFollowView(t, dt, car, cars, view, formula || chassis === KART);
  const brakeIntensity = brakeLoad(car);
  const braking = brakeIntensity > 0;
  const pedal = car.isRemote ? Number(!!car.inUp) : car.throttlePress ?? (ctrl.up ? ctrl.throttle ?? 1 : 0);
  const load = braking ? 0 : clamp(pedal, 0, 1);
  const throttle = load > 0.05;
  const surf = car.surf ?? 0;
  const grounded = canRollOnWheels(car);
  const grass = grounded ? car.grassFraction ?? Number(surf === 2) : 0;
  const paved = grounded ? 1 - grass : 0;

  // 齿比与挡内转速计算（按当前车型极速映射，带迟滞防抖）
  // 发动机与电机跟随驱动轮速，风噪和路面声仍由车身速度决定。
  const { gear: newGear, inGearRpm } = electric
    ? { gear: currentGear, inGearRpm: wheelNorm }
    : formula
      ? formulaGear(wheelNorm, currentGear)
      : calculateGearAndRpm(wheelNorm, currentGear);
  shiftCutTimer = Math.max(0, shiftCutTimer - dt);
  blipTimer = Math.max(0, blipTimer - dt);
  if (shiftCooldown > 0) shiftCooldown -= dt;

  // 换挡切火 / 降挡补油动作（不同速度与挡位音色不同，转速干脆阶跃）
  if (newGear !== currentGear) {
    const isUpshift = newGear > currentGear;
    currentGear = newGear;
    shiftCutTimer = isUpshift ? 0.052 : 0;
    blipTimer = !isUpshift && spd > 12 ? 0.088 : 0;
    if (shiftCooldown <= 0 && spd > 8) {
      triggerGearShift(t, isUpshift, newGear, spdNorm);
      shiftCooldown = 0.14;
    }
    // 升挡瞬间转速干脆回落、降挡瞬间自动补油拉高，呈现真实换挡节奏感
    if (isUpshift) {
      rpm = Math.min(rpm, inGearRpm + 0.04);
    } else if (spd > 12) {
      rpm = Math.min(0.96, Math.max(rpm, inGearRpm + 0.14));
    }
  }
  // 离合器接合后转速跟随车轮，松油时改变负载与音色。起步允许离合器打滑。
  const launch = 0.23 + 0.27 * load;
  const targetRpm = electric ? wheelNorm
    : formula ? Math.max(launch, inGearRpm)
    : throttle ? inGearRpm : Math.max(0.08, inGearRpm * 0.80);
  rpm += (targetRpm - rpm) * (1 - Math.exp(-dt * (formula ? 20 : throttle ? 7.5 : 4.2)));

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
    electricMotor.update(t, wheelSpeed, wheelNorm, load, brakeIntensity, cabinMix);
  } else if (offroad) {
    // 越野卡车：克制的引擎声
    if (f1MixBus) f1MixBus.gain.setTargetAtTime(0, t, 0.05);
    electricMotor?.silence(t);
    if (offroadLayer) {
      const vol = (0.08 + rpm * 0.11) * (throttle ? 1 : 0.65) * (1.18 - .38 * cabinMix);
      offroadLayer.gain.gain.setTargetAtTime(vol, t, 0.08);
      offroadLayer.src.playbackRate.setTargetAtTime(0.78 + rpm * 0.60, t, 0.06);
    }
  } else {
    // ----------------------------------------------------
    electricMotor?.silence(t);
    if (offroadLayer) offroadLayer.gain.gain.setTargetAtTime(0, t, 0.08);
    f1MixBus.gain.setTargetAtTime(1, t, 0.026);
    const s = car.trackS ?? 0;
    const inStands = currentTrackId === "shanghai" && (s > LAP_LENGTH - 150 || s < 220);
    const underBridge = inStands && (Math.abs(s - 51) < 11 || Math.abs(s - 211) < 11);
    const reflection = underBridge ? 0.44 : inStands ? 0.27 : 0.105;
    f1WetGain.gain.setTargetAtTime(reflection * (1.3 - .85 * cabinMix), t, underBridge ? 0.038 : 0.12);
    driveEngine.update(t, dt, rpm, load, shiftCutTimer > 0, blipTimer > 0, cabinMix);
    f1LP.frequency.setTargetAtTime(1650 + rpm * 2900 + load * 1200, t, 0.032);
  }

  // ----------------------------------------------------
  // 【刹车声音】极轻柔的低频制动阻尼反馈（不刺耳、无沙沙白噪）
  // ----------------------------------------------------
  if (brakeGain) {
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
    const scrubAmt = paved * Math.max(cornerScrub, slipScrub, skidVal * 0.9);
    const spdFactor = clamp((spd - 6) / 26, 0, 1);
    // 车外能听到直道滚动声，侧滑时仍保留原有的抓地提示。
    const rolling = paved * spdNorm * (.09 - .065 * cabinMix);
    const skid = scrubAmt > .02 ? scrubAmt * spdFactor * .24 : 0;
    skidGain.gain.setTargetAtTime(Math.min(.24, rolling + skid), t, skid > 0 ? .05 : .14);
    // 频率随速度与滑移平缓上扬（680Hz → 1120Hz），清晰听出过弯吃紧程度
    skidFilter.frequency.setTargetAtTime(680 + spdNorm * 240 + scrubAmt * 220, t, 0.06);
  }

  if (squealGain && squealOsc && squealFilter) {
    // 急弯高 G（>76% 极限）、明显甩尾或重刹抱死时叠加柔和受控的橡胶胎啸
    const cornerBite = clamp((latRatio - 0.76) / 0.28, 0, 1);
    const slipBite = clamp((absSlip - 0.042) / 0.065, 0, 1);
    const lockBite = braking ? clamp((skidVal - 0.42) / 0.55, 0, 1) : 0;
    const biteAmt = paved * Math.max(cornerBite, slipBite, lockBite * 0.85);
    const spdFactor = clamp((spd - 10) / 28, 0, 1);
    // 电车只保留上面的橡胶摩擦噪声，避免三角波随抓地变化发出短促尖音。
    const targetSqVol = !electric && biteAmt > 0.03 ? clamp(biteAmt * spdFactor * 0.035, 0, 0.035) : 0;
    squealGain.gain.setTargetAtTime(targetSqVol, t, targetSqVol > 0 ? 0.06 : 0.16);
    const sqFreq = 780 + spdNorm * 240 + biteAmt * 180;
    squealOsc.frequency.setTargetAtTime(sqFreq, t, 0.05);
    squealFilter.frequency.setTargetAtTime(sqFreq * 1.06, t, 0.05);
  }

  // ----------------------------------------------------
  // 【压路肩锯齿震动声】压上 FIA 红白路缘石时按 1.2m 锯齿节拍哒哒震动
  // ----------------------------------------------------
  if (kerbGain && kerbOsc) {
    if (grounded && surf === 1 && spd > 6) {
      const toothHz = clamp(spd / 1.2, 5, 95);
      kerbGain.gain.setTargetAtTime(0.055 + spdNorm * 0.12, t, 0.009);
      kerbOsc.frequency.setTargetAtTime(toothHz, t, 0.015);
    } else {
      kerbGain.gain.setTargetAtTime(0, t, 0.05);
    }
  }

  // ----------------------------------------------------
  // 【草地/砂石离路沙沙声】冲出赛道落草坪时柔和提示
  // ----------------------------------------------------
  if (grassGain && grassFilter) {
    if (grass && (wheelSpeed > 3 || Math.abs(car.slideV || 0) > 1)) {
      const gAmt = clamp((wheelSpeed + Math.abs(car.slideV || 0) * 2) / 30, 0.15, 1);
      grassGain.gain.setTargetAtTime(grass * gAmt * 0.11, t, 0.06);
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
    const targetWindVol = windAmt * windAmt * (.27 - cabinMix * (formula ? .10 : .20));
    windGain.gain.setTargetAtTime(targetWindVol, t, 0.10);
    windFilter.frequency.setTargetAtTime(280 + windAmt * (640 - 310 * cabinMix), t, 0.10);
  }
}

// 切换视角赛车时，瞬时同步引擎音频转速到该车
export function syncCarAudio(car) {
  if (!car) return;
  stopTraffic();
  audibleCar = car;
  const spd = drivenSpeed(car);
  const v = clamp(spd / Math.max(40, car.perf?.maxSpeed?.[0] || PHYS.maxSpeed[0]), 0, 1);
  const chassis = chassisFor(car);
  const state = chassis === FORMULA ? formulaGear(v)
    : chassis === TRUCK ? calculateGearAndRpm(v, 1)
    : { gear: 1, inGearRpm: v };
  currentGear = state.gear;
  rpm = state.inGearRpm;
  shiftCutTimer = blipTimer = shiftCooldown = 0;
  overrunActive = false;
}

// 倒计时 / 提示音（柔和包络，清爽悦耳不刺耳）
export function beep(freq, dur, vol = 0.10) {
  if (!ready || !actx || trackside) return;
  try {
    const t = actx.currentTime;
    const o = actx.createOscillator();
    const g = actx.createGain();
    o.type = "sine";
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(onboard);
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

export function playImpacts(listener, hits) {
  if (!ready || muted || !hits.length || actx.state !== "running") return;
  impactAudio(traffic?.listener ?? listener, hits, trackside?.impacts);
}

// 调试/测试用状态
export function audioState() {
  return { ready, started, muted, rpm: Math.round(rpm * 100) / 100, gear: currentGear, music: false,
    trackside: !!trackside, voices: trackside?.size ?? 0, rivals: traffic?.size ?? 0, cabin: cabinMix };
}

if (import.meta && import.meta.hot) {
  import.meta.hot.dispose(() => {
    try { actx?.close(); } catch (e) {}
    try { window.__carAudioCtx?.close(); } catch (e) {}
  });
}
