import * as THREE from "three";
import { KART_EXHAUST, kartJetPower } from "../../car/kartEffects.js";

// 喷流沿车身 -X 轴延伸，横向始终朝向镜头。贴近管口的光晕在正后方也有宽度。
const plumeVertex = `
  vec4 origin = modelViewMatrix * vec4(0., 0., 0., 1.);
  vec3 axis = mat3(modelViewMatrix) * vec3(-1., 0., 0.);
  vec3 side = cross(axis, normalize(origin.xyz));
  side = length(side) < .0001 ? vec3(1.,0.,0.) : normalize(side);
  float len = (.425 + .45 * power) * (1. + .042 * sin(t*37.) + .025 * sin(t*64.));
  vec3 pos = origin.xyz + uv.y * len * axis + side * (uv.x - .5) * .40;
  gl_Position = projectionMatrix * vec4(pos, 1.);
`;
const plumeFragment = `
  float d = vUv.y;
  float r = vUv.x * 2. - 1.;
  float ripple = sin(30.*d - 47.*t + 2.*r) + .6*sin(66.*d - 63.*t - 4.*r);
  float width = .28 + .18*smoothstep(0.,.12,d) - .31*d + .021*ripple;
  float radial = abs(r+.024*d*ripple) / max(.07, width);
  float hot = (1.-smoothstep(.14,1.03,radial)) * (1.-smoothstep(.15,.56,d));
  float blue = 1.-smoothstep(.68,1.31,radial);
  float glow = exp(-1.05*radial*radial);
  float end = 1.-smoothstep(.49,1.,d + .036*ripple + .09*abs(r));
  vec3 edge = mix(vec3(.02,.84,1.),vec3(.08,.28,1.),smoothstep(.2,.88,d));
  vec3 color = edge * (.62 * blue + .59 * glow) + vec3(1.,.98,.85) * hot;
  gl_FragColor = light(color, end);
`;
const haloVertex = `
  vec4 pos = modelViewMatrix * vec4(0.,0.,0.,1.);
  pos.xy += (uv-.5)*.52;
  gl_Position = projectionMatrix * pos;
`;
const haloFragment = `
  float r = length(vUv-.5)*2. * (.96+.045*sin(t*48.));
  float bloom = exp(-6.*r*r);
  float core = 1.-smoothstep(.11,.29,r);
  gl_FragColor = light(vec3(.02,.89,1.)*bloom + vec3(1.)*core, 1.);
`;

const quad = new THREE.PlaneGeometry(1, 1);

export function createKartJet(chassis) {
  const uniforms = {
    t: { value: 0 }, power: { value: 0 }, alpha: { value: 1 },
  };
  const varyings = `
    uniform float t, power, alpha;
    varying vec2 vUv;
  `;
  function make(vertex, fragment) {
    const mat = new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      premultipliedAlpha: true,
      side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false,
      vertexShader: varyings + "void main() { vUv = uv; " + vertex + "}",
      fragmentShader: varyings + `
        vec4 light(vec3 rgb, float intensity) {
          float coverage = min(1., max(max(rgb.r, rgb.g), rgb.b));
          return vec4(min(rgb, vec3(1.)), coverage) * (alpha * intensity);
        }
        void main() { ${fragment} }
      `,
    });
    const mesh = new THREE.Mesh(quad, mat);
    mesh.renderOrder = 4;
    mesh.visible = false;
    mesh.position.copy(KART_EXHAUST);
    chassis.add(mesh);
    return mesh;
  }
  const plume = make(plumeVertex, plumeFragment);
  const halo = make(haloVertex, haloFragment);
  halo.position.x -= .035;
  return { plume, halo, uniforms };
}

export function syncKartJet({ plume, halo, uniforms }, car, ctx) {
  const power = kartJetPower(car);
  plume.visible = halo.visible = power > 0 && ctx.ghostA > .02;
  if (!plume.visible) return;
  uniforms.t.value += ctx.stepDt;
  uniforms.alpha.value = ctx.ghostA * (.68 + .32*power);
  uniforms.power.value = power;
}

export function disposeKartJet({ plume, halo }) {
  plume.material.dispose();
  halo.material.dispose();
}
