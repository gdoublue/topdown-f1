import { clamp } from "../utils.js";

// 模态频率、衰减时间、相对振幅。不同接触材料有不同的低频形变、板件余振和摩擦底噪。
const modes = {
  car:      [[72, .075, .43], [129, .059, .24], [231, .044, .19], [465, .032, .09], [1060, .02, .05]],
  concrete: [[57, .095, .55], [103, .062, .29], [184, .044, .2], [348, .028, .12], [775, .02, .08]],
  rail:     [[89, .058, .31], [168, .105, .24], [349, .12, .16], [748, .106, .09], [1513, .094, .055]],
  padding:  [[51, .075, .42], [92, .064, .27], [162, .037, .17], [290, .025, .06]],
};

// 以一组带阻尼的共振器响应短促、错开的激励。缓冲区按需生成并复用。
export function impactSample(rate, material, layer) {
  let seed = 0x6d52ab;
  const noise = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2147483648 - 1;
  };
  const rub = layer === "rub", crack = layer === "crack";
  const data = new Float32Array(Math.ceil(rate * (rub ? 0.65 : 0.53)));
  const soft = material === "padding", metal = material === "rail";
  let low = 0, mid = 0, high = 0, grit = 0, rattle = 0;
  const filter = hz => 1 - Math.exp(-2 * Math.PI * hz / rate);
  const lo = filter(140), md = filter(soft ? 370 : 880), hi = filter(soft ? 1600 : 5200);
  const damp = Math.exp(-1 / (rate * (rub ? .006 : .011)));
  for (let i = 0; i < data.length; i++) {
    const t = i / rate, white = noise();
    low += lo * (white - low);
    mid += md * (white - mid);
    high += hi * (white - high);
    // 间歇的咬合、崩裂和二次碰撞，避免连续白噪声听上去像放气。
    if (noise() < 2 * (rub ? 175 : 56) / rate - 1) grit = 0.35 + Math.abs(noise());
    grit *= damp;
    rattle += (grit - rattle) * 55 / rate;
    if (rub) {
      data[i] = ((mid - low) * .96 + (high - mid) * (metal ? .5 : .25)) * (.14 + grit * .66 + rattle * .3);
    } else if (crack) {
      data[i] = ((high - mid) * .57 + (mid - low) * .82) *
        (.9 * Math.exp(-t * 95) + grit * Math.exp(-t * 8.2));
    } else {
      data[i] = (low * 2.1 + mid * .74 + (high - mid) * .22) *
        (Math.exp(-t * 25) + .43 * grit * Math.exp(-t * 11));
    }
  }
  if (!crack) {
    for (const [hz, decay, gain] of modes[material]) {
      // 两阶递推的阻尼振动。擦碰时用摩擦噪声激励，撞击时由一次冲量激励。
      const w = 2 * Math.PI * hz / rate, r = Math.exp(-1 / (rate * decay));
      const a = 2 * r * Math.cos(w), b = r * r;
      const scale = Math.sin(w) * gain;
      let prev = 0, prev2 = 0;
      for (let i = 0; i < data.length; i++) {
        const drive = rub ? noise() * (metal ? .018 : .008) : i === 0 ? 1 : 0;
        const v = a * prev - b * prev2 + drive * scale;
        data[i] += v;
        prev2 = prev;
        prev = v;
      }
    }
  }
  for (let i = 0; i < data.length; i++) {
    const fade = Math.min(1, i / (.0009 * rate), (data.length - i - 1) / (.018 * rate));
    data[i] = fade * Math.tanh(data[i] * 1.45);
  }
  return data;
}

// 浏览器和试听使用同一条混音链。所有声源都接入已有主音量与限幅器。
export function createImpactAudio(ctx, master) {
  const buffers = new Map();
  let voices = 0;
  function play(material, layer, pan, volume, pitch, output, t) {
    if (volume < .004 || voices >= 24) return;
    const key = material + layer;
    if (!buffers.has(key)) {
      const data = impactSample(ctx.sampleRate, material, layer);
      const buf = ctx.createBuffer(1, data.length, ctx.sampleRate);
      buf.copyToChannel(data, 0);
      buffers.set(key, buf);
    }
    const src = ctx.createBufferSource(), gain = ctx.createGain();
    src.buffer = buffers.get(key);
    src.playbackRate.value = pitch * (.96 + Math.random() * .08);
    src.connect(gain);
    if (ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      gain.connect(panner).connect(output);
    } else gain.connect(output);
    if (layer === "rub") {
      // 相邻颗粒交叉淡化，松开护栏后立即收尾。
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(volume, t + .026);
      gain.gain.setValueAtTime(volume * .8, t + .081);
      gain.gain.linearRampToValueAtTime(0, t + .142);
      src.start(t, .025 + Math.random() * .35);
      src.stop(t + .15);
    } else {
      gain.gain.value = volume;
      src.start(t + (layer === "crack" ? .008 : 0));
    }
    voices++;
    src.onended = () => { voices--; };
  }
  return (listener, hits, field) => {
    if (!hits.length || !listener) return;
    const ca = Math.cos(listener.angle), sa = Math.sin(listener.angle);
    for (const h of hits) {
      const dx = h.x - listener.x, dy = h.y - listener.y;
      const dz = field ? field.height - (h.a?.roadY ?? 0) - .55 : 0;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > 65) continue;
      const pan = clamp((dy * ca - dx * sa) / Math.max(1.7, dist), -.85, .85);
      const level = 1 / (1 + (dist / 11) ** 2);
      const hit = h.strike, mat = h.material;
      // 实时场边碰撞也从麦克风收音，与过车声共用反射、传播延迟和切台淡出。
      const output = field?.output ?? master;
      const t = ctx.currentTime + (field ? dist / field.speedOfSound : 0);
      play(mat, "hit", pan, level * .78 * hit ** .76, 1.14 - .26 * hit, output, t);
      if (mat !== "padding" && hit > .31) {
        play(mat, "crack", pan, level * .67 * (hit - .31), 1.06 - .16 * hit, output, t);
      }
      play(mat, "rub", pan, level * h.rub * (mat === "padding" ? .18 : .4), .74 + .47 * h.rub, output, t);
    }
  };
}
