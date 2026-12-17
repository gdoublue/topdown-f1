import * as THREE from "three";

// 镜壳、玻璃与反射相机共用安装位姿。局部 -X 是镜面朝向，+Z 是车手右手侧。
const yaw = 0.19, tilt = 0.074;
// FIA 2024 §14.2.2 沿车身纵轴投影的反射面为 200 × 50 mm。
export const mirrorWidth = 0.2 / Math.cos(yaw), mirrorHeight = 0.05 / Math.cos(tilt);
export const mirrorMounts = [-1, 1].map(side => {
  const pose = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, -side * yaw, -tilt, "YXZ"));
  pose.setPosition(1.21, 0.58, side * 0.525);
  return { side, pose };
});

const width = 224, height = 56;
const normal = new THREE.Vector3(), ray = new THREE.Vector3();
const viewport = new THREE.Vector4(), scissor = new THREE.Vector4();

// 凸面镜以眼点到镜面中心的反射光线为光轴，水平视野约 48°，左右镜各自透视。
export function aimMirror(camera, pose, eye) {
  camera.position.setFromMatrixPosition(pose);
  normal.set(-1, 0, 0).transformDirection(pose);
  ray.subVectors(camera.position, eye).reflect(normal);
  camera.lookAt(ray.add(camera.position));
}

function createFace({ pose, geometry, aspect }) {
  const map = new THREE.FramebufferTexture(width, aspect ? Math.round(width / aspect) : height);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  // 主帧缓冲已经过色调映射并编码为 sRGB。按 RGBA8 原样拷贝，采样时只做水平镜像。
  const surface = new THREE.Mesh(
    geometry ?? new THREE.PlaneGeometry(mirrorWidth, mirrorHeight).rotateY(-Math.PI / 2),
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

// 同一车型共用一组镜面，仅在车手视角将它们挂到当前车身。借用主画布一小块区域，
// GPU 直接拷贝到纹理，沿用主画面的抗锯齿和色调映射，不做像素回读。
export function createRearMirrors(mounts = mirrorMounts) {
  const camera = new THREE.PerspectiveCamera(12.7, width / height, 0.12, 200);
  const frustum = new THREE.Frustum();
  const projection = new THREE.Matrix4();
  const pair = new THREE.Group();
  pair.add(...mounts.map(createFace));
  const hidden = [];
  let next = 0, last = -Infinity;

  // 只准备着色器和空纹理。实际的后方场景仍只在进入座舱后绘制。
  function prepare(renderer, scene, eye) {
    renderer.compile(pair, eye, scene);
    for (const face of pair.children) renderer.initTexture(face.material.uniforms.rear.value);
  }

  function hideSurface(object) {
    if (object.isMesh || object.isSprite || object.isLine || object.isPoints) {
      hidden.push(object);
      object.visible = false;
    }
  }

  function render(renderer, scene, eye, car) {
    const body = car.userData.chassis || car.userData.body;
    const changed = pair.parent !== body;
    const now = performance.now();
    // 初次进入和换车也每帧只刷新一面。下一帧优先补齐空镜，再按画质限频。
    if (!changed && now - last < 1000 / (renderer.shadowMap.enabled ? 60 : 30) - 1) return;
    renderer.getViewport(viewport);
    if (viewport.z < width || viewport.w < height) return;
    if (changed) {
      body.add(pair);
      next = 0;
      for (const face of pair.children) face.visible = false;
    }
    pair.updateWorldMatrix(true, true);
    // 侧看或拉近时跳过屏幕外的镜子，不让空镜占用另一侧的刷新机会。
    eye.updateMatrixWorld();
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse));
    const faces = pair.children;
    let chosen = -1, pending = 0;
    for (let i = 0; i < faces.length; i++) {
      const k = (next + i) % faces.length;
      if (!frustum.intersectsObject(faces[k])) continue;
      if (!faces[k].visible) {
        if (pending === 0) chosen = k;
        pending++;
      } else if (chosen < 0) chosen = k;
    }
    if (chosen < 0) return;
    const face = faces[chosen];
    const map = face.material.uniforms.rear.value;
    const h = map.image.height;
    if (viewport.w < h) return;
    if (camera.aspect !== width / h) {
      camera.aspect = width / h;
      camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(6.35)) * 4 / camera.aspect));
      camera.updateProjectionMatrix();
    }
    camera.up.set(0, 1, 0).transformDirection(body.matrixWorld);
    renderer.getScissor(scissor);
    const crop = renderer.getScissorTest();
    const { autoUpdate, needsUpdate } = renderer.shadowMap;
    try {
      // 整车隐藏会连同刹车点光源一起剔除，导致赛道和车漆重新编译一套无点光源着色器。
      // 只屏蔽当前可见的表面，保留与主画面相同的灯光和阴影配置。
      car.traverseVisible(hideSurface);
      renderer.shadowMap.autoUpdate = renderer.shadowMap.needsUpdate = false;
      renderer.setViewport(0, 0, width, h);
      renderer.setScissor(0, 0, width, h);
      renderer.setScissorTest(true);
      aimMirror(camera, face.matrixWorld, eye.position);
      renderer.render(scene, camera);
      renderer.copyFramebufferToTexture(map);
    } finally {
      for (const surface of hidden) surface.visible = true;
      hidden.length = 0;
      renderer.shadowMap.autoUpdate = autoUpdate;
      renderer.shadowMap.needsUpdate = needsUpdate;
      renderer.setViewport(viewport);
      renderer.setScissor(scissor);
      renderer.setScissorTest(crop);
    }
    face.visible = true;
    next = (chosen + 1) % faces.length;
    last = pending > 1 ? -Infinity : now;
  }

  return { prepare, render, hide: () => pair.removeFromParent() };
}
