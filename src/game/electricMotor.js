import { clamp } from "../utils.js";

// 用转速同步的电磁音和减速齿轮啮合音表现电驱，避免低频排气式的谐波堆叠。
export function createElectricMotor(ctx, output, noise) {
  const bus = ctx.createGain();
  bus.gain.value = 0;
  bus.connect(output);

  function connect(source) {
    const level = ctx.createGain();
    level.gain.value = 0;
    source.connect(level).connect(bus);
    return level.gain;
  }

  // 每个阶次独立淡入淡出，低速时高阶更清晰，高速时收掉刺耳的高频。
  function order(multiplier) {
    const tone = ctx.createOscillator();
    tone.type = "sine";
    const gain = connect(tone);
    tone.start();
    return (t, electricalHz, volume, reset) => {
      const hz = electricalHz * multiplier;
      const low = clamp((hz - 180) / 180, 0, 1);
      const high = 1 / (1 + (hz / 1250) ** 4);
      // 切车、复位时直接定位到新频率，避免跨越整段音域的扫频声。
      const pitch = Math.max(180, hz);
      if (reset) tone.frequency.setValueAtTime(pitch, t);
      else tone.frequency.setTargetAtTime(pitch, t, 0.06);
      gain.setTargetAtTime(volume * low * high, t, 0.075);
    };
  }

  const field = order(1);
  const magnetic = order(2);
  const mesh = order(4.25);

  // 窄带气流质感托住低速起步，避免只有裸露的正弦音。
  const source = ctx.createBufferSource();
  source.buffer = noise;
  source.loop = true;
  const band = ctx.createBiquadFilter();
  band.type = "bandpass";
  band.Q.value = 4;
  source.connect(band);
  const texture = connect(band);
  source.start();

  let previousRatio = null;
  return {
    silence(t) {
      if (previousRatio === null) return;
      previousRatio = null;
      bus.gain.setTargetAtTime(0, t, 0.015);
    },
    update(t, speed, ratio, load, brake, cabin = 0) {
      const reset = previousRatio === null || Math.abs(ratio - previousRatio) > 0.12;
      previousRatio = ratio;
      const moving = clamp((speed - 0.15) / 1.85, 0, 1);
      bus.gain.setTargetAtTime(moving, t, moving ? 0.035 : 0.015);

      // 按游戏内最高车速标定电频率。踏板只影响音量与音色，不改变音高。
      const electricalHz = ratio * 1320;
      const torque = Math.max(load, brake * 0.55);
      // 封闭车厢衰减高阶啸叫，保留随负载变化的电机基音。
      field(t, electricalHz, (0.016 + 0.048 * torque) * (1 - .21 * cabin), reset);
      magnetic(t, electricalHz, (0.010 + 0.032 * torque) * (1 - .55 * cabin), reset);
      mesh(t, electricalHz, (0.006 + 0.017 * load) * (1 - .65 * cabin), reset);
      band.frequency.setTargetAtTime(325 + 720 * ratio, t, 0.1);
      texture.setTargetAtTime(0.12 + 0.28 * torque, t, 0.085);
    },
  };
}
