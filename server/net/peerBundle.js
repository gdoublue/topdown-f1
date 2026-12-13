// 每次合包只更新一次各发送者的远距节拍。低帧率车手即使刚好总在隔帧发送也不会漏掉。
const FAR_INTERVAL_MS = 29;
const NEAR_METERS = 160;

export function createBundleEncoder(sim, msg, now) {
  const rows = msg.c;
  // 目前最多 8 名车手。按可见行位图共享编码，相同车群不重复序列化。
  let nearOnly = 0;
  if (sim.ghosts.size >= 4) {
    for (let i = 0; i < rows.length; i++) {
      const g = sim.ghosts.get(rows[i][0]);
      if (now < g.nextFarAt) nearOnly |= 1 << i;
      else g.nextFarAt = now + FAR_INTERVAL_MS;
    }
  }
  const cache = new Map();
  return sid => {
    const viewer = sim.ghosts.get(sid);
    let omit = 0;
    // 观众和已完赛车手可能切换到任意视角，保留完整更新。
    if (nearOnly && viewer && !viewer.gone && !viewer.car.finished) {
      for (let i = 0; i < rows.length; i++) {
        if (!(nearOnly & (1 << i))) continue;
        const dx = viewer.car.x - rows[i][2], dy = viewer.car.y - rows[i][3];
        if (dx * dx + dy * dy > NEAR_METERS ** 2) omit |= 1 << i;
      }
    }
    if (!cache.has(omit)) {
      const c = omit ? rows.filter((_, i) => !(omit & (1 << i))) : rows;
      cache.set(omit, { c, data: null });
    }
    const group = cache.get(omit);
    if (!group.c.length || (group.c.length === 1 && group.c[0][0] === sid)) return null;
    return group.data ??= Buffer.from(sim.codec.encode({ ...msg, c: group.c }));
  };
}
