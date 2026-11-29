// Medication recall drill (opens from the Medications tab): study a few medications, say "ready", then write what each one does from memory.
// Your AI (if you have a key) grades the answers against the app's own medication facts; without one, a rough keyword check is used.
(function(){
const root=()=>document.getElementById('meds');
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const cap=s=>s.charAt(0).toUpperCase()+s.slice(1);
const KEY='nd_medrecall';
const LG=()=>window.MedRecallLogic;
const hist=()=>{try{return JSON.parse(localStorage.getItem(KEY)||'{}')||{}}catch(e){return{}}};
const saveHist=h=>{try{localStorage.setItem(KEY,JSON.stringify(h))}catch(e){}};
const SRCS=[['main','My Main list'],['ppt','Class PowerPoints'],['quiz','Galen quizzes'],['ati','ATI guide'],['all','Any medication']];
let S={src:null,n:5,set:[],answers:[],stage:'setup',res:null,busy:false,ai:true};
function poolSize(v){return(window.medsPool?window.medsPool(v):[]).filter(LG().usable).length}
function setup(){
  if(!S.src)S.src=poolSize('main')>=5?'main':poolSize('ppt')>=5?'ppt':'all';
  const h=hist(),seen=Object.keys(h).length,weak=Object.values(h).filter(x=>x.last===0).length;
  root().innerHTML=`<div class="row2"><button id="mrb">← Medications</button></div><h1 style="margin-top:0">Medication recall drill</h1>
   <p class="sub">I give you a few medications to study. When you say you are ready, I hide them and you write what each one does, from memory. Then you see what you got and what you missed.</p>
   <div class="card"><h2>1. Where should the medications come from?</h2>
   ${SRCS.map(([k,t])=>`<label class="row" style="margin:0 0 6px"><input type="radio" name="ms" value="${k}" ${S.src===k?'checked':''}><div><b>${t}</b> <span class="cnt">${poolSize(k)} medications</span></div></label>`).join('')}</div>
   <div class="card"><h2>2. How many?</h2><div class="big" id="mn">${S.n}</div><input type="range" id="mr" min="1" max="10" value="${S.n}">
   <div class="cnt" style="margin-top:10px">Or drill one specific medication (type a name or brand; this ignores the list and number above):</div><input type="text" id="mone" list="mdl" placeholder="e.g. furosemide or Lasix" value="${esc(S.one||'')}" style="width:100%;margin-top:4px"><datalist id="mdl">${(window.medsPool?window.medsPool('all'):[]).filter(LG().usable).map(m=>`<option value="${esc(cap(m.name))}">`).join('')}</datalist>
   ${seen?`<div class="cnt" style="margin-top:8px">You have drilled ${seen} medication${seen>1?'s':''} so far${weak?`; ${weak} you missed last time come up more often`:''}.</div>`:''}</div>
   <button class="p" style="width:100%" id="mgo">Start</button>`;
  document.getElementById('mrb').onclick=()=>window.medsHome&&window.medsHome();
  root().querySelectorAll('input[name=ms]').forEach(r=>r.onchange=()=>{S.src=r.value});
  document.getElementById('mr').oninput=e=>{S.n=+e.target.value;document.getElementById('mn').textContent=S.n};
  document.getElementById('mone').oninput=e=>{S.one=e.target.value};
  document.getElementById('mgo').onclick=()=>{
    const t=(S.one||'').trim().toLowerCase();
    if(t){const all=(window.medsPool?window.medsPool('all'):[]).filter(LG().usable);const m=all.find(x=>x.name.toLowerCase()===t||x.brands.some(b=>b.toLowerCase()===t))||all.find(x=>x.name.toLowerCase().startsWith(t)||x.brands.some(b=>b.toLowerCase().startsWith(t)));
      if(!m){root().querySelector('#mgo').insertAdjacentHTML('afterend','<div class="cnt" style="margin-top:8px">I could not find that medication. Pick one from the suggestions as you type.</div>');return}
      startRound([m]);return}
    const pool=(window.medsPool?window.medsPool(S.src):[]);const set=LG().pickMeds(pool,S.n,hist());
    if(set.length<1){root().querySelector('#mgo').insertAdjacentHTML('afterend','<div class="cnt" style="margin-top:8px">Not enough medications in that list. Pick another list or choose some on the Main tab.</div>');return}
    startRound(set)};
}
function startRound(set){S.set=set;S.answers=set.map(()=>'');S.res=null;S.stage='study';study()}
const li=a=>a.length?`<ul>${a.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:'';
function card(m){const f=LG().facts(m);
  return `<div class="card mrcard"><div class="mrh"><b>${esc(cap(m.name))}</b>${f.brands.length?` <span class="b">(${esc(f.brands.join(', '))})</span>`:''}</div>
   <div class="mrk">Class</div><div>${esc(f.cls)}</div>
   <div class="mrk">What it does</div>${li(f.does)}
   ${f.watch.length?`<div class="mrk">Watch for</div>${li(f.watch)}`:''}${f.nsg.length?`<div class="mrk">Nursing points</div>${li(f.nsg)}`:''}</div>`}
function study(){
  root().innerHTML=`<div class="row2"><button id="mrb">← Quit</button></div><h1 style="margin-top:0">Study ${S.set.length===1?'this medication':'these '+S.set.length+' medications'}</h1>
   <p class="sub">Take your time. When you feel ready, tap the button. The notes will be hidden and you will write what ${S.set.length===1?'it does':'each medication does'}.</p>
   ${S.set.map(card).join('')}<button class="p" style="width:100%" id="mrdy">I’m ready: hide the notes</button>`;
  document.getElementById('mrb').onclick=setup;document.getElementById('mrdy').onclick=()=>{S.stage='recall';recall()};window.scrollTo&&document.getElementById('pane-meds').scrollTo(0,0)}
function recall(){
  root().innerHTML=`<div class="row2"><button id="mrb">← Quit</button></div><h1 style="margin-top:0">Now recall</h1>
   <p class="sub">For each medication, write what it does: its class or what it is used for, and anything important a nurse watches for. Short and in your own words is fine.</p>
   ${S.set.map((m,i)=>`<div class="card"><div class="mrh"><b>${i+1}. ${esc(cap(m.name))}</b>${m.brands.length?` <span class="b">(${esc(m.brands.join(', '))})</span>`:''}</div>
     <textarea class="mra" data-i="${i}" rows="3" placeholder="What does ${esc(cap(m.name))} do?">${esc(S.answers[i]||'')}</textarea></div>`).join('')}
   <div class="cnt" id="mrst" style="margin-bottom:8px"></div><button class="p" style="width:100%" id="mrchk">Check my answers</button><button style="width:100%;margin-top:8px" id="mrpk">Peek at the notes again</button>`;
  root().querySelectorAll('.mra').forEach(t=>t.oninput=()=>{S.answers[+t.dataset.i]=t.value});
  document.getElementById('mrb').onclick=setup;document.getElementById('mrpk').onclick=()=>{S.stage='study';study()};
  document.getElementById('mrchk').onclick=check}
async function check(){
  if(S.busy)return;S.busy=true;const b=document.getElementById('mrchk'),st=document.getElementById('mrst');b.disabled=true;st.textContent='Checking your answers…';
  const items=S.set.map((m,i)=>{const f=LG().facts(m);return{name:m.name,cls:f.cls,does:f.does.join(' '),watch:f.watch.join('; '),nsg:f.nsg.join('; '),answer:S.answers[i]||''}});
  let res=null,ai=false;
  try{if(window.api&&window.api.gradeMeds){const r=await window.api.gradeMeds({items});if(r&&r.ok){res=r.results;ai=true}}}catch(e){}
  if(!res)res=items.map((x,i)=>LG().offlineGrade(x.answer,LG().facts(S.set[i])));
  S.res=res;S.ai=ai;let h=hist();S.set.forEach((m,i)=>{h=LG().record(h,m.name,res[i].score)});saveHist(h);
  S.busy=false;S.stage='results';results()}
const LAB=['Missed','Partly','Got it'],CLS=['bad','mid','ok'];
function results(){
  const tot=S.res.reduce((s,r)=>s+r.score,0),max=S.set.length*2,missed=S.set.filter((m,i)=>S.res[i].score<2);
  root().innerHTML=`<h1 style="margin-top:0">Your recall</h1>
   <p class="sub">${S.set.length>1?`<b>${S.res.filter(r=>r.score===2).length} of ${S.set.length}</b> solid (${tot} of ${max} points).`:''}${S.ai?'':' <span class="cnt">The AI was not available, so this was a rough keyword check. Read the notes below to judge for yourself.</span>'}</p>
   ${S.set.map((m,i)=>{const r=S.res[i];return `<div class="card mrres ${CLS[r.score]}"><div class="mrh"><b>${esc(cap(m.name))}</b> <span class="mrbadge ${CLS[r.score]}">${LAB[r.score]}</span></div>
     <div class="mrk">What you wrote</div><div class="mrmine">${S.answers[i]?esc(S.answers[i]):'<i>(nothing)</i>'}</div>
     ${r.got?`<div class="mrk">You got</div><div>${esc(r.got)}</div>`:''}${r.missed?`<div class="mrk">You missed</div><div>${esc(r.missed)}</div>`:''}
     <details style="margin-top:8px"><summary>Show the notes for ${esc(cap(m.name))}</summary>${card(m).replace('card mrcard','mrnotes')}</details></div>`}).join('')}
   ${missed.length?`<button class="p" style="width:100%" id="mrag">Drill the ${missed.length} I missed again</button>`:''}
   <button style="width:100%;margin-top:8px" id="mrnew">New set of medications</button><button style="width:100%;margin-top:8px" id="mrbk">Back to Medications</button>`;
  const ag=document.getElementById('mrag');if(ag)ag.onclick=()=>startRound(missed);
  document.getElementById('mrnew').onclick=setup;document.getElementById('mrbk').onclick=()=>window.medsHome&&window.medsHome()}
window.medRecall={open:()=>{S.stage='setup';setup()}};
})();
