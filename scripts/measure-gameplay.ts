import {createWorld,tick,intervene,journeyScore,incidentLevel,serializeWorld,restoreWorld} from '../src/sim.ts';
import {writeFileSync,mkdirSync,readFileSync} from 'node:fs';import{createHash}from'node:crypto';
const codeHash=createHash('sha256').update(readFileSync('src/sim.ts')).digest('hex');
const rows=[];const seeds=['commute-1','commute-2','commute-3'];
for(const seed of seeds)for(const strategy of ['A','B','C','D','E']){
 const w=createWorld(seed);let applied=0,maxCrowd=0,lastEvent=0,longestQuiet=0,previousCount=0;const seen=new Set<string>(),largeTypes=new Set<string>(),latencies:number[]=[],appliedAt=new Map<string,number>();
 while(w.phase!=='finished'){
  const every=strategy==='B'?45:strategy==='D'?3:15;
  if(strategy!=='A'&&w.step%(every*10)===0){
   const hot=[...w.passengers].filter(p=>p.intent!=='exit').sort((a,b)=>b.stress-a.stress)[0];
   const p=strategy==='D'?w.passengers[0]:hot;
   if(p){const tool=strategy==='D'?'spark':strategy==='B'?'guide':strategy==='C'?(p.activity==='chat'?'draft':'spark'):(['guide','spark','draft'] as const)[Math.floor(w.time/15)%3];
    const fieldId=`f${w.nextFieldId}`;
    if(intervene(w,tool,p,p.id).applied){applied++;appliedAt.set(fieldId,w.time);for(const other of w.passengers)if(other.lastSparkAt===w.time)appliedAt.set(`spark-${other.id}-${other.lastSparkAt}`,w.time);}
   }
  }
  tick(w,1);maxCrowd=Math.max(maxCrowd,w.passengers.length);
  const count=w.metrics.troubleCount??0;if(count>previousCount){longestQuiet=Math.max(longestQuiet,w.time-lastEvent);lastEvent=w.time;previousCount=count;}
  for(const e of w.incidents){if(incidentLevel(e)>=4)largeTypes.add(e.type);if(!seen.has(e.id)){seen.add(e.id);if(e.interventionId&&appliedAt.has(e.interventionId))latencies.push(e.time-appliedAt.get(e.interventionId)!);}}
 }
 const result=journeyScore(w);const row={seed,strategy,...result,largeTypes:[...largeTypes],applied,maxCrowd,blocked:w.metrics.blockedSeconds,time:w.time,missed:w.metrics.missed,meanTroubleInterval:w.time/Math.max(1,result.troubles),longestQuiet:Math.max(longestQuiet,w.time-lastEvent),meanCausalLatency:latencies.length?latencies.reduce((a,b)=>a+b,0)/latencies.length:null,causalSamples:latencies.length,roundtrip:!!restoreWorld(serializeWorld(w))};rows.push(row);console.log(JSON.stringify(row));
}
mkdirSync('docs/evidence/gameplay',{recursive:true});writeFileSync('docs/evidence/gameplay/comparison.json',JSON.stringify({codeHash,seeds,strategies:{A:'none',B:'guide every45s to higheststress',C:'contextual spark/draft every15s to higheststress',D:'spark every3s to firstpassenger',E:'rotating3tools every15s higheststress'},rows},null,2));
