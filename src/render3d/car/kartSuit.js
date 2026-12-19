// 服装与身体共用一条轮廓，单位为米。t 从髋关节 (0) 沿坐姿上升到肩线 (1)。
import * as THREE from "three";
import { Parts, sides, gold, ivory, ink, silver, surface } from "./kartParts.js";
import { KART_POSE as pose } from "../../car/kartPose.js";

const skin = 0xffdac2, charcoal = 0x302c39, lemon = 0xffbf07;
const { hip, shoulder, head } = pose;
const rise = shoulder[1] - hip[1];
const tau = 2 * Math.PI;

function profile(rows) {
  const curve = new THREE.CubicInterpolant(rows.map(r => r[0]), rows.flatMap(r => r.slice(1)), rows[0].length - 1);
  return t => curve.evaluate(t);
}

// 中心线随腰椎、胸椎、颈椎分段弯曲。分别给出相对座椅的前后偏移、前深、背深和半宽。
const contour = profile([
  [.08, -.005, .131, .128, .17],
  [.17, -.002, .121, .124, .154],
  [.26,  .002, .108, .117, .134],
  [.37,  .007, .094, .111, .116],
  [.46,  .006, .095, .115, .118],
  [.55,  .001, .109, .118, .131],
  [.63, -.004, .123, .12,  .14],
  [.72, -.007, .151, .119, .156],
  [.78, -.008, .154, .116, .161],
  [.86, -.006, .134, .108, .156],
  [.92,  .001, .113, .104, .158],
  [.98,  .009, .093, .099, .156],
  [1.01, .012, .084, .09,  .142],
  [1.04, .014, .073, .078, .118],
  [1.07, .016, .058, .063, .081],
  [1.11, .019, .041, .047, .049],
  [1.17, .024, .036, .042, .04],
  [1.24, .032, .039, .044, .043],
  [1.32, head[0]-shoulder[0], .045, .049, .049],
]);

function point(t, a, lift = 0) {
  const [offset, front, back, width] = contour(t);
  const x = hip[0] + (shoulder[0] - hip[0]) * Math.min(t, 1) + offset;
  const c = Math.cos(a), s = Math.sin(a);
  return [x + c * ((c > 0 ? front : back) + lift), hip[1] + t * rise, (width + lift) * s];
}

// 沿身体表面铺设衣料。圆周接缝留在背后。
function band(p, color, low, high, lift, rows = 2) {
  const geo = surface(48, rows, (u,v) => {
    const a = (u - .5) * tau;
    const lo = typeof low === "function" ? low(a) : low;
    const hi = typeof high === "function" ? high(a) : high;
    return point(lo + (hi-lo)*v, a, typeof lift === "function" ? lift(v) : lift);
  }, true);
  p.add(color, geo);
  if (color !== skin) return;
  // 领口、下巴和夹克下摆的接触阴影，随柔和曲面渐隐。
  const { position, color: rgb } = geo.attributes;
  const warm = new THREE.Color(0xe3997e);
  const tint = new THREE.Color();
  for (let i=0; i<position.count; i++) {
    const t = (position.getY(i)-hip[1])/rise;
    const shade = t < .55 ? .46*Math.exp(-(((t-.466)/.041)**2))
      : .54*THREE.MathUtils.smoothstep(t,1.085,1.245);
    tint.set(skin).lerp(warm, shade);
    rgb.setXYZ(i,tint.r,tint.g,tint.b);
  }
}

// 腰带和裤腰留在座位上。腰带上缘遮住上身随转向运动的接缝。
export function waistband(p) {
  band(p, charcoal, .04, .236, .008, 10);
  band(p, gold, .106, .163, .012, 3);
  for (let i=0; i<44; i++) for (let j=0; j<2; j++) {
    p.add((i+j)%2 ? ink : ivory, surface(2,1,(u,v) =>
      point(.163 + (j+v)*.03, (i+u)*tau/44, .011), true));
  }
  band(p, ink, .222, .24, .011);
  band(p, ink, .24, .236, v => .011-.022*v);
  const [x,y] = point(.156,0,.012);
  p.box(ink, [.017,.047,.104], [x,y,0], .007, [0,0,.26]);
  p.box(silver, [.012,.029,.077], [x+.007,y+.002,0], .004, [0,0,.26]);
  p.box(lemon, [.008,.017,.052], [x+.012,y+.003,0], .003, [0,0,.26]);
}

// 弧形门襟包覆在深色内搭外面。白色拼片、滚边和黄色侧片的边界随胸廓收放。
const seam = profile([
  [.51,.032,.35], [.56,.17,.54], [.63,.46,.85], [.72,.69,1.09],
  [.79,.72,1.16], [.86,.637,1.07], [.94,.51,.87], [1.02,.55,.78], [1.068,.64,.82],
]);

export function jacketGeometry() {
  const p = new Parts();
  const neckline = a => 1.061 - .172*Math.max(0, Math.cos(a))**6;
  band(p, skin, .157, .50, 0, 14);
  band(p, charcoal, .487, neckline, .003, 25);
  band(p, skin, a => neckline(a)-.014, 1.32, 0, 23);
  band(p, ink, a => neckline(a)-.018, neckline, .005);
  band(p, ink, neckline, neckline, v => .005-.007*v);
  band(p, ink, .458, .526, .012, 4);
  band(p, ink, .458, .458, v => -.002+.014*v);
  band(p, ink, .526, .526, v => .012-.013*v);
  band(p, 0x585263, .47, .48, .013);
  for (const side of sides) {
    const panel = (color, cols, outerPanel) => {
      p.add(color, surface(cols, 24, (u,v) => {
        const t = .51 + .558*v;
        const [inner, outer] = seam(t);
        const a = outerPanel ? outer + (Math.PI-outer)*u : inner + (outer-inner)*u;
        return point(t, side*a, .008);
      }, side > 0));
    };
    panel(gold, 19, true);
    panel(ivory, 6, false);
    const edge = (i,lift) => Array.from({length:16},(_,k) => {
      const t = .51 + .558*k/15;
      return point(t,side*seam(t)[i],lift);
    });
    p.tube(silver, edge(0,.009), .003);
    p.tube(lemon, edge(1,.008), .002);
    // 立领的前端压低，向后逐渐升高，留出下颌和转头空间。
    p.add(charcoal, surface(24,6,(u,v) => {
      const a = .62 + (Math.PI-.62)*u;
      return point(1.061 + v*(.031+.065*Math.sin(a/2)), side*a, .009+.022*v);
    },side > 0));
    p.oval(silver,[.004,.004,.004],point(1.099,side*.88,.025));
  }
  const [x,y] = point(.518,0,.013);
  p.box(silver,[.011,.035,.019],[x,y,0],.003);
  p.box(ink,[.005,.014,.009],[x+.005,y-.004,0],.002);
  // 腰带下方完全固定，腰腹到肋骨逐渐跟随上身。大幅侧倾时不拉开裤腰接缝。
  const torso = p.finish();
  const pos = torso.attributes.position;
  const bones = new Uint16Array(pos.count * 4), weights = new Float32Array(pos.count * 4);
  for (let i=0; i<pos.count; i++) {
    const w = THREE.MathUtils.smoothstep((pos.getY(i)-hip[1])/rise, .24, .62);
    bones[4*i+1] = 1;
    weights[4*i] = 1-w;
    weights[4*i+1] = w;
  }
  torso.setAttribute("skinIndex", new THREE.BufferAttribute(bones,4));
  torso.setAttribute("skinWeight", new THREE.BufferAttribute(weights,4));
  return torso;
}

// 轴向长度由肩肘腕三点决定。袖山、肱部、前臂和收口共用渐变的圆截面。
export function sleeveGeometry(upper) {
  const p = new Parts();
  const radius = profile(upper ? [
    [-.185,.003],[-.17,.024],[-.122,.043],[-.045,.054],[.052,.057],[.20,.055],
    [.37,.051],[.54,.048],[.72,.043],[.91,.041],[1,.04],
  ] : [
    [0,.04],[.12,.043],[.25,.045],[.39,.044],[.59,.038],[.77,.032],[1,.029],
  ]);
  function sleevePoint(t,a,lift) {
    const r = radius(t)[0] + lift;
    return [r*Math.sin(a),t,r*Math.cos(a)];
  }
  function wrap(color,lo,hi,lift,rows=1) {
    p.add(color,surface(20,rows,(u,v) => sleevePoint(lo+(hi-lo)*v,u*tau,lift)));
  }
  wrap(gold,upper ? -.185 : 0,1,0,upper ? 22 : 15);
  const start=upper ? .03 : 0, end=upper ? 1 : .78;
  const count=upper ? 14 : 9;
  for(let i=0;i<count;i++) for(let j=0;j<2;j++) {
    p.add((i+j)%2 ? ink : ivory,surface(3,2,(u,v)=>{
      const t = start + (end-start)*(i+v)/count;
      const a = -.42 + (u+j-1)*.017/radius(t)[0];
      return sleevePoint(t,a,.0014);
    }));
  }
  if (upper) {
    wrap(ink,.41,.476,.002,2);
    wrap(lemon,.428,.439,.0025);
  } else {
    p.bar(charcoal,[0,.77,0],[0,1,0],.039,.033);
    p.bar(ink,[0,.78,0],[0,.83,0],.041,.04);
    p.bar(silver,[0,.836,0],[0,.848,0],.039);
  }
  return p.finish();
}
