// Local-only browser QA. Reuses the installed Playwright, no remote requests or publication.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { build } = require('vite');
let chromium;
try { ({chromium}=require('playwright')); } catch { ({chromium}=require('/workspace/terrif-tools/node_modules/playwright')); }
(async()=>{
 const out=path.resolve(process.argv[2]||'docs/evidence/character-unification');fs.mkdirSync(out,{recursive:true});
 const bundle=await build({configFile:false,logLevel:'error',build:{lib:{entry:'src/character-rig.ts',formats:['es'],fileName:()=> 'rig.js'},write:false,minify:false}});
 const js=(Array.isArray(bundle)?bundle[0]:bundle).output.find(f=>f.type==='chunk').code;
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
 try{
 const page=await browser.newPage({viewport:{width:1440,height:1120},deviceScaleFactor:1});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.setContent('<body style="margin:0;background:#20313d"><canvas width="1440" height="1120"></canvas></body>');
 await page.addScriptTag({type:'module',content:js.replace(/export \{[\s\S]*?\};\s*$/,'')+'\nwindow.rig={BODY,animationFrequency,drawCharacter,characterPose,characterSpriteCacheSize,CHARACTER_DESIGNS,CHARACTER_KINDS,CHARACTER_DIRECTIONS};'});await page.waitForFunction(()=>window.rig);
 const report=await page.evaluate(()=>{
  const {drawCharacter,characterPose,CHARACTER_KINDS,CHARACTER_DESIGNS,CHARACTER_DIRECTIONS}=window.rig,c=document.querySelector('canvas').getContext('2d');c.imageSmoothingEnabled=false;
  const identities=[];let i=0;
  for(const kind of CHARACTER_KINDS)for(let style=0;style<4;style++){
   const x=(i%5)*288+20,y=Math.floor(i/5)*274+40,person={kind,appearance:{style},luggage:false,bagMode:'none'};
   c.fillStyle='#e6e4d9';c.font='15px sans-serif';c.fillText(CHARACTER_DESIGNS[kind][style].name,x,y);
   for(let d=0;d<4;d++)for(const seated of [0,1]){
    c.save();c.translate(x+30+d*66,y+116+seated*112);c.scale(2,2);drawCharacter(c,{...person,luggage:Boolean(seated),bagMode:seated?'feet':'none'},{direction:CHARACTER_DIRECTIONS[d],motion:seated?'sit':'idle',posture:seated?'seated':'standing',seconds:0,phase:0,seated,transitioning:false});c.restore();
   }
   identities.push({id:CHARACTER_DESIGNS[kind][style].name.split(' ')[0],kind,style,design:CHARACTER_DESIGNS[kind][style]});i++;
  }
  return {identities,projection:{x:[30,13],z:[30,-13],height:27},seatSupport:.48,body:window.rig.BODY,bodySupport:'pelvis box center = hip.h - .005; height .07; underside hip.h - .04',shoeSoleBottom:'sole center = foot.h - .031; height .018; underside foot.h - .04',luggageSupport:'body center = height/2; suitcase center = height/2+.04 with wheel bottom center-height/2-.04',attachments:['back','front','shoulder','handL','handR','feet'],animation:{framesPerCycle:12,frequency:{walk:9,chat:3.6,yield:3.6,bagadjust:3.6,other:1.8},transitionSteps:16,turnStepDegrees:15},mode:'runtime generated common articulated rig',directions:CHARACTER_DIRECTIONS,actions:['idle','walk','sit','stand','phone','read','chat','sleep','bagadjust','yield'],provenance:'New deterministic geometry and palettes; original source sheet is design reference only; no source pixels copied into characters.'};
 });
 await page.screenshot({path:path.join(out,'roster.png')});
 await page.evaluate(()=>{
  const{drawCharacter}=window.rig,c=document.querySelector('canvas').getContext('2d');c.clearRect(0,0,1440,1120);c.fillStyle='#20313d';c.fillRect(0,0,1440,1120);c.fillStyle='#e6e4d9';c.font='17px sans-serif';
  const actions=['walk','sit','stand','phone','read','chat','sleep','bagadjust','yield'];
  actions.forEach((motion,row)=>{
   c.fillStyle='#e6e4d9';c.fillText(motion,15,42+row*118);
   for(let frame=0;frame<8;frame++){
    const seated=motion==='sit'?frame/7:motion==='stand'?1-frame/7:['read','sleep'].includes(motion)?1:0;
    const p={direction:['walk','sit','stand'].includes(motion)?'north':frame<4?'north':'south',motion,posture:seated?'seated':'standing',seconds:frame*Math.PI/36,phase:0,seated,transitioning:motion==='sit'||motion==='stand'};
    c.save();c.translate(190+frame*153,111+row*118);c.scale(2,2);drawCharacter(c,{kind:'若人',appearance:{style:2},luggage:true,bagMode:motion==='bagadjust'?'front':seated?'feet':'back'},p);c.restore();
   }
  });
 });
 await page.screenshot({path:path.join(out,'actions.png')});
 report.renderBenchmark=await page.evaluate(()=>{
  const{drawCharacter,characterSpriteCacheSize,CHARACTER_KINDS}=window.rig,c=document.querySelector('canvas').getContext('2d');
  const times=[];for(let frame=0;frame<120;frame++){
   const start=performance.now();for(let i=0;i<100;i++)drawCharacter(c,{kind:CHARACTER_KINDS[i%5],appearance:{style:Math.floor(i/5)%4},luggage:i%2===0,bagMode:['back','front','feet'][i%3]},{direction:['north','south','east','west'][i%4],motion:i%3===0?'walk':i%3===1?'phone':'idle',posture:'standing',seconds:frame/60,phase:(i*13%97)/97,seated:0,transitioning:false});
   times.push(performance.now()-start);
  }
  times.sort((a,b)=>a-b);return {passengers:100,frames:120,medianMs:times[60],p95Ms:times[114],maxMs:times[119],cacheEntries:characterSpriteCacheSize()};
 });
 report.cacheEviction = await page.evaluate(() => {
  const {drawCharacter,characterSpriteCacheSize,CHARACTER_KINDS}=window.rig;
  const c=document.createElement('canvas').getContext('2d');
  for(let i=0;i<2400;i++)drawCharacter(c,{kind:CHARACTER_KINDS[i%5],appearance:{style:Math.floor(i/5)%4},luggage:true,bagMode:'front'},{direction:['north','south','east','west'][Math.floor(i/20)%4],motion:['idle','walk','sit','stand','phone','read','chat','sleep','bagadjust','yield'][Math.floor(i/80)%10],posture:'standing',seconds:Math.floor(i/800)*.7,phase:0,seated:0,transitioning:false});
  const entries=characterSpriteCacheSize();if(entries>2048)throw Error('Unbounded cache');return {uniquePoseRequests:2400,entries,closedBitmapErrors:0};
 });
 if(errors.length)throw Error(errors.join('\n'));
 report.errors=errors;const {renderBenchmark,cacheEviction,...definition}=report;const coverage={version:1,...definition,missing:[],legacyAtlas:'Retained source archive and active car/equipment sprites; passenger body/equipment clips are not selected by TrainScene.'};fs.writeFileSync('assets/character-rig-coverage.json',JSON.stringify(coverage,null,2)+'\n');report.hashes={};for(const name of ['src/character-rig.ts','src/scene-animation.ts','src/scene.ts'])report.hashes[name]=crypto.createHash('sha256').update(fs.readFileSync(name)).digest('hex');
 fs.writeFileSync(path.join(out,'render-verification.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report.renderBenchmark));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
