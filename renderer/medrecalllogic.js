// Medication recall drill: pure logic (picking meds, the facts to study, a rough offline grader, reading the AI's grade).
(function(root){
const STOP=new Set('about after again also because been before being between could does from have into more most nurse should that their them then there these they this those what when which while with would your client clients patient used use uses make makes help helps given give take taken take medication drug'.split(' '));
const clean=s=>String(s||'').replace(/\s+/g,' ').trim();
const lines=f=>{if(!f)return[];const m=(f.m||[]).map(x=>clean(x.x||x)).filter(Boolean);return m.length?m:(f.g||[]).map(clean).filter(Boolean)};
// The facts shown while studying and used for grading: class, what it does, what to watch for, nursing points.
function facts(m){
  const f=m.f||{};
  return{name:m.name,brands:m.brands||[],cls:clean(m.cls),does:[...lines(f.cls),...lines(f.moa)].slice(0,4),watch:lines(f.se).slice(0,4),nsg:lines(f.nsg).slice(0,4),labs:lines(f.labs).slice(0,3)};
}
const usable=m=>{const x=facts(m);return x.does.length>0};
// Meds missed before come up more often; ones answered well recently come up less.
function pickMeds(meds,n,hist,rng){
  rng=rng||Math.random;hist=hist||{};
  const pool=meds.filter(usable).map(m=>{const h=hist[m.name];let w=1;if(h){w=h.last===0?4:h.last===1?2.5:0.6}return{m,w}});
  const out=[];
  while(out.length<n&&pool.length){
    const tot=pool.reduce((s,p)=>s+p.w,0);let r=rng()*tot,i=0;for(;i<pool.length-1;i++){r-=pool[i].w;if(r<=0)break}
    out.push(pool.splice(i,1)[0].m)}
  return out;
}
const stem=w=>w.slice(0,5);
const toks=s=>[...new Set(clean(s).toLowerCase().split(/[^a-z0-9]+/).filter(w=>w.length>=4&&!STOP.has(w)).map(stem))];
// Rough check with no AI: how many of the key ideas in "class + what it does" appear in the student's words. 2 solid, 1 partly, 0 missed.
function offlineGrade(answer,fx){
  const key=toks([fx.cls,...fx.does].join(' ')),a=new Set(toks(answer));
  const hit=key.filter(k=>a.has(k));
  const score=hit.length>=3||(key.length&&hit.length/key.length>=0.4)?2:hit.length>=1?1:0;
  return{score,got:hit.length?'You mentioned: '+hit.join(', ')+'.':'',missed:score===2?'':'Compare with the facts below: '+[fx.cls,...fx.does.slice(0,2)].filter(Boolean).join(' ')};
}
function parseGrade(text,n){
  const m=/\{[\s\S]*\}/.exec(String(text||''));if(!m)return null;
  let j;try{j=JSON.parse(m[0])}catch(e){return null}
  const r=Array.isArray(j.results)?j.results:null;if(!r)return null;
  const out=new Array(n).fill(null);
  r.forEach(x=>{const i=+x.i;if(Number.isInteger(i)&&i>=0&&i<n){const s=Math.max(0,Math.min(2,Math.round(+x.score)));out[i]={score:isFinite(s)?s:0,got:clean(x.got).slice(0,400),missed:clean(x.missed).slice(0,400)}}});
  return out.every(Boolean)?out:null;
}
function record(hist,name,score){hist=hist||{};const h=hist[name]||{n:0,c:0};h.n++;if(score===2)h.c++;h.last=score;h.t=Date.now();hist[name]=h;return hist}
const api={facts,usable,pickMeds,offlineGrade,parseGrade,record,toks};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.MedRecallLogic=api;
})(typeof window!=='undefined'?window:globalThis);
