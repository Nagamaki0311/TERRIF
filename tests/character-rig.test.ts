import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BODY, CHARACTER_DESIGNS, CHARACTER_DIRECTIONS, CHARACTER_KINDS, characterPose, characterDesign, luggageGeometry, projectJoint } from '../src/character-rig.ts';
import { createWorld, serializeWorld } from '../src/sim.ts';
import { SceneAnimation, type RenderPose } from '../src/scene-animation.ts';
const distance = (a: {x:number;z:number;h:number}, b: {x:number;z:number;h:number}) => Math.hypot(a.x-b.x,a.z-b.z,a.h-b.h);
const pose = (extra: Partial<RenderPose> = {}): RenderPose => ({ direction:'north', motion:'idle', posture:'standing', seconds:0, phase:0, seated:0, transitioning:false,...extra });
test('twenty stable identities use one body and independent four-direction projections', () => {
  const names = new Set<string>();
  const ids = { 働人:['C01','C02','C12','C20'],若人:['C03','C04','C19','C10'],老人:['C05','C06','C15','C16'],休人:['C07','C11','C14','C17'],客人:['C08','C09','C18','C13'] };

  for(const kind of CHARACTER_KINDS) for(let style=0;style<4;style++) {
    const look=characterDesign({kind,appearance:{style,skin:'',hair:'',top:'',bottom:''}});
    assert.equal(look,CHARACTER_DESIGNS[kind][style]);names.add(look.name);assert.equal(look.name.split(' ')[0],ids[kind][style]);
    for(const direction of CHARACTER_DIRECTIONS) {
      const rig=characterPose(pose({direction}));assert.equal(rig.hip.h,BODY.standingHip);
      assert.equal(rig.joints.footL.h,BODY.ankle);assert.equal(rig.joints.footR.h,BODY.ankle);
      for(const joint of Object.values(rig.joints)) assert.ok(Object.values(joint).every(Number.isFinite));
    }
  }
  assert.equal(names.size,20);
  assert.deepEqual(projectJoint({x:1,z:0,h:0}),{x:30,y:13});
  assert.deepEqual(projectJoint({x:0,z:1,h:0}),{x:30,y:-13});
  assert.deepEqual(projectJoint({x:0,z:0,h:1}),{x:0,y:-27});
});
test('all sitting/rising samples retain bone lengths and exact floor and seat supports',()=>{
  for(const direction of CHARACTER_DIRECTIONS) for(let sample=0;sample<=32;sample++) {
    const seated=sample/32,rig=characterPose(pose({direction,seated,transitioning:seated>0&&seated<1}));
    for(const side of ['L','R']) {
      assert.ok(Math.abs(distance(rig.joints['hip'+side],rig.joints['knee'+side])-BODY.thigh)<1e-10);
      assert.ok(Math.abs(distance(rig.joints['knee'+side],rig.joints['foot'+side])-BODY.shin)<1e-10);
      assert.equal(rig.joints['foot'+side].h-.04,0);
    }
    if(seated===1){assert.ok(Math.abs(rig.hip.h-.04-BODY.seat)<1e-12);assert.equal(rig.support.h,.48)}
  }
});
test('gait alternates support and changes actual limbs without stretching bones',()=>{
  for(const direction of CHARACTER_DIRECTIONS) for(let n=0;n<48;n++){
    const rig=characterPose(pose({direction,motion:'walk',seconds:n*Math.PI/216}));
    assert.ok(Math.min(rig.joints.footL.h,rig.joints.footR.h)<=.0400000001);
    for(const side of ['L','R']){
      assert.ok(Math.abs(distance(rig.joints['hip'+side],rig.joints['knee'+side])-BODY.thigh)<1e-9);
      assert.ok(Math.abs(distance(rig.joints['knee'+side],rig.joints['foot'+side])-BODY.shin)<1e-9);
    }
  }
  const a=characterPose(pose({motion:'walk',seconds:Math.PI/18}));
  const b=characterPose(pose({motion:'walk',seconds:Math.PI/18+Math.PI/9}));
  assert.ok(a.joints.footL.h>a.joints.footR.h);assert.ok(b.joints.footR.h>b.joints.footL.h);
});
test('all activities retain identity/contact and provide distinct hand/head gestures',()=>{
  const rest=characterPose(pose());
  for(const motion of ['phone','read','chat','bagadjust','yield','sleep'] as const) for(const direction of CHARACTER_DIRECTIONS){
    const rig=characterPose(pose({motion,direction,seated:1}));
    assert.ok(Math.abs(rig.hip.h-.04-.48)<1e-12);assert.equal(rig.joints.footL.h,.04);
    if(direction==='north') assert.notDeepEqual(motion==='sleep'?rig.joints.head:rig.joints.handL,motion==='sleep'?rest.joints.head:rest.joints.handL);
  }
});
test('render animation and rig calculation never alter model or consume world RNG',()=>{
  const world=createWorld('rig-immutability'),before=serializeWorld(world),animations=new SceneAnimation();
  for(let frame=0;frame<100;frame++) for(const person of world.passengers){const p=animations.update(person,person.state==='walking',1/60,false,false);characterPose(p)}
  assert.equal(serializeWorld(world),before);
  const person=world.passengers[0],p=animations.get(person.id)!;const beforePose=structuredClone(p);
  animations.update(person,false,.3,true,false);assert.deepEqual(p,beforePose);
});

test('all action arms use fixed upper/forearm lengths and floor bags have physical contact',()=>{
  for(const motion of ['idle','walk','sit','stand','phone','read','chat','sleep','bagadjust','yield'] as const) for(const direction of CHARACTER_DIRECTIONS) for(const seated of [0,.25,.5,.75,1]) for(const reaction of [false,true]){
    const rig=characterPose(pose({motion,direction,seated,seconds:.7}),reaction);
    for(const side of ['L','R']){
      assert.ok(Math.abs(distance(rig.joints['shoulder'+side],rig.joints['elbow'+side])-BODY.upperArm)<1e-9, motion+' upper arm');
      assert.ok(Math.abs(distance(rig.joints['elbow'+side],rig.joints['hand'+side])-BODY.forearm)<1e-9, motion+' forearm');
    }
  }
  for(const kind of CHARACTER_KINDS) assert.ok(Math.abs(luggageGeometry(kind).floorBottom)<1e-12);
});

test('semantic and special reactions retain common bones and contacts while changing visible gestures',()=>{
  const cues=['look','surprise','complain','reply','calm','decline','shrug','bag','wake','withdraw','square-off','parry','retreat','stumble','pick-up'] as const;
  const signatures=new Set<string>();
  for(const cue of cues)for(const direction of CHARACTER_DIRECTIONS)for(const seated of [0,.5,1])for(const seconds of [0,.3,.8]){
    const rig=characterPose(pose({direction,seated,seconds,cue}));
    for(const side of ['L','R']){
      assert.ok(Math.abs(distance(rig.joints['shoulder'+side],rig.joints['elbow'+side])-BODY.upperArm)<1e-9,`${cue} upper arm`);
      assert.ok(Math.abs(distance(rig.joints['elbow'+side],rig.joints['hand'+side])-BODY.forearm)<1e-9,`${cue} forearm`);
      assert.equal(rig.joints['foot'+side].h,BODY.ankle);
    }
    if(direction==='north'&&seated===0&&seconds===.3)signatures.add(JSON.stringify([rig.joints.head,rig.joints.handL,rig.joints.handR]));
    if(seated===1)assert.equal(rig.support.h,.48);
  }
  assert.equal(signatures.size,cues.length,'cues have genuinely distinct combined head/hand poses');
});
