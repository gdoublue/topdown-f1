import { pitLane } from "../track/geometry.js";
import { pitAt, pitHeight, pitLocal, pitSection, pitWorld } from "../track/pitLane.js";
import { chassisFor } from "./handling.js";
import { contactAt } from "./contact.js";
import { crashImpulse } from "./crash.js";
import { resetAxleGrip } from "./axleGrip.js";

// 主路沿用原来的纵横坡。接驳道按实际航向投影坡度，横向驶入车库时纵坡会变成侧倾。
export function updatePitProfile(car) {
  const p = pitLane;
  const hit = car.pit = pitAt(p,car.x,car.y);
  if (!hit) return false;
  const { u, v } = hit;
  const du = Math.cos(car.angle)*p.tx + Math.sin(car.angle)*p.ty;
  const dv = (Math.sin(car.angle)*p.tx - Math.cos(car.angle)*p.ty)*p.side;
  let grade = p.slope, bank = 0;
  if (Math.abs(u) > p.deck) {
    const height = (u,v) => pitHeight(p,pitSection(p,u),v);
    grade = height(u+0.5,v) - height(u-0.5,v);
    bank = height(u,v+0.5) - height(u,v-0.5);
  }
  car.roadY = hit.height;
  car.roadPitch = grade*du + bank*dv;
  car.roadRoll = p.side*(bank*du - grade*dv);
  return true;
}

// 自动限速只干预纵向，保留驾驶员的转向、制动和倒车。进入限速区时逐渐减速。
export function limitPitSpeed(car, dt, prev) {
  const { limit, zone, v } = car.pit;
  if (!limit) return;
  const speed = car.speed;
  const reverseLimit = Math.min(2.5,limit/3.6);
  let target = limit / 3.6;
  if (zone === "garage") {
    const normal = (Math.sin(car.angle)*pitLane.tx - Math.cos(car.angle)*pitLane.ty)*pitLane.side;
    if (normal>0.8) {
      // 对正开放门位后，沿地面黄线留出车鼻空间，按剩余制动距离柔和停稳。
      const remaining = pitLane.front+4.18-v;
      target = Math.min(target,Math.sqrt(6*Math.max(0,remaining)));
    }
  }
  const decel = zone === "entry" ? 12 : 15;
  if (speed > target) {
    car.speed = Math.min(speed, Math.max(target, prev - decel*dt));
    if (prev > target+0.1) car.braking = true;
  } else if (speed < -reverseLimit) {
    car.speed = Math.max(speed, Math.min(-reverseLimit, prev + 10*dt));
  }
  if (zone === "garage" || zone === "apron") {
    if (car.speed > 0) car.speed = Math.min(car.speed,Math.max(0,prev)+3.4*dt);
    if (car.speed < 0 && car.inBrake === 2) car.speed = Math.max(car.speed,Math.min(0,prev)-3.4*dt);
  }
  // 车库慢行时松开踏板能稳稳停住，坡道静止也不溜车。
  if (Math.abs(prev) < 0.06 && Math.abs(car.speed) < 0.06 && !car.inUp && car.inBrake !== 2) car.speed = 0;
}

// 以车身在维修区两轴的投影扩张障碍物，检测整步扫过的区间，避免低帧率穿过薄墙。
// 撞击消去法向速度，轻擦保留沿墙运动；反向行驶可以脱离障碍物。
export function resolvePitContact(car, oldX, oldY, fx) {
  const p = pitLane;
  if (!p) return;
  const { u: u0, v: v0 } = pitLocal(p,oldX,oldY);
  let { u,v } = pitLocal(p,car.x,car.y);
  const reach = p.divider+4;
  if (Math.min(u,u0) > reach || Math.max(u,u0) < -reach ||
      Math.max(v,v0) < p.wall-4 || Math.min(v,v0) > p.front+19) return;
  const ca = Math.cos(car.angle), sa = Math.sin(car.angle);
  const a = Math.abs(ca*p.tx+sa*p.ty), b = Math.abs(sa*p.tx-ca*p.ty);
  const body = chassisFor(car);
  const halfLength = body.halfLength ?? (body.wheelbase*0.5 + 0.97);
  const halfWidth = Math.max(body.frontZ+body.frontW*0.5,body.rearZ+body.rearW*0.5);
  const ru = a*halfLength+b*halfWidth, rv = b*halfLength+a*halfWidth;
  let impact = -1, nu = 0, nv = 0;
  function block(left,right,near,far) {
    left -= ru; right += ru; near -= rv; far += rv;
    if (Math.max(u,u0) <= left || Math.min(u,u0) >= right ||
        Math.max(v,v0) <= near || Math.min(v,v0) >= far) return;
    const dx = u-u0, dy = v-v0;
    const tx = dx ? ((dx>0 ? left : right)-u0)/dx : -Infinity;
    const ty = dy ? ((dy>0 ? near : far)-v0)/dy : -Infinity;
    const t = Math.max(tx,ty);
    if (t>=0) {
      if (t>1 || (tx>ty ? v0+dy*t < near || v0+dy*t > far : u0+dx*t < left || u0+dx*t > right)) return;
    } else if (u<=left || u>=right || v<=near || v>=far) return;
    // 起步转向改变了投影尺寸，按最浅的穿透方向推出。
    const along = t>=0 ? tx>ty : Math.min(u-left,right-u)<Math.min(v-near,far-v);
    if (along) {
      u = u0 < (left+right)/2 ? left-0.001 : right+0.001;
      if (a > impact) { impact = a; nu = u < left ? 1 : -1; nv = 0; }
    } else {
      v = v0 < (near+far)/2 ? near-0.001 : far+0.001;
      if (b > impact) { impact = b; nu = 0; nv = v < near ? 1 : -1; }
    }
  }
  block(-p.divider,p.divider,p.wall-0.25,p.wall+0.25);
  block(-p.half,p.half,p.wall,p.wall+1.96);
  if (Math.max(v,v0)+rv > p.front-0.5) {
    block(-p.half,p.half,p.front+7.25,p.front+14.4);
    for (const bay of p.bays) {
      if (bay.u < Math.min(u,u0)-8 || bay.u > Math.max(u,u0)+8) continue;
      const l = bay.u-p.width/2, r = bay.u+p.width/2;
      if (bay.closed) {
        block(l,r,p.front,p.front+7.3);
        continue;
      }
      block(l-0.38,l+0.48,p.front-0.44,p.front+7.3);
      block(r-0.48,r+0.38,p.front-0.44,p.front+7.3);
      // 两侧工装柜与轮胎架之间为停车净空。
      block(l,l+1.94,p.front+1,p.front+2.35);
      block(r-1.94,r,p.front+1,p.front+2.35);
    }
  }
  // 另一辆车可能把平行于墙的车推入墙内，此时法向车速为零，也要修正位置。
  if (impact<0) return;
  Object.assign(car,pitWorld(p,u,v));
  if (fx?.addContact || car.crash) {
    const nx = nu*p.tx - nv*p.ty*p.side, ny = nu*p.ty + nv*p.tx*p.side;
    const at = pitWorld(p, u+nu*ru, v+nv*rv);
    const hit = contactAt(car, null, at.x, at.y, nx, ny, "concrete");
    fx?.addContact?.(car, null, hit);
    if (car.crash) {
      crashImpulse(car, hit, hit.closing);
      return;
    }
  }
  car.speed *= impact>0.72 ? 0 : 1-impact*impact;
  resetAxleGrip(car);
  car.contactYaw = 0;
  car.slideV = 0;
  car.slipAngle = 0;
}
