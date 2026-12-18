import * as THREE from "three";
import { isLinear, LAP_LENGTH, roadAt } from "../track/geometry.js";
import { sample } from "../game/astraLine.js";
import { trainingCue } from "../game/training.js";

const COUNT = 30;
const SPACING = 6;

// 每个实例只有悬浮箭头。局部 X 横跨赛道，Y 指向前方，Z 为离地高度。
function makeMarkers() {
  const geometry = new THREE.PlaneGeometry(3.2, 4);
  geometry.setAttribute("cue", new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 3), 3)
    .setUsage(THREE.DynamicDrawUsage));
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    uniforms: { time: { value: 0 }, cockpit: { value: 0 } },
    vertexShader: `
      attribute vec3 cue;
      uniform float time;
      uniform float cockpit;
      varying vec2 local;
      varying vec3 signal;
      void main() {
        local = position.xy;
        float wave = 0.5 + 0.5 * cos(cue.z - time * 4.2);
        signal = vec3(cue.xy, wave * wave);
        vec3 p = position;
        // 低眼点下压低箭头的顶端，避免在视平线堆叠成一堵墙。
        p.x *= mix(1., .64, cockpit);
        p.z = mix(.48 + p.y * .21 + wave * .09, .16 + p.y * .072 + wave * .02, cockpit);
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.);
      }`,
    fragmentShader: `
      uniform float cockpit;
      varying vec2 local;
      varying vec3 signal;
      void main() {
        // 青色玻璃、琥珀色预警、红色制动。亮边和尾部副翼共用同一轮廓。
        vec3 tint = signal.y > 1.5 ? vec3(1., .012, .035)
          : signal.y > .5 ? vec3(1., .49, .012) : vec3(.005, .96, .77);
        float x = abs(local.x);
        float y = local.y + 1.37 * x;
        float body = max(abs(y - .83) - .46, x - 1.10);
        float tail = max(abs(y - .02) - .115, x - .82);
        float d = mix(min(body, tail), body, cockpit);
        float aa = clamp(fwidth(d) * .55, .015, .45);
        float face = 1. - smoothstep(-aa, aa, d);
        float pulse = signal.z;
        float rim = smoothstep(1.08 - aa, 1.22 + aa, y);
        vec3 color = mix(tint, vec3(1.), rim * face * (.56 + .38 * pulse));
        float alpha = face * (.84 + .16 * pulse);
        gl_FragColor = vec4(color, alpha * signal.x);
        #include <colorspace_fragment>
      }`,
  });
  material.forceSinglePass = true;
  const mesh = new THREE.InstancedMesh(geometry, material, COUNT);
  mesh.name = "Astra training line";
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  return mesh;
}

export function createTrainingLine() {
  const mesh = makeMarkers();
  const cue = mesh.geometry.getAttribute("cue");
  const matrix = new THREE.Matrix4();
  const point = {}, prev = {}, next = {};
  function update(car, dt, cockpit = 0) {
    mesh.visible = !!car?.training && !car.finished && !car.pit;
    if (!mesh.visible) return;
    const { plan, state, speed } = trainingCue(car);
    // 整圈均分，跨起终点不跳动。只提交前方可见的一段，远处先画。
    const count = Math.round(LAP_LENGTH / SPACING);
    const step = LAP_LENGTH / count;
    const start = Math.floor(car.trackS / step);
    mesh.material.uniforms.time.value += dt;
    mesh.material.uniforms.cockpit.value = cockpit;
    // 车手视角让出车鼻前的路面，远处提前淡出，切机位时跟随镜头渐变。
    const near = 3 + 5 * cockpit;
    const far = COUNT * step - step - 54 * cockpit;
    mesh.count = 0;
    for (let j = COUNT; j > 0; j--) {
      const index = start + j;
      const s = index * step;
      const distance = s - car.trackS;
      if (distance <= near || (isLinear && s >= LAP_LENGTH)) continue;
      sample(plan, s, point);
      sample(plan, s - 1, prev);
      sample(plan, s + 1, next);
      const dx = next.x - prev.x, dz = next.y - prev.y;
      const len = Math.hypot(dx, dz) || 1;
      const fx = dx / len, fz = dz / len;
      const road = roadAt(s);
      const rise = road.grade + road.bank * (next.lat - prev.lat) / len;
      matrix.set(
        -fz, fx, 0, point.x,
        road.bank, rise, 1, road.y + road.bank * point.lat,
        fx, fz, 0, point.y,
        0, 0, 0, 1,
      );
      // 近处跟随实时提示，远处标出保持当前速度将超速的路段。
      let alert = state === "brake" ? 2 : state === "lift" ? 1 : 0;
      if (distance > 18 && state !== "brake") {
        if (speed > point.limit) alert = 2;
        else if (speed > point.limit * .92 && point.accel < -1) alert = 1;
      }
      const opacity = THREE.MathUtils.smoothstep(distance, near, 8 + 9 * cockpit)
        * (1 - THREE.MathUtils.smoothstep(distance, 95 - 40 * cockpit, far))
        * (1 - .26 * cockpit);
      const phase = (index % count) * 2 * Math.PI / 7;
      cue.setXYZ(mesh.count, opacity, alert, phase);
      mesh.setMatrixAt(mesh.count++, matrix);
    }
    cue.needsUpdate = mesh.instanceMatrix.needsUpdate = true;
  }
  return { mesh, update };
}
