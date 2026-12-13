// node --test scripts/pit-check.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { TRACKS } from "../src/track/tracks.js";
import { switchTrack, pitLane, createTrackContext, activateContext } from "../src/track/geometry.js";
import { pitLocal, pitWorld, pitSection, PIT_KMH } from "../src/track/pitLane.js";
import { createCar, nearestIndex, stepCar, updateRoadProfile } from "../src/car/physics.js";
import { yawLimit } from "../src/car/handling.js";
import { resolvePitContact } from "../src/car/pitDriving.js";
import { AI_CONFIGS, applyCarConfig } from "../src/game/ai.js";
import { updateCarLap } from "../src/game/race.js";

const fx = { addSkid() {}, addDust() {} };
const throttle = { manual:true, up:true, brake:0 };
const local = car => pitLocal(pitLane,car.x,car.y);

function start(u,v,angle,speed,model=0) {
  const car = applyCarConfig(createCar(),AI_CONFIGS[model]);
  const pos = pitWorld(pitLane,u,v);
  const { s,i } = nearestIndex(pos.x,pos.y);
  Object.assign(car,pos,{ angle: Math.atan2(pitLane.ty,pitLane.tx)+angle*pitLane.side,
    speed, trackS:s, nearIdx:i, idx:i, lap:1, half:true });
  updateRoadProfile(car);
  return car;
}

// 只在起点设置车身姿态。之后按前视点打方向、踩踏板，入库后沿原路倒出，再向前并线。
function drive(model) {
  const p = pitLane;
  const bay = p.bays.find(b=>!b.closed && b.u>0 && b.u<12);
  const radius = 7.65, lane = p.wall+5.05, corner = bay.u-radius;
  const into = [], out = [];
  for (let u=p.start-8; u<corner; u+=0.25) into.push([u,pitSection(p,u).path]);
  const turn = into.length;
  for (let i=0; i<60; i++) {
    const a = i/60*Math.PI/2;
    into.push([corner+radius*Math.sin(a), lane+radius*(1-Math.cos(a))]);
  }
  for (let v=lane+radius; v<p.front+6; v+=0.25) into.push([bay.u,v]);
  for (let u=corner-25; u<=p.end+12; u+=0.25) out.push([u,pitSection(p,u).path]);

  const car = start(...into[0],0,12,model);
  const zones = [];
  let i=0, phase="in", laps=0;
  for (let frame=0; frame<90*30; frame++) {
    const { u,v } = local(car);
    if (phase==="in" && v>p.front+4.07 && Math.abs(car.speed)<0.02) {
      assert.equal(car.pit.garage,bay.number);
      phase="reverse";
    }
    if (phase==="reverse" && u<corner-8) { phase="out"; i=0; }
    if (phase==="out" && u>p.end+4) {
      assert.deepEqual(zones,["road","entry","lane","apron","garage","apron","lane","exit","road"]);
      const crossesLine = !p.linear && (p.center+p.start<0 || p.center+p.end>p.lap);
      assert.equal(laps, crossesLine ? 1 : 0);
      return;
    }
    const route = phase==="out" ? out : into;
    let best=Infinity;
    const end = Math.min(i+50,route.length);
    for (let j=Math.max(0,i-8); j<end; j++) {
      const d = Math.hypot(u-route[j][0],v-route[j][1]);
      if (d<best) { best=d; i=j; }
    }
    const ahead = phase==="reverse" ? -11 : phase==="in" && i>turn-40 ? 11 : 23;
    const [a,b] = route[Math.max(0,Math.min(route.length-1,i+ahead))];
    const angle = car.angle-Math.atan2(p.ty,p.tx);
    const k = 2*((b-v)*p.side*Math.cos(angle)-(a-u)*Math.sin(angle))/Math.max(1,(b-v)**2+(a-u)**2);
    const speed = Math.max(1,Math.abs(car.speed));
    const steer = k*speed/yawLimit(car,speed,car.perf.latGrip,car.perf.maxOmega);
    const target = phase==="in" && i>turn-110 ? 4 : 14;
    const brake = phase==="reverse" ? 2 : car.speed>target+1 ? 1 : 0;
    const y = car.roadY;
    stepCar(car,1/30,{manual:true,steer,brake,up:!brake && car.speed<target},fx);
    assert.equal(car.surf,0);
    assert.ok(Math.abs(y-car.roadY)<0.06);
    const zone = car.pit?.zone ?? "road";
    if (zones.at(-1)!==zone) zones.push(zone);
    if (updateCarLap(car,frame*1000/30,{state:"racing"})==="lap") laps++;
  }
  assert.fail(AI_CONFIGS[model].shortName+" 未能完成进出站，最后位置 "+JSON.stringify(local(car)));
}

for (const { id } of TRACKS) {
  test(id+" 四种底盘从主路进站、停稳、倒车、并线及计圈",()=>{
    switchTrack(id);
    for (const model of [0,5,6,7]) drive(model);
  });
}

test("分隔墙双向有效，不能直穿卷帘门、门柱或车库后墙",()=>{
  switchTrack("shanghai");
  const p = pitLane;
  for (const side of [-1,1]) {
    const c = start(4,p.wall+side*6,-side*Math.PI/2,90);
    stepCar(c,0.15,{up:true,brake:0,steer:0},fx);
    assert.ok((local(c).v-p.wall)*side>2.8);
    assert.equal(c.speed,0);
  }
  const closed = p.bays.find(b=>b.closed);
  for (const u of [closed.u,0,4]) {
    const c = start(u,p.front-5,Math.PI/2,80);
    stepCar(c,0.2,{up:true,brake:0,steer:0},fx);
    assert.ok(local(c).v < p.front+(u===4 ? 4.6 : -2.6));
    assert.equal(c.speed,0);
  }
});

test("同一条直道的限速只作用在维修墙内，进站超速时渐进减速",()=>{
  switchTrack("shanghai");
  const c = start(-100,pitLane.wall+5,0,30), main = start(-100,0,0,30);
  for (let i=0;i<120;i++) {
    const prev=c.speed;
    stepCar(c,1/60,throttle,fx);
    stepCar(main,1/60,throttle,fx);
    assert.ok(prev-c.speed<0.26);
    assert.equal(main.pit,null);
  }
  assert.ok(main.speed>30);
  assert.ok(Math.abs(c.speed-PIT_KMH/3.6)<0.01);
});

test("侧向碰撞不能把顺行车辆挤入指挥台",()=>{
  switchTrack("shanghai");
  const p = pitLane;
  const c = start(8,p.wall+3.2,0,8);
  const { x,y } = c;
  Object.assign(c,pitWorld(p,8,p.wall+2.5));
  resolvePitContact(c,x,y);
  assert.ok(local(c).v>=p.wall+2.95);
  assert.equal(c.speed,8);
});

test("多房间来回激活赛道仍复用对应的维修区",()=>{
  const a = createTrackContext("shanghai"), b = createTrackContext("spa");
  activateContext(a);
  const cached = pitLane;
  activateContext(b);
  assert.equal(pitLane.side,-1);
  activateContext(a);
  assert.equal(pitLane,cached);
  assert.equal(pitLane.side,1);
});

test("进站过线再倒回时，里程不多算一圈",()=>{
  switchTrack("shanghai");
  const p = pitLane;
  const car = start(-p.center-3,p.wall+5,0,-2);
  car.lap = 2;
  car.half = false;
  stepCar(car,1/30,{manual:true,brake:2,up:false},fx);
  assert.ok(car.raceDist<p.lap && car.raceDist>p.lap-5);
});
