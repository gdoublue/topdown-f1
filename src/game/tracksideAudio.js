import { clamp } from "../utils.js";
import { PHYS } from "../config.js";
import { canRollOnWheels, planarVelocity } from "../car/crash.js";
import { brakeLoad, chassisFor, FORMULA, KART, TRUCK } from "../car/handling.js";
import { drivenSpeed } from "../car/grassTraction.js";
import { formulaGear } from "./formulaEngine.js";

const SOUND_SPEED = 343;
const RANGE = 320;
const MAX_VOICES = 6;
const TRAFFIC_RANGE = 72;
const MAX_RIVALS = 4;

// 听音点跟随焦点车。镜头后撤不改变并排时刻，左右看则旋转听音方向。
export function followMic(car, view, mic = { position: {}, listener: {} }) {
  const { position, listener } = mic;
  const velocity = planarVelocity(car);
  mic.car = car;
  mic.cabin = view?.cabin ?? 0;
  const body = chassisFor(car);
  mic.enclosed = body !== FORMULA && body !== KART;
  position.x = listener.x = car.x;
  position.z = listener.y = car.y;
  position.y = (car.roadY ?? car.visY ?? 0) + (car.crash?.h || 0) + (mic.enclosed ? 1.2 : .9);
  listener.angle = view?.angle ?? car.angle;
  listener.vx = velocity.vx;
  listener.vy = velocity.vy;
  listener.vh = car.crash?.vh ?? car.speed * (car.roadPitch || 0);
  return mic;
}

// 世界坐标 X/Z 对应物理平面的 x/y。速度取底盘世界速度，空转只影响转速。
export function measurePass(car, station, out = {}) {
  return orientPass(measureSource(car, station, out), station);
}

function measureSource(car, station, out) {
  const { position, listener } = station;
  const dx = car.x - position.x, dy = car.y - position.z;
  const height = (car.roadY ?? car.visY ?? 0) + (car.crash?.h || 0) + .55 - position.y;
  const distance = Math.max(1, Math.hypot(dx, dy, height));
  const { vx, vy } = planarVelocity(car);
  const vertical = car.crash?.vh ?? car.speed * (car.roadPitch || 0);
  const radial = (dx * vx + dy * vy + height * vertical) / distance;
  const tail = (dx * Math.cos(car.angle) + dy * Math.sin(car.angle)) / distance;
  out.dx = dx;
  out.dy = dy;
  out.height = height;
  out.distance = distance;
  // 沿声源方向投影双方速度。同速同向时分子分母相等，发动机不会凭空变调。
  const receiver = station.car ? (dx * listener.vx + dy * listener.vy + height * listener.vh) / distance : 0;
  const arrivalSpeed = SOUND_SPEED + clamp(receiver, -130, 130);
  out.doppler = arrivalSpeed / (SOUND_SPEED + clamp(radial, -130, 130));
  out.delay = distance / arrivalSpeed;
  out.tail = (1 + tail) * .5;
  return out;
}

// 声源按传播时间延迟，听音方向按接收时的镜头计算。转动云台时无需重启或等待远处的声源。
function orientPass(out, station) {
  const { dx, dy, height, distance } = out;
  const ca = Math.cos(station.listener.angle), sa = Math.sin(station.listener.angle);
  const along = dx * ca + dy * sa, side = dy * ca - dx * sa;
  const front = along / distance;
  if (station.car) {
    // 加宽近处侧后方的声像，在对手进入画面前就能辨认是哪一侧。
    out.pan = .94 * side / Math.hypot(side, .39 * along, height, .82);
    const fade = clamp((TRAFFIC_RANGE - distance) / 32, 0, 1);
    const cabin = station.cabin * (station.enclosed ? 1 : .60);
    out.level = (1.08 - .18 * cabin - .10 * front) * fade * fade / (1 + (distance / 8) ** 2) ** .66;
    out.cutoff = (8200 + 2100 * front) * (1 - .76 * cabin) / (1 + distance / 60);
    return out;
  }
  const fade = clamp((RANGE - distance) / 130, 0, 1);
  const spread = .62 + .32 / (1 + distance / 95);
  out.pan = clamp(side / distance * 1.1, -1, 1) * spread;
  out.level = fade * fade * (3 - 2 * fade) * (.90 + .10 * front) / Math.hypot(1, distance / 16);
  out.cutoff = 700 + (7900 + 2200 * front) / (1 + (distance / 69) ** 1.62);
  return out;
}

// 保存发声时的状态，按声波到达麦克风的时刻播放。多普勒只施加一次，
// 不用每帧改变 DelayNode 的延迟，避免掉帧、加速播放时音高抖动。
export function createPassHistory(station, body) {
  const frames = new Array(96); // 320 m 内延迟 < 1 s，每秒最多采样 75 次
  let first = 0, count = 0, last = -Infinity, gear, shiftUntil = 0;
  return (car, time) => {
    if (time - last >= 1 / 75) {
      const index = (first + count) % frames.length;
      const s = measureSource(car, station, frames[index] ??= {});
      s.arrival = time + s.delay;
      s.speed = Math.abs(car.speed);
      s.ratio = clamp(drivenSpeed(car) / Math.max(40, car.perf?.maxSpeed?.[0] ?? PHYS.maxSpeed[0]), 0, 1);
      const brake = brakeLoad(car);
      const pedal = car.isRemote ? Number(!!car.inUp) : car.throttlePress ?? Number(!!car.inUp);
      s.load = brake ? 0 : clamp(pedal, 0, 1);
      if (body === FORMULA) {
        const next = formulaGear(s.ratio, gear);
        if (gear && next.gear > gear) shiftUntil = time + .05;
        if (gear && next.gear < gear) shiftUntil = 0;
        gear = next.gear;
        s.rpm = Math.max(.23 + .27 * s.load, next.inGearRpm);
        if (time < shiftUntil) s.load *= .12;
      }
      s.grounded = canRollOnWheels(car);
      s.grass = car.grassFraction ?? Number(car.surf === 2);
      s.scrub = clamp(Math.max(car.skidI || 0, Math.abs(car.slipAngle || 0) * 9,
        Math.abs(car.gLat || 0) / ((car.perf?.latGrip ?? PHYS.latGrip) / 9.81) - .48,
        brake * .33), 0, 1);
      last = time;
      count++;
    }
    // 切到已有车流的机位时，以首帧代替尚未采集到的历史。
    while (count > 1 && frames[(first + 1) % frames.length].arrival <= time) {
      first = (first + 1) % frames.length;
      count--;
    }
    return orientPass(frames[first], station);
  };
}

function filter(ctx, type, hz, q) {
  const node = ctx.createBiquadFilter();
  node.type = type;
  node.frequency.value = hz;
  node.Q.value = q;
  return node;
}

function createVoice(ctx, output, samples, station, car, index, start) {
  const body = chassisFor(car);
  const sample = createPassHistory(station, body);
  const air = filter(ctx, "lowpass", 4200, .62);
  const level = ctx.createGain();
  level.gain.value = 0;
  const pan = ctx.createStereoPanner?.();
  air.connect(level);
  if (pan) level.connect(pan).connect(output);
  else level.connect(output);
  const sources = [];
  // 同款赛车并排时也有独立的点火相位，避免同相叠加。
  const seed = ((index + 1) * .618034) % 1;
  const tuning = .994 + .012 * seed;

  function layer(buffer, destination) {
    const source = buffer ? ctx.createBufferSource() : ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(gain).connect(destination);
    if (buffer) {
      source.buffer = buffer;
      source.loop = true;
      source.start(start, buffer.duration * seed);
    } else source.start(start);
    sources.push(source);
    const pitch = buffer ? source.playbackRate : source.frequency;
    return (t, hz, volume) => {
      // 先设定新声源的音高再淡入，换台不会从默认音高滑到当前转速。
      if (t === start) pitch.setValueAtTime(hz, t);
      else pitch.setTargetAtTime(hz, t, .015);
      gain.gain.setTargetAtTime(volume, t, .018);
    };
  }

  // 车外麦克风拾取尾管辐射、进气和轮胎掠过声，不播放座舱拨片、踏板或持续风噪。
  const wash = filter(ctx, "bandpass", 900, .8);
  wash.connect(air);
  const tires = layer(samples.noise, wash);
  let drive;
  if (body === FORMULA) {
    const pipe = filter(ctx, "lowpass", 3000, .8);
    pipe.connect(air);
    const exhaust = layer(samples.exhaust, pipe);
    let engine;
    drive = (t, s, pitch) => {
      if (!engine && samples.mechanical) engine = layer(samples.mechanical, air);
      const rate = pitch * s.rpm;
      const power = (.20 + .70 * s.load) * (.42 + .58 * s.rpm);
      // 迎面时进气更清晰，掠过后朝向麦克风的尾管更响、更明亮。
      pipe.frequency.setTargetAtTime(900 + s.rpm * (1250 + s.load * 2600 + s.tail * 1600), t, .022);
      exhaust(t, rate, power * (.60 + .63 * s.tail));
      engine?.(t, rate * 12500 / 8400, (.038 + .09 * power) * (.8 + .4 * s.tail));
    };
  } else if (body === TRUCK) {
    const fallback = !samples.truck && layer(samples.mechanical || samples.exhaust, air);
    let motor;
    drive = (t, s, pitch) => {
      if (!motor && samples.truck) motor = layer(samples.truck, air);
      const rate = pitch * (.69 + .68 * s.ratio);
      if (fallback) fallback(t, rate, motor ? 0 : .08 + .14 * s.load);
      motor?.(t, rate, .12 + .24 * s.load);
    };
  } else {
    const motor = layer(null, air);
    drive = (t, s, pitch) => motor(t, pitch * Math.max(90, 1320 * s.ratio),
      (.007 + .025 * s.load) * Math.min(1, s.speed / 8));
  }

  return {
    update(t, time) {
      const s = sample(car, time);
      const pitch = tuning * s.doppler;
      const v = clamp(s.speed / 95, 0, 1);
      const roll = s.grounded ? Math.min(1, s.speed / 18) : 0;
      const rush = v * v * (.38 + .22 * (1 - s.tail));
      const scrub = roll * (.052 + .39 * s.scrub + .23 * s.grass);
      wash.frequency.setTargetAtTime(pitch * (450 + v * 850 + s.scrub * 340 - s.grass * 230), t, .03);
      tires(t, pitch * (.64 + .65 * v), rush + scrub);
      drive(t, s, pitch);
      air.frequency.setTargetAtTime(s.cutoff, t, .03);
      pan?.pan.setTargetAtTime(s.pan, t, .015);
      // 电车的车外声以胎噪和电机为主，停稳后不会压低自己的引擎声。
      const electric = body !== FORMULA && body !== TRUCK;
      const volume = station.car && electric ? s.level * Math.min(1.7, s.speed / 6) : s.level;
      level.gain.setTargetAtTime(volume, t, .022);
      return volume * volume * (station.car && electric ? .32 : 1);
    },
    stop(t) {
      level.gain.setTargetAtTime(0, t, .012);
      for (const source of sources) source.stop(t + .07);
    },
  };
}

// 每个机位共用两条墙面反射路径。维修区反射更密，开阔路段只保留轻微的远处回声。
export function createTracksideMixer(ctx, master, samples, station) {
  const bus = ctx.createGain(), gate = ctx.createGain();
  bus.connect(gate).connect(master);
  const builtUp = station.nearPits || station.s === 0;
  function reflection(delay, side, gain) {
    const echo = ctx.createDelay(.25);
    echo.delayTime.value = delay;
    const tone = filter(ctx, "lowpass", 2100, .55);
    const level = ctx.createGain();
    level.gain.value = gain;
    const pan = ctx.createStereoPanner?.();
    bus.connect(echo).connect(tone).connect(level);
    if (pan) {
      pan.pan.value = side;
      level.connect(pan).connect(gate);
    } else level.connect(gate);
  }
  reflection(builtUp ? .049 : .087, -.62, builtUp ? .28 : .115);
  reflection(builtUp ? .113 : .174, .73, builtUp ? .18 : .07);

  const pool = createVoicePool(ctx, bus, samples, station, RANGE, MAX_VOICES);
  return {
    station,
    impacts: { output: bus, height: station.position.y, speedOfSound: SOUND_SPEED },
    get size() { return pool.size; },
    update(cars, dt, t = ctx.currentTime) {
      const power = pool.update(cars, dt, t);
      bus.gain.setTargetAtTime(1 / Math.sqrt(Math.max(1, power * .75)), t, .045);
    },
    stop(t = ctx.currentTime) {
      gate.gain.setTargetAtTime(0, t, .01);
      pool.stop(t);
    },
  };
}

export function createTrafficMixer(ctx, output, samples, car) {
  const bus = ctx.createGain();
  bus.connect(output);
  const mic = followMic(car);
  const pool = createVoicePool(ctx, bus, samples, mic, TRAFFIC_RANGE, MAX_RIVALS);
  return {
    listener: mic.listener,
    get size() { return pool.size; },
    update(cars, dt, view, t = ctx.currentTime) {
      followMic(car, view, mic);
      const power = pool.update(cars, dt, t);
      if (power) bus.gain.setTargetAtTime(1 / Math.sqrt(Math.max(1, power)), t, .035);
      return Math.min(1, power);
    },
    stop(t = ctx.currentTime) {
      bus.gain.setTargetAtTime(0, t, .012);
      pool.stop(t);
    },
  };
}

// 两种收音共用车型声源和有限的声道。复用候选槽，正常驾驶时不排序或改写赛车数组。
function createVoicePool(ctx, bus, samples, station, range, limit) {
  const voices = new Map();
  const nearby = Array.from({ length: limit }, () => ({}));
  let time = 0;
  return {
    get size() { return voices.size; },
    update(cars, dt, t) {
      time += dt;
      let count = 0;
      for (let i = 0; i < cars.length; i++) {
        const car = cars[i];
        if (car === station.car || car.ghostHidden || car.retired) continue;
        const d2 = (car.x - station.position.x) ** 2 + (car.y - station.position.z) ** 2;
        if (d2 >= range ** 2) continue;
        // 给已在播放的赛车留一点距离余量，避免并排车辆反复抢占最后一条声道。
        const score = d2 * (voices.has(car) ? .78 : 1);
        if (count === limit && score >= nearby[limit - 1].score) continue;
        let n = Math.min(count, limit - 1);
        const slot = nearby[n];
        while (n > 0 && nearby[n - 1].score > score) {
          nearby[n] = nearby[n - 1];
          n--;
        }
        nearby[n] = slot;
        slot.car = car;
        slot.index = i;
        slot.score = score;
        if (count < limit) count++;
      }
      for (const [car, voice] of voices) {
        let i = 0;
        while (i < count && nearby[i].car !== car) i++;
        if (i < count) continue;
        voice.stop(t);
        voices.delete(car);
      }
      let power = 0;
      for (let i = 0; i < count; i++) {
        const { car, index } = nearby[i];
        if (!voices.has(car)) voices.set(car, createVoice(ctx, bus, samples, station, car, index, t));
        power += voices.get(car).update(t, time);
      }
      return power;
    },
    stop(t) {
      for (const voice of voices.values()) voice.stop(t);
      voices.clear();
    },
  };
}
