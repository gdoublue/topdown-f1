import { clamp } from "../utils.js";

// 各挡达到换挡点时的归一化车速。降挡保留迟滞，转速由轮速和当前齿比决定。
const shiftSpeeds = [0.27, 0.383, 0.496, 0.613, 0.724, 0.824, 0.918, 1.01];
const redline = 12500;

export function formulaGear(speed, previous = 1) {
  let i = clamp(previous - 1, 0, shiftSpeeds.length - 1);
  while (i < shiftSpeeds.length - 1 && speed >= shiftSpeeds[i]) i++;
  while (i && speed < shiftSpeeds[i - 1] - 0.045) i--;
  return { gear: i + 1, inGearRpm: clamp(speed / shiftSpeeds[i], 0.23, 1) };
}

// 四冲程 V6，每两转点火六次。循环长度按完整周期取整，各缸加入小幅相位及能量偏差。
// 脉冲先快速升压，再经过短促的排气管反射，避免只有固定音高的振荡器。
function combustion(ctx) {
  const cycles = 36;
  const length = Math.round(ctx.sampleRate * cycles * 120 / redline);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const wave = buffer.getChannelData(0);
  const period = length / (cycles * 6);
  const levels = [1, 0.78, 0.91, 0.73, 0.96, 0.8];
  for (let j = 0; j < cycles * 6; j++) {
    const first = Math.round(period * (j + 0.12 * Math.random()));
    const energy = levels[j % 6] * (0.46 + 0.54 * Math.random());
    for (let i = 0; i < period * 3; i++) {
      const t = i / period;
      const pressure = Math.exp(-5.6 * t) - Math.exp(-44 * t);
      const echo = Math.sin(8.3 * t) * Math.exp(-2.7 * t);
      // 负载下的湍流在每次点火后衰减，不随渲染帧率变化。
      const flow = (Math.random() - 0.5) * 0.39 * Math.exp(-1.65 * t);
      wave[(first + i) % length] += energy * (pressure + 0.21 * echo + flow);
    }
  }
  const average = wave.reduce((sum, v) => sum + v, 0) / length;
  for (let i = 0; i < length; i++) wave[i] = (wave[i] - average) * 1.28;
  return buffer;
}

export function createFormulaEngine(ctx, bus, noise) {
  function layer(buffer, type, freq, q) {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const level = ctx.createGain();
    level.gain.value = 0;
    source.connect(filter).connect(level).connect(bus);
    source.start();
    return (t, rate, gain, hz, lag) => {
      source.playbackRate.setTargetAtTime(rate, t, 0.018);
      level.gain.setTargetAtTime(gain, t, lag);
      filter.frequency.setTargetAtTime(hz, t, 0.04);
    };
  }

  // 车内与场边只共享原始音频缓冲，滤波、播放速率和各车的包络互相独立。
  const samples = { exhaust: combustion(ctx), noise, mechanical: null, truck: null };
  const exhaust = layer(samples.exhaust, "lowpass", 2000, 0.48);
  const induction = layer(noise, "lowpass", 360, 0.7);
  const intake = layer(noise, "bandpass", 900, 0.85);
  const turbo = layer(noise, "bandpass", 1600, 15);
  // 项目自带 domasx2 CC0 循环，70 Hz 对应 8400 rpm 的半阶振动。
  // 异步解码，加载失败时仍有排气和进气声。
  let mechanical;
  fetch("./music/engine_loop_3.wav")
    .then(r => r.arrayBuffer())
    .then(bytes => ctx.decodeAudioData(bytes))
    .then(buf => {
      if (ctx.state === "closed") return;
      samples.mechanical = buf;
      mechanical = layer(buf, "lowpass", 650, 0.7);
    })
    .catch(() => {});

  let boost = 0;
  function update(t, dt, rpm, load, cut, blip, cabin = 0) {
    const open = Math.max(load, blip ? 0.84 : 0);
    const target = open * rpm;
    boost += (target - boost) * (1 - Math.exp(-dt * (target > boost ? 4.5 : 3.2)));
    const release = Math.max(0, boost - target);
    const gain = (0.10 + open * 0.235) * (cut ? 0.16 : 1);
    const lag = cut ? 0.005 : 0.023;
    const rate = rpm * (1 + Math.sin(t * 51) * (rpm < 0.31 ? 0.015 : 0.002));
    // 追尾镜头靠近尾管，座舱里更多声音经动力总成和车架传入。
    exhaust(t, rate, gain * (0.62 + 0.38 * rpm) * (1.75 - .88 * cabin), 850 + rpm * (940 + open * 2800), lag);
    mechanical?.(t, rate * redline / 8400, (0.106 + gain * 0.44) * (.5 + .55 * cabin), 380 + open * 560, lag);
    intake(t, 0.66 + 0.67 * rpm, gain * 0.81 + release * 0.52, 450 + rpm * 1300, 0.035);
    induction(t, 0.39 + rpm * 0.48, 0.035 + open * 0.24, 220 + 210 * rpm, 0.03);
    turbo(t, 1.13 + boost, boost * 0.49 + release * 0.38, 1150 + boost * 2250, 0.065);
  }
  return { update, samples };
}
