import {test}from'node:test';import assert from'node:assert/strict';
import{createWorld,tick,intervene,journeyScore,incidentLevel,serializeWorld,restoreWorld,type Incident}from'../src/sim.ts';
test('scale requires actual affected people and extent rather than title or stress',()=>{
 const e={participants:['p0'],radius:20,time:0,until:30,observedAt:30}as Incident;assert.equal(incidentLevel(e),1);
 e.affectedIds=Array.from({length:12},(_,i)=>`p${i}`);assert.equal(incidentLevel(e),4);e.observedAt=0;assert.equal(incidentLevel(e),3);e.affectedIds=Array.from({length:24},(_,i)=>`p${i}`);e.observedAt=39;assert.equal(incidentLevel(e),4);e.observedAt=40;assert.equal(incidentLevel(e),5);e.radius=0;assert.equal(incidentLevel(e),3);
});
test('interventions do not directly grant score, repeated fields are rejected and old saves remain readable',()=>{
 const w=createWorld('safe-effects');const raw=serializeWorld(w);assert.ok(restoreWorld(raw));
 const p=w.passengers.find(p=>!p.seatId)!;assert.ok(intervene(w,'draft',p).applied);assert.equal(journeyScore(w).score,0);
 tick(w,1);tick(w,1);tick(w,1);assert.equal(intervene(w,'draft',p).applied,false);
 assert.ok(restoreWorld(serializeWorld(w)));
});
test('new event metadata is validated and cannot contain duplicate identities or nonfinite extent',()=>{
 const w=createWorld('metadata');for(let i=0;i<10;i++)tick(w,1);if(!w.incidents.length)throw Error('fixture produced no events');
 const a=JSON.parse(serializeWorld(w));a.incidents[0].affectedIds=['p0','p0'];assert.equal(restoreWorld(JSON.stringify(a)),null);
 a.incidents[0].affectedIds=['p0'];a.incidents[0].radius='huge';assert.equal(restoreWorld(JSON.stringify(a)),null);
});
test('scoring is monotonic, read-only, and same-event updates are not charged every tick',()=>{
 const w=createWorld('monotonic');let previous=0;
 for(let i=0;i<200;i++){tick(w,1);const score=journeyScore(w);assert.ok(score.score>=previous);previous=score.score;const raw=serializeWorld(w);journeyScore(w);assert.equal(serializeWorld(w),raw);}
 w.paused=true;const before=journeyScore(w);tick(w,1);assert.deepEqual(journeyScore(w),before);
 assert.equal(journeyScore(w).levels.reduce((a,b)=>a+b,0),journeyScore(w).troubles);
});
test('an unrelated field near a bag contact does not claim the event as an intervention result',()=>{
 const w=createWorld('causal-field');w.passengers=w.passengers.slice(0,2);w.seats.forEach(s=>{s.occupantId=null;s.reservedBy=null});
 for(const [i,p]of w.passengers.entries())Object.assign(p,{x:i*.55,z:0,state:'standing',seatId:null,targetSeatId:null,goal:null,path:[],intent:'stand',luggage:true,bagMode:'back',lastIncident:-100,nextDecision:100});
 w.fields.push({id:`f${w.nextFieldId++}`,tool:'guide',x:0,z:0,radius:3,strength:1,startsAt:0,expiresAt:18});
 tick(w,.1);const contact=w.incidents.find(e=>e.type==='bag-touch');assert.ok(contact);assert.equal(contact.interventionId,undefined);
});
test('nonempty saves without a score ledger rebuild coherent retained-history counts once',()=>{
 const w=createWorld('legacy-ledger');for(let i=0;i<50;i++)tick(w,1);
 const old=JSON.parse(serializeWorld(w));for(const key of Object.keys(old.metrics))if(!['stress','crowding','noise','flow','incidents','affected','blockedSeconds','boarded','alighted','missed'].includes(key))delete old.metrics[key];
 for(const e of old.incidents){delete e.earned;delete e.repeatIndex;delete e.countedLevel;}
 const loaded=restoreWorld(JSON.stringify(old));assert.ok(loaded);const result=journeyScore(loaded);assert.equal(result.levels.reduce((a,b)=>a+b,0),result.troubles);assert.ok(result.troubles>0);assert.ok(loaded.scoreHistoryStartsAt!==undefined);
 const second=restoreWorld(serializeWorld(loaded));assert.ok(second);assert.deepEqual(journeyScore(second),result);
});
test('people who actually react to a propagated voice enter the journey affected-person total',()=>{
 const w=createWorld('affected-total');w.passengers=w.passengers.slice(0,3);w.seats.forEach(s=>{s.occupantId=null;s.reservedBy=null});
 for(const [i,p]of w.passengers.entries())Object.assign(p,{x:i*.6,z:0,state:'standing',seatId:null,targetSeatId:null,goal:null,path:[],intent:'stand',activity:'read',patience:.7,nextDecision:100});
 const p=w.passengers[0];w.incidents.push({id:`e${w.nextIncidentId++}`,type:'complaint',title:'声への反応',detail:'検証用の発声',time:0,until:18,point:{x:p.x,z:p.z},participants:[p.id],affectedIds:[p.id],status:'active',parentId:null,sourceRefs:['T338']});w.metrics.incidents++;w.affectedIds=[p.id];
 tick(w,1);assert.ok(w.affectedIds.includes(w.passengers[1].id));assert.ok(w.affectedIds.includes(w.passengers[2].id));assert.equal(w.metrics.affected,w.affectedIds.length);
});
