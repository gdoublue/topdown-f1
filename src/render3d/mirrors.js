import * as THREE from "three";

// 镜壳、玻璃与反射相机共用安装位姿。局部 -X 是镜面朝向，+Z 是车手右手侧。
export const mirrorMounts = [-1, 1].map(side => {
  const pose = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, -side * 0.19, -0.115, "YXZ"));
  pose.setPosition(0.967, 0.624, side * 0.435);
  return { side, pose };
});

const width = 224, height = 64;
const normal = new THREE.Vector3(), ray = new THREE.Vector3();
const viewport = new THREE.Vector4(), scissor = new THREE.Vector4();

// 凸面镜以眼点到镜面中心的反射光线为光轴，水平视野约 48°，左右镜各自透视。
export function aimMirror(camera, pose, eye) {
  camera.position.setFromMatrixPosition(pose);
  normal.set(-1, 0, 0).transformDirection(pose);
  ray.subVectors(camera.position, eye).reflect(normal);
  camera.lookAt(ray.add(camera.position));
}

function createFace({ pose }) {
  const map = new THREE.FramebufferTexture(width, height);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  // 主帧缓冲已经过色调映射并编码为 sRGB。按 RGBA8 原样拷贝，采样时只做水平镜像。
  const surface = new THREE.Mesh(
    new THREE.PlaneGeometry(0.162, 0.045).rotateY(-Math.PI / 2),
    new THREE.ShaderMaterial({
      uniforms: { rear: { value: map } },
      vertexShader: `
        varying vec2 mirrorUV;
        void main() {
          mirrorUV = vec2(1.0 - uv.x, uv.y);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D rear;
        varying vec2 mirrorUV;
        void main() {
          gl_FragColor = vec4(texture2D(rear, mirrorUV).rgb * vec3(0.94, 0.97, 1.0), 1.0);
        }`,
    }),
  );
  surface.applyMatrix4(pose);
  return surface;
}

// 全场共用一对镜面，仅在车手视角将它们挂到当前车身。借用主画布一小块区域，
// GPU 直接拷贝到纹理，沿用主画面的抗锯齿和色调映射，不做像素回读。
export function createRearMirrors() {
  const camera = new THREE.PerspectiveCamera(14.5, width / height, 0.12, 200);
  const frustum = new THREE.Frustum();
  const projection = new THREE.Matrix4();
  const pair = new THREE.Group();
  pair.add(...mirrorMounts.map(createFace));
  let next = 0, last = -Infinity;

  function render(renderer, scene, eye, car) {
    const body = car.userData.chassis;
    const changed = pair.parent !== body;
    const now = performance.now();
    // 切换焦点时同时填满可见的镜子，之后双镜交替刷新，通常每侧 30 Hz，低画质 15 Hz。
    if (!changed && now - last < 1000 / (renderer.shadowMap.enabled ? 60 : 30) - 1) return;
    renderer.getViewport(viewport);
    if (viewport.z < width || viewport.w < height) return;
    if (changed) {
      body.add(pair);
      for (const face of pair.children) face.visible = false;
    }
    pair.updateWorldMatrix(true, true);
    // 侧看或拉近时跳过屏幕外的镜子，不让空镜占用另一侧的刷新机会。
    eye.updateMatrixWorld();
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse));
    const left = frustum.intersectsObject(pair.children[0]);
    const right = frustum.intersectsObject(pair.children[1]);
    if (!left && !right) return;
    if (!left) next = 1;
    if (!right) next = 0;
    camera.up.set(0, 1, 0).transformDirection(body.matrixWorld);
    renderer.getScissor(scissor);
    const crop = renderer.getScissorTest();
    const { autoUpdate, needsUpdate } = renderer.shadowMap;
    const visible = car.visible;
    try {
      car.visible = false;
      renderer.shadowMap.autoUpdate = renderer.shadowMap.needsUpdate = false;
      renderer.setViewport(0, 0, width, height);
      renderer.setScissor(0, 0, width, height);
      renderer.setScissorTest(true);
      for (let i = 0; i < (changed && left && right ? 2 : 1); i++) {
        const face = pair.children[next];
        aimMirror(camera, face.matrixWorld, eye.position);
        renderer.render(scene, camera);
        renderer.copyFramebufferToTexture(face.material.uniforms.rear.value);
        face.visible = true;
        next = 1 - next;
      }
      last = now;
    } finally {
      car.visible = visible;
      renderer.shadowMap.autoUpdate = autoUpdate;
      renderer.shadowMap.needsUpdate = needsUpdate;
      renderer.setViewport(viewport);
      renderer.setScissor(scissor);
      renderer.setScissorTest(crop);
    }
  }

  return { render, hide: () => pair.removeFromParent() };
}
