// 距离沿起终点直道量取，正向 u 顺行，v 始终从赛道指向车库。
// 不同直道两端留给分流、汇流的距离不同，避免把接驳道铺进发卡弯。
const layouts = {
  shanghai:    { center: 28, entry: 82, exit: 124, count: 40 },
  monza:       { center: 35, entry: 108, exit: 120 },
  silverstone: { center: 5828, entry: 102, exit: 68 },
  spa:         { center: 55, entry: 74, exit: 114, side: -1 },
  redbullring: { center: 66, entry: 66, exit: 94 },
  stadiumring: { center: 165, entry: 84, exit: 100 },
  dragstrip:   { center: 185, entry: 88, exit: 110 },
};

export const PIT_KMH = 60;
export const APRON_KMH = 15;
const mix = (a, b, f) => a + (b - a) * f;
function smooth(t) {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
}

export function pitWorld(pit, u, v) {
  return {
    x: pit.x + pit.tx * u - pit.ty * pit.side * v,
    y: pit.y + pit.ty * u + pit.tx * pit.side * v,
  };
}

export function pitLocal(pit, x, y) {
  const dx = x - pit.x, dy = y - pit.y;
  return { u: dx * pit.tx + dy * pit.ty, v: (dy * pit.tx - dx * pit.ty) * pit.side };
}

export function pitDistance(pit, s) {
  const d = s - pit.center;
  return pit.linear ? d : d - Math.round(d / pit.lap) * pit.lap;
}

export function pitOpening(pit, s) {
  const u = pitDistance(pit, s);
  return u >= pit.start - 2 && u <= pit.end + 2;
}

// 在赛道上下文首次激活时生成。共享的车库地坪是一个斜平面，两端按实际路缘顶点接回主路。
export function createPitLane(ctx, roadAt) {
  const spec = layouts[ctx.id];
  if (!spec) return null;
  const { center, entry, exit, count = 16, side = 1 } = spec;
  const { pts, N, tan, nor, hw, h, bank } = ctx;
  const { i, f, y } = roadAt(center);
  const a = pts[i], b = pts[(i+1)%N];
  const shanghai = ctx.id === "shanghai";
  const width = 8, length = count * width, half = length / 2;
  const front = shanghai ? 29 : hw[i] + 18.2;
  const lane = shanghai ? 19.7 : 14;
  const y0 = roadAt(center-half).y, y1 = roadAt(center+half).y;
  const slope = (y1-y0) / length;
  const pit = {
    center, count, side, width, length, half, front, lane, shanghai,
    wall: front-lane, divider: half+5, deck: half+3,
    start: -half-entry, end: half+exit, linear: ctx.isLinear, lap: ctx.LAP_LENGTH,
    x: mix(a.x,b.x,f), y: mix(a.y,b.y,f), tx: tan[i].x, ty: tan[i].y,
    base: (y0 + 2*y + y1) / 4, slope, rows: [], bays: [],
  };
  for (let j=0; j<count; j++) {
    const x = (j + 0.5 - count/2) * width;
    const closed = j%7 === 4 || (shanghai && Math.abs(x-23) < width);
    pit.bays.push({ x, u: side*x, number: count-j, closed });
  }

  // 用实际边线在维修区坐标系下的折线插值，不能假定横坡为零或直接以弧长代替 u。
  const edge = k => {
    const d = hw[k] * side;
    const { u,v } = pitLocal(pit, pts[k].x + nor[k].x*d, pts[k].y + nor[k].y*d);
    return { u, v, height: h[k]+bank[k]*d };
  };
  let k = roadAt(center+pit.start-6).i;
  let prev = edge(k), next = edge((k+1)%N);
  for (let u=pit.start; u<=pit.end; u++) {
    while (next.u < u && next.u > prev.u) {
      k = (k+1)%N;
      prev = next;
      next = edge((k+1)%N);
    }
    const alpha = (u-prev.u) / (next.u-prev.u);
    const inner = mix(prev.v,next.v,alpha);
    const edgeY = mix(prev.height,next.height,alpha);
    const dist = Math.abs(u) - pit.deck;
    const t = 1 - Math.max(0,dist) / ((u<0 ? -pit.start : pit.end) - pit.deck);
    const flare = smooth(1 - dist/16);
    const bend = smooth(t * 1.18);
    const path = mix(inner-1.3, pit.wall+5.05, bend);
    const outer = mix(inner, pit.wall+8.45, smooth(t*1.44)) + (lane-8.45)*flare;
    const height = mix(edgeY, pit.base+slope*u, smooth(t));
    pit.rows.push({ u, inner, edgeY, height, outer, path });
  }
  return pit;
}

export function pitSection(pit, u) {
  const x = Math.max(0, Math.min(pit.rows.length-1, u-pit.start));
  const i = Math.floor(x);
  const a = pit.rows[i], b = pit.rows[i+1], f = x-i;
  if (!f) return a;
  return { u, inner: mix(a.inner,b.inner,f), outer: mix(a.outer,b.outer,f),
    edgeY: mix(a.edgeY,b.edgeY,f), height: mix(a.height,b.height,f), path: mix(a.path,b.path,f) };
}

export function pitHeight(pit, row, v) {
  // 在分隔墙下消化高差，快车道及车库前场保持平顺。
  const d = Math.max(1, pit.wall - row.inner) + 4.5 * smooth((Math.abs(row.u) - pit.deck) / 20);
  return mix(row.edgeY, row.height, smooth((v - row.inner) / d));
}

export function bayAt(pit, u) {
  return pit.bays[Math.floor(pit.side * u / pit.width + pit.count/2)];
}

// 主赛道不进入本分支。只有驶出道路边线并进入实际铺装范围才启用进站辅助。
export function pitAt(pit, x, y) {
  if (!pit) return null;
  const { u,v } = pitLocal(pit,x,y);
  if (u < pit.start || u > pit.end || v < 4 || v > pit.front+7.3) return null;
  const along = Math.abs(u) <= pit.divider;
  if (along && v < pit.wall) return null;
  const row = pitSection(pit,u);
  if (v < row.inner - 0.02) return null;
  const bay = bayAt(pit,u);
  if (v > row.outer && (!bay || bay.closed || Math.abs(u-bay.u)>3.5)) return null;
  const apron = along && v >= pit.wall + 7.8;
  const garage = apron && v > pit.front-2.8 && bay && !bay.closed ? bay.number : 0;
  const zone = garage ? "garage" : apron ? "apron" : along ? "lane" : u<0 ? "entry" : "exit";
  const limit = garage ? 8 : apron ? APRON_KMH : (along || u<0) ? PIT_KMH : 0;
  return { u, v, zone, garage, limit, height: pitHeight(pit,row,v) };
}
