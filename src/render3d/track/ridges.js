import * as T from "three";
import { randomStream } from "./vegetation.js";

// 环绕山脊的噪声按角度周期采样，背面接缝与正面使用相同的高度和颜色。
export function buildRidges(ctx, alpine) {
  const center = ctx.ground.children[0].position;
  const rand = randomStream(alpine ? 218 : 853);
  const values = Array.from({ length:2048 }, rand);
  function noise(u, n, offset) {
    const j = Math.floor(u*n), t = u*n-j;
    return T.MathUtils.lerp(values[offset+j%n], values[offset+(j+1)%n], t*t*(3-2*t));
  }
  const fog = new T.Color(ctx.opts.weather.horizon);
  const positions = [], colors = [], faces = [];
  const segments = 960;
  for (let level = 0; level < 3; level++) {
    const radius = (alpine ? 1160 : 1560) + level * 605;
    const height = (alpine ? [151,315,525] : [133,205,267])[level];
    const base = positions.length/3;
    for (let i = 0; i <= segments; i++) {
      const u = i/segments, a = u*Math.PI*2;
      for (let j = 0; j <= 16; j++) {
        const t = j/16, v = (u + 0.034*(1-t) + 0.17*level) % 1;
        const broad = noise(v,13,23) * 0.43 + noise(v,33,76) * 0.27;
        const fine = noise(v,93,168)*0.17 + noise(v,213,321)*0.084 + noise(v,546,680)*0.046;
        const ridge = 0.30 + broad + fine*1.27;
        const r = radius + 330*t + 108*noise(v,38,124) + 65*fine;
        const y = height * (t*ridge - 0.18*(1-t)) - 85*(1-t);
        positions.push(center.x + Math.cos(a)*r, y, center.z + Math.sin(a)*r);
        const cliff = new T.Color(0x676f77);
        const shade = new T.Color(0x254c42);
        const snow = level === 2
          ? T.MathUtils.smoothstep(y/height + fine*1.5 + rand()*0.13, 1.17, 1.27) : 0;
        if (alpine && level>0) shade.lerp(cliff, t).lerp(new T.Color(0xe0e6ee), snow);
        shade.multiplyScalar(0.28 + fine*4 + rand()*0.42);
        shade.lerp(fog, (alpine ? 0.12 : 0.58) + level*0.062 + (1-t)*0.30);
        colors.push(shade.r,shade.g,shade.b);
        if (i && j) {
          const k = base + i*17+j;
          faces.push(k-18,k-17,k, k-18,k,k-1);
        }
      }
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position",new T.Float32BufferAttribute(positions,3));
  geo.setAttribute("color",new T.Float32BufferAttribute(colors,3));
  geo.setIndex(faces);
  // 烘焙向阳和背光山坡的明暗，雪线保留沟壑。
  if (alpine) {
    geo.computeVertexNormals();
    const n = geo.attributes.normal, c = geo.attributes.color;
    const az = T.MathUtils.degToRad(ctx.opts.sunAzimuth);
    for (let i = 0; i < n.count; i++) {
      const light = n.getX(i)*Math.sin(az) + n.getZ(i)*Math.cos(az);
      const exposure = 0.84 + 0.33*light*Math.sign(n.getY(i));
      c.setXYZ(i,c.getX(i)*exposure,c.getY(i)*exposure,c.getZ(i)*(0.18+0.82*exposure));
    }
  }
  ctx.group.add(new T.Mesh(geo,new T.MeshBasicMaterial({
    vertexColors:true, side:T.DoubleSide, fog:false, toneMapped:false,
  })));
}
