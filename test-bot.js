// Matatu Rush balance bot. Usage: node test-bot.js index.html [trip1|career|worst2]
// Runs the in-game bot (botInput) headlessly through whole trips with no rendering.
const fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(process.argv[2],'utf8');
const js=html.slice(html.indexOf('<script>')+8,html.lastIndexOf('</script>'));
const ctx=vm.createContext({console,Math,Date,setInterval,clearInterval});
vm.runInContext(js,ctx,{filename:'game.js'});
const T=ctx.MatatuTest;
const mode=process.argv[3]||'career';
if(mode==='career'){
  for(const seed of [1,2,3]){ const r=T.runCareerTest({seed,trips:10}); console.log('seed',seed,'total',r.total); console.table(r.log); }
}
if(mode==='trip1'){
  const res=[]; for(let s=1;s<=20;s++){ T.seedRng(s); const c=T.newCareer(); const {w,res:rr}=T.runTrip(c); res.push([rr.outcome,Math.round(w.timeLeft),w.stats.you,Math.round(w.cond)]); }
  console.log(res.map(r=>r.join('/')).join('  '));
}
if(mode==='worst2'){ // after a failure: 35% condition, broke, with the upgrades a player would plausibly own by trip n
  for(let n=0;n<9;n++){ const out={}; let tl=0,wins=0; for(let s=1;s<=6;s++){ T.seedRng(s*7+n); const c=T.newCareer(); c.tripNo=n; c.cond=T.TUNE.towMinCond; c.cash=-3000;
    c.lv.engine=Math.min(4,Math.floor(n*0.8)); c.lv.brakes=Math.min(4,Math.floor(n*0.6)); c.lv.susp=Math.min(3,Math.floor(n*0.5));
    const {w,res}=T.runTrip(c); out[res.outcome]=(out[res.outcome]||0)+1; if(res.outcome==='win'){wins++;tl+=w.timeLeft;} }
    console.log('trip',n+1,JSON.stringify(out),'avg time left',wins?Math.round(tl/wins):'-'); }
}
