// 小橘子使用独立的头部、长发和双臂。坐姿、手套和方向盘均在车身坐标系下。
import * as THREE from "three";
import { Parts, mount, sides, halfPi, gold, ivory, ink, slate, silver } from "./kartParts.js";
import { jacketGeometry, sleeveGeometry, waistband } from "./kartSuit.js";
import { capPrint, expression, headGeometry } from "./kartHead.js";
import { KART_POSE as pose, kartLeanTarget, kartPitchTarget } from "../../car/kartPose.js";

const graphite = 0x323038, glove = 0x36333c;
const alongX = [0, 0, halfPi];
// 握把局部半径为 .231，方向盘、手套和腕关节使用同一缩放。
const radius = .231;
const wheelScale = pose.grip / radius;

function trousers(p) {
  const { hip, knee, ankle } = pose;
  p.oval(graphite,[.157,.098,.183],[hip[0],hip[1],0]);
  for (const s of sides) {
    const leg = ([x,y,z]) => [x,y,z*s];
    p.bar(graphite,leg(hip),leg(knee),.089,.061);
    p.oval(graphite,[.063,.061,.061],leg(knee));
    p.bar(ink,leg(knee),leg(ankle),.055,.039);
    p.bar(gold,[hip[0],hip[1]+.026,s*.187],[knee[0],knee[1]+.02,s*.18],.012,.009);
    p.bar(ivory,[hip[0],hip[1]+.044,s*.177],[knee[0],knee[1]+.033,s*.171],.009,.006);
    p.oval(ink,[pose.bootRadius,.055,.051],leg(pose.boot),[0,0,pose.bootTilt]);
  }
  waistband(p);
}

function steering(p) {
  p.disc(ink,.094,.073,[0,0,0],alongX);
  p.box(ink,[.047,.06,.409],[0,0,0],.018);
  p.box(slate,[.031,.04,.354],[-.024,.005,0],.014);
  p.disc(silver,.06,.013,[-.038,0,0],alongX,8);
  p.disc(ink,.047,.015,[-.046,0,0],alongX,8);
  p.box(gold,[.011,.042,.014],[-.055,0,0],.003);
  for(const s of sides) {
    p.tube(ink,[[0,-.03,s*.04],[0,-.147,s*.127],[0,-.131,s*.215],
      [0,.026,s*radius],[0,.113,s*.207],[0,.133,s*.165]],.023);
    p.bar(silver,[0,.113,s*.207],[0,.133,s*.165],.026);
    p.box(gold,[.016,.024,.023],[-.044,.01,.108*s],.005);
  }
}

function drivingGloves(p) {
  for (const s of sides) {
    p.oval(glove,[.067,.066,.052],[-.032,.014,s*radius]);
    p.oval(ink,[.052,.059,.029],[-.029,.009,s*.266]);
    p.oval(glove,[.036,.032,.056],[-.033,.05,s*.195]);
    for(let i=0;i<4;i++) p.oval(glove,[.036,.017,.042],[.023,.064-.031*i,s*.231]);
    p.box(silver,[.032,.01,.008],[-.045,.025,s*.293],.003);
  }
}

export function driverTextures() {
  return { capMap: capPrint(), open: expression(false), closed: expression(true) };
}

export function driverGeometry() {
  const legs = new Parts(), wheel = new Parts(), joint = new Parts();
  trousers(legs);
  steering(wheel);
  const gloves = new Parts();
  drivingGloves(gloves);
  joint.oval(gold, [.041,.041,.041], [0,0,0]);
  return {
    ...headGeometry(), legs: legs.finish(), torso: jacketGeometry(), joint: joint.finish(),
    wheel: wheel.finish().scale(wheelScale,wheelScale,wheelScale),
    gloves: gloves.finish().scale(wheelScale,wheelScale,wheelScale),
    upper: sleeveGeometry(true), lower: sleeveGeometry(false),
  };
}

export function createDriver(chassis, geo, fabric, faceMat, capMat) {
  // 车手和方向盘分组，车模预览可单独查看座舱、座椅和握把。
  const body = new THREE.Group();
  chassis.add(body);
  const legs = mount(body, geo.legs, fabric);
  const pelvis = new THREE.Bone(), spine = new THREE.Bone();
  const torso = new THREE.SkinnedMesh(geo.torso, fabric);
  torso.castShadow = true;
  torso.add(pelvis);
  pelvis.add(spine);
  torso.bind(new THREE.Skeleton([pelvis, spine]));
  body.add(torso);
  const head = new THREE.Group();
  head.position.fromArray(pose.head);
  spine.add(head);
  mount(head, geo.head, fabric);
  mount(head, geo.face, faceMat);
  mount(head, geo.print, capMat).castShadow = false;
  const locks = mount(spine, geo.locks, fabric);
  locks.position.copy(head.position);
  const wheel = mount(chassis, geo.wheel, fabric);
  const gloves = mount(wheel, geo.gloves, fabric);
  wheel.rotation.order = "ZXY";
  wheel.rotation.z = pose.wheelTilt;
  wheel.position.fromArray(pose.wheel);
  const arms = sides.map(s => ({
    anchor: new THREE.Vector3(pose.shoulder[0]+.019, pose.shoulder[1]-.028, s*(pose.shoulder[2]-.008)),
    shoulder: new THREE.Vector3(),
    wrist: new THREE.Vector3(-.063, .015, s*radius).multiplyScalar(wheelScale),
    upper: mount(body, geo.upper, fabric),
    lower: mount(body, geo.lower, fabric),
    elbow: mount(body, geo.joint, fabric),
  }));
  for (const arm of arms) arm.upper.scale.z = arm.lower.scale.z = Math.sign(arm.anchor.z);
  const driver = { body, legs, torso, spine, arms, head, wheel, gloves, locks, geo, faceMat,
    time: 0, leanVelocity: new THREE.Vector3() };
  poseArms(driver);
  return driver;
}

const hand = new THREE.Vector3(), axis = new THREE.Vector3(), down = new THREE.Vector3();
const across = new THREE.Vector3(), outer = new THREE.Vector3(), frame = new THREE.Matrix4();
function sleeve(mesh, start, end) {
  mesh.position.copy(start);
  axis.subVectors(end, start);
  mesh.scale.y = axis.length();
  // 保持格纹朝向手臂外侧，避免抬肘时绕着袖子打转。
  axis.normalize();
  across.set(axis.y, -axis.x, 0).normalize();
  outer.crossVectors(across, axis);
  mesh.quaternion.setFromRotationMatrix(frame.makeBasis(across, axis, outer));
}

// 双臂分别在肩腕连线的法平面内求肘点。打方向时手腕跟盘，手肘自然向外、向下弯曲。
function poseArms({ spine, wheel, arms }) {
  wheel.updateMatrix();
  spine.updateMatrix();
  for (const { wrist, anchor, shoulder, upper, lower, elbow } of arms) {
    shoulder.copy(anchor).applyMatrix4(spine.matrix);
    hand.copy(wrist).applyMatrix4(wheel.matrix);
    axis.subVectors(hand, shoulder);
    const distance = axis.length();
    // 肩、肘、腕构成三角形，沿肩腕连线投影后得到肘关节的两个坐标。
    const along = (pose.upperArm ** 2 - pose.forearm ** 2 + distance ** 2) / (2 * distance);
    const bend = Math.sqrt(Math.max(0, pose.upperArm ** 2 - along ** 2));
    axis.normalize();
    // 压肩和前倾会收拢肩腕距离，肘部稍向外展开，给座舱侧壁留出空间。
    const side = Math.sign(wrist.z);
    const brace = Math.max(0, -spine.rotation.z - .04);
    down.set(0, -1, side * (.45 + Math.max(0, side * spine.rotation.x) + 1.35 * brace));
    down.addScaledVector(axis, -down.dot(axis)).normalize();
    elbow.position.copy(shoulder).addScaledVector(axis, along).addScaledVector(down, bend);
    sleeve(upper, shoulder, elbow.position);
    sleeve(lower, elbow.position, hand);
  }
}

// 两个方向的受力都绕腰带上缘传递，腿和踏板的位置保持不动。
const waist = new THREE.Vector3(...pose.waist);
const damping = 13, frequency = 11, stiffness = damping ** 2 + frequency ** 2;
const leanAxes = ["x", "z"];
// 阻尼弹簧的解析解。换向保留角速度，不依赖每秒绘制的帧数。
function followLoad(lean, rate, roll, pitch, dt) {
  const decay = Math.exp(-damping * dt);
  const c = Math.cos(frequency * dt), s = Math.sin(frequency * dt) / frequency;
  for (const axis of leanAxes) {
    const target = axis === "x" ? roll : pitch;
    const delta = lean[axis] - target, velocity = rate[axis];
    lean[axis] = target + decay * (delta*c + (velocity + damping*delta)*s);
    rate[axis] = decay * (velocity*c - (damping*velocity + stiffness*delta)*s);
  }
}

export function syncDriver(driver, turn, steering, car, dt) {
  const { spine, head, locks, wheel, faceMat, geo, leanVelocity: rate } = driver;
  driver.time = (driver.time + dt) % 4.6;
  faceMat.map = driver.time > 3.64 && driver.time < 3.76 ? geo.closed : geo.open;
  if (faceMat.emissiveMap) faceMat.emissiveMap = faceMat.map;
  const speed = Math.abs(car.speed || 0);
  const wind = Math.min(1, speed / 50);
  const breath = Math.sin(driver.time * Math.PI / 2.3);
  const follow = -Math.expm1(-dt * 13);
  const lean = spine.rotation;
  const roll = kartLeanTarget(turn, speed, car.gLat);
  const pitch = kartPitchTarget(car) + .005*breath - .029*wind - .08*Math.abs(roll);
  followLoad(lean, rate, roll, pitch, dt);
  lean.y += (-.105*turn - lean.y) * follow;
  spine.position.copy(waist).applyQuaternion(spine.quaternion).negate().add(waist);
  // 视线先瞄向弯心，肩线随后压低。颈部抵消一部分侧倾，保持视野相对稳定。
  head.rotation.y = -.30 * turn;
  head.rotation.x = .064 * turn - .42 * lean.x;
  head.rotation.z = -.38 * lean.z + .035 * rate.z + .007 * breath;
  head.position.z = .012 * turn;
  const hairFollow = -Math.expm1(-dt * 9);
  const flow = wind * (-.18 + .025 * Math.sin(driver.time * Math.PI * 8 / 2.3));
  locks.rotation.z += (flow - .5*lean.z - .035*rate.z - locks.rotation.z) * hairFollow;
  locks.rotation.x += (.38*lean.x + .044*rate.x - locks.rotation.x) * hairFollow;
  locks.rotation.y += (head.rotation.y*.26 - locks.rotation.y) * follow;
  locks.position.z = head.position.z * .65;
  wheel.rotation.x = steering;
  poseArms(driver);
}
