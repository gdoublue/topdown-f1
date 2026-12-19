import * as THREE from "three";
import { visitKartSkids, skidClock, SKID_DECAY } from "../game/effects.js";
import { wheelSurface } from "./track/props.js";

// 仅绘制新胎印外沿。各段在世界坐标中固定，转弯时前一段不会跟着车尾摆动。
const MAX_MARKS = 512;
const STRIDE = 6;
export function createKartSkidFlames() {
  const data = new THREE.InterleavedBuffer(new Float32Array(MAX_MARKS * 6 * STRIDE), STRIDE);
  data.setUsage(THREE.DynamicDrawUsage);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.InterleavedBufferAttribute(data, 3, 0));
  geo.setAttribute("uv", new THREE.InterleavedBufferAttribute(data, 2, 3));
  geo.setAttribute("aStrength", new THREE.InterleavedBufferAttribute(data, 1, 5));
  const indices = [];
  for (let n=0; n<MAX_MARKS*6; n+=6) {
    for (const i of [n,n+1]) indices.push(i,i+3,i+1, i+1,i+3,i+4);
  }
  geo.setIndex(indices);
  geo.setDrawRange(0,0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    premultipliedAlpha: true, side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false,
    vertexShader: `
      attribute float aStrength;
      varying float vStrength;
      varying vec2 vUv;
      void main() {
        vStrength = aStrength;
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      uniform float uTime;
      varying float vStrength;
      varying vec2 vUv;
      void main() {
        float h = vUv.x;
        float flow = vUv.y*38. + uTime*14.;
        float curl = flow + 3.*h + .7*sin(2.7*flow + h*8. + uTime);
        float wave = .48 + .24*sin(curl) + .16*sin(1.51*curl + h*6. + uTime) + .12*sin(3.7*flow - 8.*h);
        float height = .14 + .83*wave*wave;
        float line = 1.-smoothstep(.018,.15,abs(h));
        float fire = smoothstep(-.24,.045,h) * (1.-smoothstep(height*.22,height+.08,h));
        vec3 color = vec3(.94,.99,1.)*line + vec3(.44,.41,1.)*fire;
        gl_FragColor = vec4(min(color,vec3(1.)),min(1.,color.b))*vStrength;
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "kart-skid-flames";
  mesh.visible = mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  let offset = 0;

  // 每个截面从胎肩内侧、白亮边缘延伸到上方。轮印法向和沿程距离直接复用落印数据。
  function section(p, nx, nz, profile, along, side, strength) {
    const x = p.x + nx * side * .84, z = p.y + nz * side * .84;
    const y = wheelSurface(x, z, profile).y + .059;
    for (let i=0; i<3; i++) {
      const h = i === 0 ? -.25 : i === 1 ? 0 : 1;
      data.array[offset++] = x + nx * side * h;
      data.array[offset++] = y + (i === 2 ? .155 : 0);
      data.array[offset++] = z + nz * side * h;
      data.array[offset++] = h;
      data.array[offset++] = along + side * 11;
      data.array[offset++] = strength;
    }
  }
  function emit(s, fade) {
    if (offset >= data.array.length) return;
    section(s.a,s.nxA,s.nyA,s.ya,s.alongA,s.kartSide,fade*Math.min(1,s.intensityA*3.4));
    section(s.b,s.nxB,s.nyB,s.yb,s.alongB,s.kartSide,fade*Math.min(1,s.intensity*3.4));
  }
  function update(time = skidClock / SKID_DECAY) {
    offset = 0;
    visitKartSkids(emit);
    mesh.visible = offset > 0;
    geo.setDrawRange(0, offset / (6 * STRIDE) * 12);
    if (!mesh.visible) return;
    mat.uniforms.uTime.value = time;
    data.clearUpdateRanges();
    data.addUpdateRange(0, offset);
    data.needsUpdate = true;
  }
  return { mesh, update };
}
