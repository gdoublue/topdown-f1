import { GRID_CAPACITY } from "../config.js";
import { HZ, CHUNK, STRIDE, MAX_BYTES, MAX_EVENTS } from "./timeline.js";

// 文件头 = GPR2、元数据字节数、FNV-1a 校验（覆盖元数据和所有块）。
// 每块有一个 uint32 字节数，帧按车位排列。分块限长解压，不信任文件内的大小。
const MAGIC = 0x32525047, HEADER = 12, MAX_HEADER = 256 * 1024;
export const MAX_FILE = MAX_BYTES + 1024 * 1024;
const valid = ok => { if (!ok) throw new Error("回放文件损坏或版本不支持，请选择本游戏导出的 .gpr 文件"); };
const integer = (n, low, high) => Number.isInteger(n) && n >= low && n <= high;

function checkMeta(m) {
  valid(m?.hz === HZ && ["raw", "delta-gzip"].includes(m.codec) && typeof m.trackId === "string");
  valid(Array.isArray(m.cars) && integer(m.cars.length, 1, GRID_CAPACITY));
  const count = m.cars.length;
  valid(integer(m.frames, 2, HZ * 60 * 60 * 4) && m.frames * count * STRIDE <= MAX_BYTES);
  valid(integer(m.laps, 1, 50) && integer(m.player, -1, count - 1));
  valid(typeof m.highlights === "boolean" && typeof m.truncated === "boolean");
  for (const c of m.cars) {
    valid(typeof c?.id === "string" && typeof c.name === "string" && c.name.length <= 48 &&
      typeof c.number === "string" && /^\d{1,3}$/.test(c.number) && typeof c.code === "string" &&
      c.code.length <= 12 && integer(c.seat, 0, 2));
    if (c.total !== undefined) valid(Number.isFinite(c.total) && c.total > 0 && c.total <= 86400000);
    if (c.bests !== undefined) {
      valid(Array.isArray(c.bests) && c.bests.length <= 51);
      let frame = -1, time = 86400000;
      for (const entry of c.bests) {
        valid(Array.isArray(entry) && entry.length === 2 && integer(entry[0], frame + 1, m.frames - 1)
          && Number.isFinite(entry[1]) && entry[1] > 0 && entry[1] < time);
        [frame, time] = entry;
      }
    }
  }
  valid(Array.isArray(m.events) && m.events.length <= MAX_EVENTS && Array.isArray(m.cuts) && m.cuts.length <= MAX_EVENTS);
  let last = 0;
  for (const e of m.events) {
    valid(m.player >= 0 && integer(e?.frame, last, m.frames - 1) && integer(e.other, 0, count - 1) && e.other !== m.player);
    if (e.original !== undefined) valid(integer(e.original, e.frame, HZ * 60 * 60 * 4));
    last = e.frame;
  }
  last = 0;
  for (const cut of m.cuts) {
    valid(integer(cut, last + 1, m.frames - 1));
    last = cut;
  }
}

function checksum(bytes) {
  let hash = 2166136261;
  for (let i = HEADER; i < bytes.length; i++) hash = Math.imul(hash ^ bytes[i], 16777619);
  return hash >>> 0;
}

// 在 Worker 内检查不可信文件，超出游戏范围的数值不能进入相机、地形采样和音频。
function checkPoses(block) {
  const d = new DataView(block.buffer, block.byteOffset, block.byteLength);
  for (let p = 0; p < block.length; p += STRIDE) {
    valid(Math.abs(d.getInt32(p, true)) <= 10000000 && Math.abs(d.getInt32(p + 4, true)) <= 10000000 &&
      Math.abs(d.getInt16(p + 12, true)) <= 31416 && Math.abs(d.getInt16(p + 14, true)) <= 5000 &&
      integer(d.getUint8(p + 18), 1, 51) && d.getUint8(p + 19) < 16 && d.getUint16(p + 24, true) <= 6000);
  }
}

// 以同一辆车的同一字节为一列，存相邻帧差值，连续直道和未启用的碰撞字段尤其易压缩。
function delta(bytes, width, decode) {
  const out = new Uint8Array(bytes.length);
  let at = 0;
  for (let j = 0; j < width; j++) {
    let prev = 0;
    for (let i = j; i < bytes.length; i += width) {
      if (decode) prev = out[i] = (prev + bytes[at++]) & 255;
      else {
        out[at++] = bytes[i] - prev;
        prev = bytes[i];
      }
    }
  }
  return out;
}

async function inflate(bytes, size) {
  if (typeof DecompressionStream === "undefined") throw new Error("请升级浏览器后再打开压缩回放");
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  const out = new Uint8Array(size);
  let pos = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      valid(pos + value.length <= size);
      out.set(value, pos);
      pos += value.length;
    }
    valid(pos === size);
    return out;
  } finally {
    reader.cancel().catch(() => {});
  }
}

export async function encodeReplay({ meta, blocks }, compress = typeof CompressionStream !== "undefined") {
  const m = { ...meta, codec: compress ? "delta-gzip" : "raw" };
  checkMeta(m);
  const json = new TextEncoder().encode(JSON.stringify(m));
  valid(json.length <= MAX_HEADER && blocks.length === Math.ceil(m.frames / CHUNK));
  const width = m.cars.length * STRIDE, parts = [];
  let size = HEADER + json.length;
  for (let i = 0; i < blocks.length; i++) {
    const len = width * Math.min(CHUNK, m.frames - i * CHUNK);
    let part = blocks[i].subarray(0, len);
    valid(part.length === len);
    if (compress) {
      const stream = new Blob([delta(part, width, false)]).stream().pipeThrough(new CompressionStream("gzip"));
      part = new Uint8Array(await new Response(stream).arrayBuffer());
    }
    size += 4 + part.length;
    parts.push(part);
  }
  valid(size <= MAX_FILE);
  const bytes = new Uint8Array(size), d = new DataView(bytes.buffer);
  d.setUint32(0, MAGIC, true);
  d.setUint32(4, json.length, true);
  bytes.set(json, HEADER);
  let p = HEADER + json.length;
  for (const part of parts) {
    d.setUint32(p, part.length, true);
    bytes.set(part, p + 4);
    p += 4 + part.length;
  }
  d.setUint32(8, checksum(bytes), true);
  return bytes;
}

export async function decodeReplay(buffer) {
  const bytes = new Uint8Array(buffer), d = new DataView(buffer);
  valid(bytes.length >= HEADER && bytes.length <= MAX_FILE && d.getUint32(0, true) === MAGIC);
  const len = d.getUint32(4, true);
  valid(len <= MAX_HEADER && HEADER + len < bytes.length && d.getUint32(8, true) === checksum(bytes));
  let pos = HEADER + len;
  const meta = JSON.parse(new TextDecoder().decode(bytes.subarray(HEADER, pos)));
  checkMeta(meta);
  const blocks = [], width = meta.cars.length * STRIDE;
  for (let f = 0; f < meta.frames; f += CHUNK) {
    const expected = width * Math.min(CHUNK, meta.frames - f);
    valid(pos + 4 <= bytes.length);
    const size = d.getUint32(pos, true);
    pos += 4;
    valid(size > 0 && size <= expected + 1024 && pos + size <= bytes.length);
    const part = bytes.subarray(pos, pos + size);
    const block = meta.codec === "raw" ? part.slice() : delta(await inflate(part, expected), width, true);
    valid(block.length === expected);
    checkPoses(block);
    blocks.push(block);
    pos += size;
  }
  valid(pos === bytes.length);
  return { meta, blocks };
}
