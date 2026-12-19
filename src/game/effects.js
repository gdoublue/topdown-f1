import { clearImpacts, updateImpacts } from "./impacts.js";
export { addContact, impacts } from "./impacts.js";
export const skids = [];
// 草皮损毁单独保留到本局结束，密集刹车不会把泥沟挤掉。
export const ruts = [];
export const dust = [];
// 用寿命作时间单位，3D 顶点只写一次到期时间，暂停和倍速跟随同一时钟。
export let skidClock = 0;
export const SKID_DECAY = .008;
const KART_FLAME_LIFE = .18 * SKID_DECAY;

// 只访问新落下的胎印。火焰在 0.18 秒内收掉，橡胶印记仍按原寿命保留。
export function visitKartSkids(emit) {
  for (let i = skids.length - 1; i >= 0; i--) {
    const s = skids[i];
    const age = (1 - s.life) / KART_FLAME_LIFE;
    if (age >= 1) break;
    if (s.kartSide && s.alongB - s.alongA > .0001) emit(s, 1 - age * age);
  }
}

// 在线模式里远端车也会落印（netrace.emitRemoteSkid 本地推算，4 条/车），
// 8 车同场时峰值产出约是单人的 8 倍，池子上限从 5200 提到 9000：
// 再多就只剩"挤掉最老的印子"这一个后果（留存时间被压缩），而不是卡帧。
// 胎印留存时间拉长后同场累积量同步增加，上限再提到 14000。
const MAX_SKIDS = 14000;
const MAX_RUTS = 8000;
const MAX_DUST = 240;

// yA / yB 是两端轮心估算的地面高度，供 3D 投影区分立交上下层。
// 端点 b 保留法向、强度和里程，使相邻帧共享接缝顶点与胎纹。
export function addSkid(a, b, intensity = 0.5, width = 0.38, yA = 0, yB = yA, intensityA = null, meta = null) {
  const hw = Math.max(0.05, (width || 0.38) * 0.5) * 1.08;
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  let nxB, nyB;
  if (len > 1e-4) {
    nxB = (-dy / len) * hw;
    nyB = (dx / len) * hw;
  } else if (a && a._nx != null) {
    nxB = a._nx;
    nyB = a._ny;
  } else {
    nxB = hw;
    nyB = 0;
  }

  const style = meta && meta.style != null ? meta.style : 0;
  const chatter = meta && meta.chatter != null ? meta.chatter : 0.15;
  const heat = meta && meta.heat != null ? meta.heat : Math.min(1, intensity);

  // 同链续接要求：端点有法向、段长合理、且材质风格一致（沥青切草地自动断开新链，避免颜色跳变）
  const chained = !!(a && a._nx != null && len < 4.5 && (a._style == null || a._style === style));
  const nxA = chained ? a._nx : nxB;
  const nyA = chained ? a._ny : nyB;
  const iB = Math.max(0.0, Math.min(1.0, intensity));
  // 新起印首段从 0 平滑渐入（梭形起头），续接段严格承接上一帧末尾强度
  const iA = intensityA != null
    ? Math.max(0.0, Math.min(1.0, intensityA))
    : (chained ? a._i : 0.0);
  const alongA = chained ? (a._along || 0) : 0;
  const alongB = alongA + len;

  if (b && typeof b === "object") {
    b._nx = nxB;
    b._ny = nyB;
    b._i = iB;
    b._along = alongB;
    b._style = style;
  }

  const pool = style === 3 ? ruts : skids;
  pool.push({
    a: { x: a.x, y: a.y },
    b: { x: b.x, y: b.y },
    nxA, nyA,
    nxB, nyB,
    alongA,
    alongB,
    style,
    kartSide: meta?.kartSide || 0,
    chatter,
    heat,
    life: 1,
    intensityA: iA,
    intensity: iB,
    width: width || 0.38,
    ya: yA || 0,
    yb: yB || 0,
  });
  if (pool.length > (style === 3 ? MAX_RUTS : MAX_SKIDS)) pool.splice(0, 60);
}

export function addDust(x, y, vx, vy, z = 0, isSmoke = false) {
  if (dust.length >= MAX_DUST) return;
  const a = Math.random() * Math.PI * 2;
  dust.push({
    x: x + Math.cos(a) * 0.5,
    y: y + Math.sin(a) * 0.5,
    z: z || 0,
    isSmoke: !!isSmoke,
    vx, vy,
    r: isSmoke ? (0.32 + Math.random() * 0.45) : (0.4 + Math.random() * 0.7),
    life: isSmoke ? (0.35 + Math.random() * 0.30) : (0.5 + Math.random() * 0.45),
    max: isSmoke ? 0.65 : 0.95,
    col: isSmoke ? "215,220,228" : (Math.random() > 0.5 ? "160,170,110" : "120,140,90")
  });
}

export function updateEffects(dt) {
  updateImpacts(dt);
  // 所有胎印留存约 125 秒（1 / 0.008），按生成顺序从队首过期。
  const decay = dt * SKID_DECAY;
  skidClock += decay;
  let expired = 0;
  for (const s of skids) {
    s.life -= decay;
    if (s.life <= 0) expired++;
  }
  if (expired) skids.splice(0, expired);
  for (let i = dust.length - 1; i >= 0; i--) {
    const p = dust[i];
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= 1 - 1.6 * dt; p.vy *= 1 - 1.6 * dt;
    p.r += 2 * dt;
    p.life -= dt;
    if (p.life <= 0) dust.splice(i, 1);
  }
}

export function drawEffects(ctx, view) {
  // 视野剔除：刹车印会累积到数千段，但镜头一次只看得到几十米。
  // 原来每帧把全部段都拼进路径（即使远在赛道另一头），长局越跑越卡；
  // 这里先用 AABB 过滤，只有可见段才参与建路径，画面完全等价。
  const vx0 = view ? view.x - 2 : -Infinity;
  const vy0 = view ? view.y - 2 : -Infinity;
  const vx1 = view ? view.x + view.w + 2 : Infinity;
  const vy1 = view ? view.y + view.h + 2 : Infinity;

  // 高性能分桶批量绘制：将多达数千段前后轮刹车印按深浅聚合为 8 次批处理绘制，杜绝掉帧卡顿。
  // 每段用四边形填充而不是统一 lineWidth 描边 —— 这样前轮 0.34m / 后轮 0.44m 的真实胎宽才能体现，
  // 四条痕迹（左前/右前/左后/右后）宽度各不相同、互不粘连。
  if (skids.length || ruts.length) {
    const BUCKET_COUNT = 8;
    const rubberBuckets = Array.from({ length: BUCKET_COUNT }, () => []);
    const dirtBuckets = Array.from({ length: BUCKET_COUNT }, () => []);

    for (const pool of [skids, ruts]) for (const s of pool) {
      const hw = Math.max(0.05, (s.width || 0.38) * 0.5);
      if (vx0 !== -Infinity) {
        const minX = (s.a.x < s.b.x ? s.a.x : s.b.x) - hw;
        const maxX = (s.a.x > s.b.x ? s.a.x : s.b.x) + hw;
        const minY = (s.a.y < s.b.y ? s.a.y : s.b.y) - hw;
        const maxY = (s.a.y > s.b.y ? s.a.y : s.b.y) + hw;
        if (maxX < vx0 || minX > vx1 || maxY < vy0 || minY > vy1) continue;
      }
      const inten = ((s.intensityA ?? s.intensity ?? 0.5) + (s.intensity ?? 0.5)) * 0.5;
      const alpha = (0.12 + inten * 0.72) * s.life;
      const bIdx = Math.min(BUCKET_COUNT - 1, Math.max(0, Math.floor(alpha * BUCKET_COUNT)));
      if (s.style === 3) dirtBuckets[bIdx].push(s);
      else rubberBuckets[bIdx].push(s);
    }

    const drawBucketGroup = (buckets, rgb) => {
      for (let b = 0; b < BUCKET_COUNT; b++) {
        const list = buckets[b];
        if (list.length === 0) continue;
        const alpha = ((b + 0.6) / BUCKET_COUNT).toFixed(3);
        ctx.fillStyle = `rgba(${rgb},${alpha})`;
        ctx.beginPath();
        for (let j = 0; j < list.length; j++) {
          const s = list[j];
          const hw = Math.max(0.05, (s.width || 0.38) * 0.5);
          const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y;
          const len = Math.hypot(dx, dy);
          if (len < 1e-4) {
            ctx.moveTo(s.a.x + hw, s.a.y);
            ctx.arc(s.a.x, s.a.y, hw, 0, Math.PI * 2);
            continue;
          }
          const nxA = s.nxA != null ? s.nxA : (-dy / len) * hw;
          const nyA = s.nyA != null ? s.nyA : (dx / len) * hw;
          const nxB = s.nxB != null ? s.nxB : nxA;
          const nyB = s.nyB != null ? s.nyB : nyA;
          ctx.moveTo(s.a.x + nxA, s.a.y + nyA);
          ctx.lineTo(s.b.x + nxB, s.b.y + nyB);
          ctx.lineTo(s.b.x - nxB, s.b.y - nyB);
          ctx.lineTo(s.a.x - nxA, s.a.y - nyA);
          ctx.closePath();
        }
        ctx.fill();
      }
    };
    drawBucketGroup(dirtBuckets, "48,38,24");
    drawBucketGroup(rubberBuckets, "16,18,22");
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    visitKartSkids((s, fade) => {
      const side = s.kartSide * .84;
      ctx.globalAlpha = fade * Math.min(1, 2 * (s.intensityA + s.intensity));
      ctx.beginPath();
      ctx.moveTo(s.a.x + s.nxA * side, s.a.y + s.nyA * side);
      ctx.lineTo(s.b.x + s.nxB * side, s.b.y + s.nyB * side);
      ctx.strokeStyle = "#3533b9";
      ctx.lineWidth = .096;
      ctx.stroke();
      ctx.strokeStyle = "#c3dcff";
      ctx.lineWidth = .035;
      ctx.stroke();
    });
    ctx.restore();
  }

  for (let i = 0; i < dust.length; i++) {
    const p = dust[i];
    if (p.x < vx0 || p.x > vx1 || p.y < vy0 || p.y > vy1) continue;
    ctx.fillStyle = "rgba(" + p.col + "," + (0.5 * Math.max(0, p.life / p.max)) + ")";
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function clearEffects() {
  clearImpacts();
  skids.length = 0;
  ruts.length = 0;
  skidClock = 0;
  dust.length = 0;
}
