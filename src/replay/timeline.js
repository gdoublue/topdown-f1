// GPR2 以固定帧寻址。一个块只含 5 秒，本场直接复用这些内存块，导出时才编码。
export const HZ = 60;
export const CHUNK = 5 * HZ;
export const STRIDE = 26;
export const MAX_BYTES = 96 * 1024 * 1024;
export const MAX_EVENTS = 4096;
export const PRESENT = 1, CRASH = 2, FINISHED = 4, GHOST = 8;

const tau = 2 * Math.PI;
export function wrap(a) {
  return a >= -Math.PI && a <= Math.PI ? a : a - tau * Math.round(a / tau);
}

export function clock(seconds) {
  const pad = n => String(Math.floor(n)).padStart(2, "0");
  return pad(seconds / 60) + ":" + pad(seconds % 60);
}

// 剪掉的区间内也可能刷新最快圈，带入下一段首帧，不能把未来的成绩提前显示。
function clipBests(bests, ranges) {
  const out = [];
  let offset = 0, next = 0;
  for (const { start, end } of ranges) {
    while (next < bests.length && bests[next][0] < end) {
      const [frame, time] = bests[next++];
      const f = offset + Math.max(0, frame - start);
      if (out.at(-1)?.[0] === f) out.pop();
      out.push([f, time]);
    }
    offset += end - start;
  }
  return out;
}

// 两次超车相隔不到 20 秒时合并重叠部分。保留同场车辆，切点两侧禁止插值。
export function selectReplay(data, choice) {
  if (choice === "full") return data;
  const { meta, blocks } = data;
  const events = choice === "passes" ? meta.events : [meta.events[Number(choice)]];
  if (!events.length || !events[0]) throw new Error("没有对应的超车时刻");
  const ranges = [];
  for (const { frame } of events) {
    const start = Math.max(0, frame - 10 * HZ);
    const end = Math.min(meta.frames, frame + 10 * HZ + 1);
    const last = ranges.at(-1);
    if (last && start <= last.end) last.end = end;
    else ranges.push({ start, end });
  }
  const width = meta.cars.length * STRIDE;
  const out = [], cuts = [], markers = [];
  let frames = 0, next = 0;
  for (const { start, end } of ranges) {
    if (frames) cuts.push(frames);
    while (next < events.length && events[next].frame < end) {
      const e = events[next++];
      markers.push({ frame: frames + e.frame - start, original: e.frame, other: e.other });
    }
    for (let f = start; f < end;) {
      const src = f % CHUNK, dst = frames % CHUNK;
      const n = Math.min(end - f, CHUNK - src, CHUNK - dst);
      if (!dst) out.push(new Uint8Array(width * CHUNK));
      out.at(-1).set(blocks[Math.floor(f / CHUNK)].subarray(src * width, (src + n) * width), dst * width);
      frames += n;
      f += n;
    }
  }
  const cars = meta.cars.map(c => c.bests ? { ...c, bests: clipBests(c.bests, ranges) } : c);
  return { meta: { ...meta, cars, frames, cuts, events: markers, highlights: true }, blocks: out };
}
