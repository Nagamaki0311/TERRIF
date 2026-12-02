import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {createWorld, tick, intervene, journeyScore, restoreWorld, serializeWorld, type Tool, type Passenger, type World} from '../src/sim.ts';

const seeds = ['commute-1', 'commute-2', 'commute-3', 'evening-holdout-27'];
const policies = ['A', 'B', 'C', 'D', 'E', 'F'] as const;
type Policy = typeof policies[number];
const strategies = {
  A: '無介入', B: '同じ場所候補で誘導のみ', C: '現在行動から介入を選択',
  D: '同じ対象へ話題を連打', E: '4介入を固定順に選択', F: '同じ対象を使い、実際の局所状況と予兆に応じて介入を選択',
};
function choose(w: World, policy: Policy, opportunity: number): {person: Passenger; tool: Tool} | undefined {
  const people=w.passengers.filter(p=>p.intent!=='exit'&&Math.abs(p.z)<=1.59);
  if(!people.length||policy==='A')return;
  const nearby=w.incidents.findLast(e=>e.status==='active'&&e.special?.stage!=='settling'&&
    e.special&&people.some(p=>e.participants.includes(p.id)));
  const ranked = [...people].sort((a,b)=>{
    const priority=(p:Passenger)=>Number(nearby?.participants.includes(p.id))*3+
      Number(p.activity==='chat')*.8+p.sociability+Math.min(p.blockedFor,4)*.3;
    return priority(b)-priority(a);
  });
  const person=policy==='D'?people[0]:ranked[0];
  const fixed:Tool[]=['guide','spark','draft','attention'];
  const context:Tool=person.blockedFor>1.7?'guide':person.activity==='chat'?'attention':person.luggage&&person.bagMode==='back'?'draft':'spark';
  // F observes the same target and opportunity as C/E. The chosen tool
  // depends on which response can still happen near that target.
  const local=people.filter(p=>Math.hypot(p.x-person.x,p.z-person.z)<2.4);
  const quiet=local.filter(p=>!p.goal&&!p.seatId&&p.activity!=='sleep').length;
  const readers=local.filter(p=>!p.goal&&['phone','read'].includes(p.activity)).length;
  const speakers=local.filter(p=>p.activity==='chat').length;
  const distress=w.incidents.findLast(e=>e.status==='active'&&Math.hypot(e.point.x-person.x,e.point.z-person.z)<2.6&&
    ['blocked','bag-touch','front-tight','complaint','noise-request','guided-flow'].includes(e.type));
  const wind=local.filter(p=>!p.seatId&&p.personalSpace>.74).length;
  const standingPlan=nearby?.special?.stage==='omen'&&['migration','faceoff','seat-rush'].includes(nearby.special.kind);
  let stageAware=context;
  if((standingPlan||distress?.type==='blocked'||distress?.type==='guided-flow')&&quiet>=2)stageAware='guide';
  else if(readers>=3&&(speakers>=2||distress?.type==='noise-request'||nearby?.special?.kind==='debate'))stageAware='attention';
  else if(wind>=3&&quiet>=2&&(distress?.type==='bag-touch'||distress?.type==='front-tight'))stageAware='draft';
  else if(speakers<3&&local.filter(p=>p.sociability>.48&&p.activity!=='sleep').length>=3)stageAware='spark';
  else if(quiet>=3)stageAware='guide';
  const tool=policy==='B'?'guide':policy==='D'?'spark':policy==='E'?fixed[opportunity%fixed.length]:policy==='F'?stageAware:context;
  return {person,tool};
}
function run(seed:string, policy:Policy) {
  const w=createWorld(seed);
  const specialEvents=new Map<string,{kind:string;peak:number;intervention?:string;time:number}>();
  let opportunities=0,attempts=0,applied=0,maxCrowd=0,lastVisible=0,quiet=0,visible=0;
  let lastCount=0, peakChecks=0, lastRawCount=0,lastRaw=0,longestRawGap=0, captured=false;
  while(w.phase!=='finished'){
    const interval=policy==='D'?3:20;
    if(w.step%(interval*10)===0){
      const opportunity=opportunities++;
      const action=choose(w,policy,opportunity);
      if(action){attempts++;if(intervene(w,action.tool,action.person,action.person.id).applied)applied++;}
    }
    tick(w,1);
    maxCrowd=Math.max(maxCrowd,w.passengers.length);
    peakChecks=Math.max(peakChecks,w.checks);
    for(const event of w.incidents){
      if(!event.special||event.special.stage==='omen')continue;
      const prior=specialEvents.get(event.id);
      const peak=Math.max(prior?.peak??0,event.countedLevel??0);
      if(prior?.peak===peak)continue;
      specialEvents.set(event.id,{kind:event.special.kind,peak,intervention:event.interventionId,time:event.time});
      if(!captured&&peak===5&&process.env.TERRIF_CAPTURE_DIR){
        captured=true;
        mkdirSync(process.env.TERRIF_CAPTURE_DIR,{recursive:true});
        writeFileSync(`${process.env.TERRIF_CAPTURE_DIR}/${seed}-${policy}-natural-lv5.json`,serializeWorld(w));
      }
    }
    const count=w.metrics.troubleCount??0;
    if(count>lastRawCount){longestRawGap=Math.max(longestRawGap,w.time-lastRaw);lastRaw=w.time;lastRawCount=count;}
    if(count>lastCount&&w.time-lastVisible>=16){
      quiet=Math.max(quiet,w.time-lastVisible);
      visible++;lastVisible=w.time;lastCount=count;
    }
  }
  const result=journeyScore(w);
  return {seed,policy,...result,opportunities,attempts,applied,maxCrowd,peakChecks,
    longestActivityGap16sBinned:Math.max(quiet,w.time-lastVisible),meanActivityInterval16sBinned:w.time/Math.max(visible,1),
    longestRawGap:Math.max(longestRawGap,w.time-lastRaw),meanRawIncidentInterval:w.time/Math.max(result.troubles,1),
    earnedPerApplied:applied?result.interventionScore/applied:0, duration:w.time,remaining:w.passengers.length,
    missed:w.metrics.missed,blockedSeconds:w.metrics.blockedSeconds,saveRoundtrip:!!restoreWorld(serializeWorld(w)),
    specialEvents:[...specialEvents.values()]};
}
const selectedSeed=process.argv[2];
const selectedPolicy=process.argv[3] as Policy|undefined;
const rows=[];
const codeHash=createHash('sha256').update(readFileSync('src/sim.ts')).digest('hex');
for(const seed of selectedSeed?[selectedSeed]:seeds)for(const policy of selectedPolicy?[selectedPolicy]:policies){
  const row=run(seed,policy);rows.push(row);
  console.log(JSON.stringify({...row,specialEvents:row.specialEvents.length}));
}
mkdirSync('docs/evidence/gameplay',{recursive:true});
const label=[selectedSeed,selectedPolicy].filter(Boolean).join('-');
const path=label?`/tmp/terrif-phase2-${label}.json`:'docs/evidence/gameplay/phase2-comparison.json';
writeFileSync(path,JSON.stringify({codeHash,strategies,rows},null,2)+'\n');
