import * as THREE from "three";

// 把包围整台 F1 的球沿光线投影。即使车在画外，只要影子能落进画面就保留投影。
export function shadowInView(frustum, center, ray, radius = 3.6) {
  let near = 0, far = Infinity;
  for (const plane of frustum.planes) {
    const d = plane.distanceToPoint(center) + radius;
    const slope = plane.normal.dot(ray);
    if (slope < 0) far = Math.min(far, -d / slope);
    else if (slope > 0) near = Math.max(near, -d / slope);
    else if (d < 0) return false;
    if (near > far) return false;
  }
  return true;
}

export function createShadowController() {
  const frustum = new THREE.Frustum(), view = new THREE.Matrix4();
  const lastView = new THREE.Matrix4(), ray = new THREE.Vector3();
  const states = new WeakMap();
  let cached = false, lastCount = 0;

  function update(camera, sun, vehicles, stationary, mirrors) {
    camera.updateMatrixWorld();
    view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(view);
    ray.subVectors(sun.target.position, sun.position).normalize();
    let dirty = !cached || !lastView.equals(view) || lastCount !== vehicles.size;
    for (const [car, root] of vehicles) {
      const u = root.userData;
      // 其他车型可在异步加载后替换车身，沿用逐帧投影。
      if (u.modelId !== "f1" || car.speed) stationary = false;
      if (u.modelId !== "f1") continue;
      let state = states.get(root);
      if (!state) {
        const casters = [];
        root.traverse(o => { if (o.castShadow) casters.push(o); });
        state = { casters, enabled: true, pose: new THREE.Matrix4() };
        states.set(root, state);
        dirty = true;
      }
      // 镜面与主画面共用太阳阴影，车手视角也要保留车后投影。
      const enabled = root.visible && (mirrors || shadowInView(frustum, root.position, ray));
      if (enabled !== state.enabled) {
        for (const mesh of state.casters) mesh.castShadow = enabled;
        state.enabled = enabled;
        dirty = true;
      }
      if (!stationary) continue;
      if (!state.pose.equals(root.matrixWorld) || state.steer !== u.steerVis ||
          state.head !== u.headGroup.visible || state.distant !== u.distant) dirty = true;
      state.pose.copy(root.matrixWorld);
      state.steer = u.steerVis;
      state.head = u.headGroup.visible;
      state.distant = u.distant;
    }
    cached = stationary;
    if (cached) lastView.copy(view);
    lastCount = vehicles.size;
    return dirty || !stationary || !sun.shadow.map;
  }
  return { update, invalidate() { cached = false; } };
}
