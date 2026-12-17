import * as THREE from "three";

// 车身局部坐标，单位 m。取参考平面离地 35 mm，XC=0 在后轴前 1.83 m。
// FIA 2024 §12.4.2 给出前销轴 XC=-975、Z=660 和后安装面 Z=695。
// 曲线和整流罩截面为视觉拟合。局部 +X 向前，与 XC 方向相反。
export const HALO_FRONT = [0.08 + 0.975, 0.035 + 0.660, 0];
export const HALO_REAR = [0.13, 0.035 + 0.695, 0.224];
// §12.5.2 头盔后缘位于 XC=-123 mm，盔顶含通风口低于两防滚架间的基准线。
export const HELMET = [0.371, 0.708, 0];
export const F1_EYE = [HELMET[0] + 0.102, HELMET[1] + 0.03, 0];

export function haloSections() {
  const side = [
    HALO_REAR, [0.165, 0.78, 0.24], [0.24, 0.83, 0.252],
    [0.355, 0.87, 0.255], [0.51, 0.892, 0.247], [0.675, 0.901, 0.217],
    [0.795, 0.904, 0.143], [0.85, 0.904, 0.072],
  ];
  const hoop = new THREE.CatmullRomCurve3([
    ...side, [0.865, 0.904, 0], ...side.slice().reverse().map(([x, y, z]) => [x, y, -z]),
  ].map(p => new THREE.Vector3(...p)));

  // 沿切线构建椭圆截面，让较薄的一边始终朝向车手。饰条跟随截面下缘。
  const up = new THREE.Vector3(0, 1, 0);
  const trim = [];
  const arch = hoop.getSpacedPoints(88).map((center, i) => {
    const tangent = hoop.getTangentAt(i / 88);
    const across = new THREE.Vector3().crossVectors(tangent, up).normalize();
    const vertical = new THREE.Vector3().crossVectors(across, tangent);
    trim.push(center.clone().addScaledVector(vertical, -0.019));
    return Array.from({ length: 16 }, (_, j) => {
      const a = j * Math.PI / 8;
      return center.clone().addScaledVector(across, 0.024 * Math.cos(a))
        .addScaledVector(vertical, 0.020 * Math.sin(a)).toArray();
    });
  });

  // 前支柱朝视线的窄边在眼平处约 17 mm，上端展宽接入 Y 形分叉。
  const [x, y] = HALO_FRONT;
  const stay = [
    // 中心 X、高度、纵向半长、横向半宽
    [x, 0.644, 0.054, 0.046], [x, 0.666, 0.045, 0.031],
    [x, 0.684, 0.038, 0.02], [x, y, 0.035, 0.0155],
    [1.041, 0.705, 0.033, 0.011], [1.016, 0.724, 0.029, 0.009],
    [0.958, 0.785, 0.025, 0.0085], [0.913, 0.837, 0.022, 0.009],
    [0.892, 0.859, 0.021, 0.013], [0.876, 0.874, 0.022, 0.024],
    [0.865, 0.883, 0.022, 0.040], [0.86, 0.891, 0.022, 0.060],
    [0.856, 0.904, 0.018, 0.068],
  ].map(([cx, cy, depth, width]) => Array.from({ length: 20 }, (_, i) => {
    const a = i * Math.PI / 10;
    return [cx + depth * Math.cos(a), cy, width * Math.sin(a)];
  }));
  return { arch, trim, stay };
}
