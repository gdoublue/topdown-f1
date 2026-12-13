// 只统计车辆数据载荷，不把聊天、握手、协议头算入。最近 5 秒快照序号估计下行缺失率。
export function createNetworkStats() {
  const received = new Set();
  const buckets = Array.from({ length: 6 }, () => ({ second: -1 }));
  let firstTick = -1, lastTick = -1, arrival = null, timestamp = 0, jitter = 0;
  let transport = null;

  function add(now, key, n) {
    const second = Math.floor(now / 1000);
    const b = buckets[second % buckets.length];
    if (b.second !== second) {
      b.second = second;
      b.up = b.down = b.frames = b.predicted = b.skipped = 0;
    }
    b[key] += n;
  }

  return {
    sent(now, bytes) {
      if (bytes) add(now, "up", bytes);
      else add(now, "skipped", 1);
    },
    frame(now, predicted) {
      add(now, "frames", 1);
      if (predicted) add(now, "predicted", 1);
    },
    receive(now, bytes, path, msg) {
      add(now, "down", bytes);
      transport = path;
      if (msg.t !== "snapshot" || !Number.isSafeInteger(msg.tick)) return;
      const tick = msg.tick;
      if (tick < lastTick - 150) return;
      received.add(tick);
      if (tick <= lastTick) return;
      if (arrival !== null) {
        const variation = Math.abs((now - arrival) - (msg.ts - timestamp));
        jitter += (variation - jitter) / 16;
      } else firstTick = tick;
      lastTick = tick;
      arrival = now;
      timestamp = msg.ts;
      for (const n of received) if (n < tick - 150) received.delete(n);
    },
    read(now) {
      // 给乱序包三个 tick 的补到窗口，避免把临时乱序全部算成丢包。
      const start = Math.max(firstTick, lastTick - 150);
      const expected = lastTick - 2 - start;
      let missed = 0;
      for (let n = start; n < lastTick - 2; n++) if (!received.has(n)) missed++;
      const loss = expected >= 15 ? Math.round(missed * 1000 / expected) / 10 : null;
      const second = Math.floor(now / 1000);
      let up = 0, down = 0, frames = 0, predicted = 0, skipped = 0, seconds = 0;
      for (const b of buckets) {
        if (b.second < 0 || b.second >= second || second - b.second > 5) continue;
        seconds = Math.max(seconds, second - b.second);
        up += b.up; down += b.down; frames += b.frames; predicted += b.predicted; skipped += b.skipped;
      }
      const rate = bytes => seconds ? Math.round(bytes * 10 / (1024 * seconds)) / 10 : null;
      return {
        transport, jitterMs: arrival === null ? null : Math.round(jitter),
        ageMs: arrival === null ? null : Math.round(now - arrival),
        lossPct: loss, extrapPct: frames ? Math.round(predicted * 1000 / frames) / 10 : null,
        upKiB: rate(up), downKiB: rate(down), skipped,
      };
    },
  };
}
