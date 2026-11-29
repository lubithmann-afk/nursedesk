const fs=require('fs'),path=require('path'),os=require('os');
const {parsePptx}=require('../lib/pptx');const {parsePdf}=require('../lib/pdf');const {Index}=require('../lib/search');const ai=require('../lib/ai');
(async()=>{
const out=fs.mkdtempSync(path.join(os.tmpdir(),'nd-'));
const slides=await parsePptx(fs.readFileSync(path.join(__dirname,'sample.pptx')),out,fs);
console.assert(slides.length===2,'2 slides');console.assert(slides[0].title==='Warfarin (Coumadin)','title');
console.assert(slides[0].text.length===4,'paras '+slides[0].text.length);console.assert(/INR/.test(slides[0].notes.join()),'notes');
const ix=new Index();ix.build(slides.map(s=>({id:s.n,deck:'Sample',n:s.n,title:s.title,body:s.text.join('\n')+'\n'+s.notes.join(' ')})));
const r=ix.search('what is the antidote for warfarin');console.assert(r[0].n===1,'search top');
console.assert(ix.search('chest tube bubbling')[0].n===2,'search 2');
// PDF import: one library page per PDF page, searchable alongside slides
const pg=await parsePdf(fs.readFileSync(path.join(__dirname,'sample.pdf')));
console.assert(pg.length===2,'2 pdf pages '+pg.length);console.assert(pg[0].title==='Heparin monitoring','pdf title '+pg[0].title);
console.assert(/protamine sulfate/.test(pg[0].text.join(' ')),'pdf text spacing');
const ix2=new Index();ix2.build(pg.map(s=>({id:s.n,deck:'Guide',n:s.n,unit:'page',title:s.title,body:s.text.join('\n')})));
console.assert(ix2.search('digoxin therapeutic level')[0].n===2&&ix2.search('digoxin')[0].unit==='page','pdf search');
// mocked API: first turn asks for search_library, second answers
let calls=0;global.fetch=async(u,o)=>{calls++;const b=JSON.parse(o.body);
 const tools=b.tools.map(t=>t.name);console.assert(tools.includes('search_library')&&tools.includes('web_search'),'tools');
 console.assert(b.tools.find(t=>t.name==='web_search').allowed_domains.includes('ncsbn.org'),'domains');
 const body=calls===1?{stop_reason:'tool_use',content:[{type:'tool_use',id:'t1',name:'search_library',input:{query:'warfarin antidote'}}]}:{stop_reason:'end_turn',content:[{type:'text',text:'Vitamin K [Sample, slide 1]'}]};
 if(calls===2){const tr=b.messages[b.messages.length-1].content[0];console.assert(/slide 1/.test(tr.content),'tool result has slide')}
 return{ok:true,json:async()=>body}};
const res=await ai.ask([{role:'user',content:'antidote for warfarin?'}],{key:'k',domains:ai.DEFAULT_DOMAINS,searchSlides:q=>ix.search(q,5),allowWeb:true});
console.assert(/Vitamin K/.test(res.text),'ai text');// No approval: the web tool is not even offered, the AI is told to ask first, and the ask-token is turned into a flag.
let c2=0;global.fetch=async(u,o)=>{c2++;const b=JSON.parse(o.body);
 console.assert(!b.tools.some(t=>t.name==='web_search'),'web_search must NOT be offered without approval');
 console.assert(/My own thoughts \(not from your materials/.test(b.system)&&/never search the web or imply you did/i.test(b.system)&&/\[\[ASK_WEB\]\]/.test(b.system),'prompt tells it to ask first');
 return{ok:true,json:async()=>({stop_reason:'end_turn',content:[{type:'text',text:'Your library does not cover this. Want me to check trusted sites?\n[[ASK_WEB]]'}]})}};
const r2=await ai.ask([{role:'user',content:'something not in the library'}],{key:'k',domains:ai.DEFAULT_DOMAINS,searchSlides:()=>[]});
console.assert(r2.askWeb===true&&!/ASK_WEB/.test(r2.text)&&r2.usedWeb===false,'ask flag set, token stripped');
// Approved: web tool offered, and the prompt demands a source and URL for every web fact.
global.fetch=async(u,o)=>{const b=JSON.parse(o.body);
 console.assert(b.tools.some(t=>t.name==='web_search'),'web_search offered once approved');
 console.assert(/full URL/.test(b.system)&&/APPROVED/.test(b.system),'approved prompt requires sources');
 return{ok:true,json:async()=>({stop_reason:'end_turn',content:[{type:'text',text:'ok'}]})}};
const r3=await ai.ask([{role:'user',content:'yes'}],{key:'k',domains:ai.DEFAULT_DOMAINS,searchSlides:()=>[],allowWeb:true});
console.assert(r3.askWeb===false,'no ask flag when approved');
console.log('approval tests ran');
// Medications data: every medication points at real library text or real questions, and every excerpt resolves.
const MD=JSON.parse(fs.readFileSync(path.join(__dirname,'..','data','meds.js'),'utf8').replace(/^window\.MEDS=/,'').replace(/;$/,''));
const QD=JSON.parse(fs.readFileSync(path.join(__dirname,'..','data','questions.js'),'utf8').replace(/^window\.QD=/,'').replace(/;$/,''));
const qids=new Set(QD.bank.map(q=>q.id));
console.assert(MD.meds.length>200,'many medications '+MD.meds.length);
const FK=['cls','moa','adm','se','labs','nsg'];
console.assert(MD.meds.every(m=>FK.every(k=>m.f[k]&&m.f[k].g.length>0)),'every medication has all six sections filled');
console.assert(MD.meds.every(m=>FK.every(k=>m.f[k].m.every(x=>MD.units[x.u]&&MD.units[x.u].l[x.i]!==undefined&&MD.units[x.u].l[x.i].trim().startsWith(x.x.slice(0,20))||MD.units[x.u].l[x.i].includes(x.x.slice(0,20))))),'every cited line is a real line of its slide or page');
const dg=MD.meds.find(m=>m.name==='digoxin');
console.assert(dg.f.labs.m.some(x=>/0\.5-2 ng/.test(x.x))||dg.f.labs.g.some(x=>/0\.5-2/.test(x)),'digoxin level present');
console.assert(MD.meds.every(m=>m.q.every(id=>qids.has(id))),'every question link resolves');
console.assert(MD.cats.flatMap(c=>c.c.flatMap(x=>x.m)).length===MD.meds.length,'every medication is in a category');
console.assert(MD.meds.every(m=>Array.isArray(m.ap)&&typeof m.s==='boolean'),'every medication carries its source flags');
{const ex=MD.meds.filter(m=>!(m.s||m.q.length||m.a));
console.assert(ex.length>=150&&ex.every(m=>!Object.values(m.f).some(f=>f.m.length)&&Object.values(m.f).every(f=>f.g.length>0)),'extra (Misc) medications have a general reference in all six sections and no cited lines');
const pat=/\b\d+(\.\d+)?\s?(mg|mcg|mL|units?|IU)\b/i;
console.assert(!ex.some(m=>Object.values(m.f).some(f=>f.g.some(x=>pat.test(x)))),'extra medications contain no doses');
console.assert(ex.some(m=>m.name==='apixaban'&&/andexanet/.test(m.f.nsg.g.join(' '))&&!/aPTT/.test(m.f.labs.g.join(' ')&&'')),'apixaban has its own antidote text');
console.assert(/hypoglycemia|low blood sugar/i.test(ex.find(m=>m.name==='glipizide').f.se.g.join(' '))&&!/lactic/i.test(ex.find(m=>m.name==='glipizide').f.se.g.join(' ')),'glipizide has sulfonylurea risks, not metformin ones');}
console.assert(MD.meds.every(m=>!m.f.cls.m.concat(m.f.moa.m,m.f.adm.m,m.f.se.m,m.f.labs.m,m.f.nsg.m).some(x=>/^ati-/.test(x.u))||m.a),'ATI lines only on medications flagged as in the ATI guide');
console.log('medication data checks ran:',MD.meds.length,'medications');
// Saved web notes: store rules, the SAVE block (honoured only after web approval), cited pages with quotes, and reuse by search.
const {Notes,CATEGORIES}=require('../lib/notes');
const nf=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'nd-notes-')),'n.json');const store=new Notes(nf);
console.assert(store.add({title:'x',summary:'y',sources:[]})===null,'no source -> not saved');
console.assert(store.add({title:'x',summary:'y',sources:[{url:'http://insecure.example'}]})===null,'http source not accepted');
const sv=store.add({title:'Heparin aPTT goal',category:'pharmacology & labs',summary:'Goal is 1.5 to 2.5 times control.',question:'aPTT goal for heparin?',sources:[{title:'Mayo Clinic',url:'https://www.mayoclinic.org/heparin',quote:'aPTT 60-80 seconds'}]});
console.assert(sv&&sv.isNew&&sv.note.category==='Pharmacology & Labs','saved with normalised category');
console.assert(store.add({title:'heparin  APTT goal!',summary:'newer text',sources:[{title:'NIH',url:'https://www.nih.gov/h'}]}).isNew===false&&store.list().length===1&&store.list()[0].sources.length===2,'same topic merges sources');
console.assert(new Notes(nf).list().length===1,'persists to disk');
const ix3=new Index();ix3.build(store.toDocs());const nh=ix3.search('heparin aPTT goal')[0];
console.assert(nh&&nh.unit==='note'&&/mayoclinic\.org/.test(nh.body),'saved note is searchable and carries its source');
const blk='\n[[SAVE]]{"title":"Heparin aPTT goal","category":"Pharmacology & Labs","summary":"Goal is 1.5 to 2.5 times control."}[[/SAVE]]';
global.fetch=async(u,o)=>({ok:true,json:async()=>({stop_reason:'end_turn',content:[{type:'text',text:'From the web (you approved this search): goal is 1.5-2.5x control.'+blk,citations:[{type:'web_search_result_location',url:'https://www.mayoclinic.org/heparin',title:'Heparin - Mayo Clinic',cited_text:'aPTT 60-80 seconds'}]},{type:'web_search_tool_result',content:[{url:'https://www.mayoclinic.org/heparin',title:'Heparin - Mayo Clinic'},{url:'https://example.org/unused',title:'Unused result'}]}]})});
const w1=await ai.ask([{role:'user',content:'q'}],{key:'k',domains:ai.DEFAULT_DOMAINS,searchSlides:()=>[],allowWeb:true,categories:CATEGORIES});
console.assert(w1.save&&w1.save.title==='Heparin aPTT goal'&&!/SAVE/.test(w1.text),'save block parsed and hidden');
console.assert(w1.sources.length===1&&w1.sources[0].quote==='aPTT 60-80 seconds','cited page and its quote are kept (not every search result)');
const w2=await ai.ask([{role:'user',content:'q'}],{key:'k',domains:ai.DEFAULT_DOMAINS,searchSlides:()=>[],allowWeb:false,categories:CATEGORIES});
console.assert(w2.save===null&&!/SAVE/.test(w2.text),'without approval a save block is ignored and hidden');
let pr='';global.fetch=async(u,o)=>{pr=JSON.parse(o.body).system;return{ok:true,json:async()=>({stop_reason:'end_turn',content:[{type:'text',text:'ok'}]})}};
await ai.ask([{role:'user',content:'q'}],{key:'k',domains:ai.DEFAULT_DOMAINS,searchSlides:()=>[],allowWeb:true,categories:CATEGORIES});
console.assert(/\[\[SAVE\]\]/.test(pr)&&/Cardiovascular/.test(pr)&&/ONLY facts that came from the web pages you cited/.test(pr),'approved prompt asks for a sourced save block with the category list');
let tr='';let n3=0;global.fetch=async(u,o)=>{n3++;const b=JSON.parse(o.body);if(n3===2)tr=b.messages[b.messages.length-1].content[0].content;return{ok:true,json:async()=>n3===1?{stop_reason:'tool_use',content:[{type:'tool_use',id:'t',name:'search_library',input:{query:'heparin aptt'}}]}:{stop_reason:'end_turn',content:[{type:'text',text:'ok'}]}}};
await ai.ask([{role:'user',content:'q'}],{key:'k',domains:ai.DEFAULT_DOMAINS,searchSlides:q=>ix3.search(q,3),allowWeb:false,categories:CATEGORIES});
console.assert(/Saved web note: Heparin aPTT goal/.test(tr)&&/Source: Mayo Clinic/.test(tr),'AI sees saved notes first, labelled, with the original source');
// Citations alone (no raw search-result block) still count as a web answer and still carry their pages.
global.fetch=async()=>({ok:true,json:async()=>({stop_reason:'end_turn',content:[{type:'text',text:'x'+blk,citations:[{type:'web_search_result_location',url:'https://www.cdc.gov/p',title:'CDC page',cited_text:'quote'}]}]})});
const w3=await ai.ask([{role:'user',content:'q'}],{key:'k',domains:ai.DEFAULT_DOMAINS,searchSlides:()=>[],allowWeb:true,categories:CATEGORIES});
console.assert(w3.usedWeb===true&&w3.sources.length===1&&w3.save,'cited pages alone count as web use');
console.log('saved web notes tests ran');
// Game mode rules: 15 climbing questions, safe havens, walk-away, lifelines, categories.
const GL=require('../renderer/gamelogic.js');
const QDg=JSON.parse(fs.readFileSync(path.join(__dirname,'..','data','questions.js'),'utf8').replace(/^window\.QD=/,'').replace(/;$/,''));
const MDg=JSON.parse(fs.readFileSync(path.join(__dirname,'..','data','meds.js'),'utf8').replace(/^window\.MEDS=/,'').replace(/;$/,''));
let seed=11;const grng=()=>(seed=(seed*1664525+1013904223)%4294967296)/4294967296;
const gcats=GL.categories(QDg,MDg);
console.assert(gcats.length>30&&['Test topics','Practice tests','Weekly quizzes','Medication categories'].every(g=>gcats.some(c=>c.group===g)),'menu has test and medication categories');
console.assert(gcats.every(c=>c.own.length>0&&c.own.every(GL.playable)),'every category only offers single-answer four-option questions');
const g1=GL.buildGame(gcats[0].own,[],{},grng,15);
console.assert(g1.length===15&&new Set(g1.map(x=>x.id)).size===15,'15 different questions');
console.assert(g1.every(x=>x.opts.length===4&&x.correct>=0&&x.correct<4),'four shuffled options with a valid correct index');
const orig=new Map(QDg.bank.map(b=>[b.id,b]));
console.assert(g1.every(x=>{const b=orig.get(x.id);return x.opts[x.correct]===b.o[b.a]}),'shuffling keeps the right answer right');
const avg=a=>a.reduce((s,x)=>s+x.q.length+x.opts.join('').length,0)/a.length;
console.assert(avg(g1.slice(-5))>avg(g1.slice(0,5)),'later questions are harder');
const smallCat=gcats.find(c=>c.group==='Medication categories'&&c.own.length<15);
const g2=GL.buildGame(smallCat.own,smallCat.fill,{},grng,15);
console.assert(g2.length===15&&g2.filter(x=>!x.filler).length===smallCat.own.length,'a small category is topped up to 15 and own questions are all used');
console.assert(GL.payoutWrong(3)===0&&GL.payoutWrong(4)===0&&GL.payoutWrong(5)===1000&&GL.payoutWrong(9)===1000&&GL.payoutWrong(10)===32000&&GL.payoutWrong(14)===32000,'safe havens at $1,000 and $32,000');
console.assert(GL.payoutWalk(0)===0&&GL.payoutWalk(6)===2000&&GL.LADDER[14]===1000000,'walk-away pays the last answered rung');
const hid=new Set(GL.fifty(2,new Set(),grng));console.assert(hid.size===2&&!hid.has(2),'50:50 removes two wrong answers');
const au=GL.audience(2,3,hid,grng);console.assert(au.reduce((a,b)=>a+b)===100&&[...hid].every(i=>au[i]===0),'audience adds to 100 and ignores removed answers');
const fr=GL.friend(1,0,new Set(),grng);console.assert(fr.pick>=0&&fr.pick<4,'friend picks an answer');
console.log('game mode tests ran');
// Challenge-mode coach: the first call must not reveal the answer; the second gets the key, rationale and the student's reasoning.
const {coach,buildPrompt}=require('../lib/coach');
const cq={question:'A client reports chest pain. What should the nurse do first?',options:['Obtain an ECG','Give aspirin','Call the family','Document'],chosen:[0],correct:[1],rationale:'SECRET-RATIONALE'};
const p1=buildPrompt({...cq,stage:'prompt'});
console.assert(!/SECRET-RATIONALE|Correct answer|CORRECT|INCORRECT/.test(p1.messages[0].content),'coach prompt stage never contains the answer key or rationale');
console.assert(/Do NOT say or hint/.test(p1.messages[0].content)&&/Safety first/.test(p1.system),'prompt stage forbids hints and the coach is safety-first');
const p2=buildPrompt({...cq,stage:'feedback',explanation:'ECG first to look for ST changes'});
console.assert(/SECRET-RATIONALE/.test(p2.messages[0].content)&&/INCORRECT/.test(p2.messages[0].content)&&/ECG first/.test(p2.messages[0].content),'feedback stage has the key, result, rationale and the student explanation');
console.assert(/CORRECT/.test(buildPrompt({...cq,stage:'feedback',chosen:[1]}).messages[0].content.match(/student was \w+/)[0]),'a correct pick is reported as correct');
console.assert(buildPrompt({stage:'feedback',question:'q',options:['a','b'],chosen:[9],correct:[-1,5]}).messages[0].content.includes('(nothing)'),'out-of-range choices are ignored');
let cb=null;global.fetch=async(u,o)=>{cb={h:o.headers,b:JSON.parse(o.body)};return{ok:true,json:async()=>({content:[{type:'text',text:'  Why that choice?  '}]})}};
const ct=await coach({...cq,stage:'prompt'},{key:'k-test'});
console.assert(ct==='Why that choice?'&&cb.h['x-api-key']==='k-test'&&!cb.b.tools&&cb.b.max_tokens<=500,'coach makes one plain call with no tools');
let nk='';try{await coach({...cq,stage:'prompt'},{key:''})}catch(e){nk=String(e.message)}console.assert(/No API key/.test(nk),'coach needs a key');
const allc=GL.categories(QDg,MDg,{all:true});
const coreN=QDg.bank.filter(q=>!q.x).length,xq=QDg.bank.filter(q=>q.x);
console.assert(allc[0].own.length===coreN&&allc[0].own.some(q=>Array.isArray(q.a)),'challenge categories include select-all questions');
// outside (non-Galen) study sets: flagged, labelled, kept out of every mixed list, and in their own group
console.assert(xq.length>=240&&xq.every(q=>QDg.src[q.s].startsWith('Not Galen')&&QDg.top[q.t]==='Other study sets (not Galen)'),'outside sets are flagged, labelled "Not Galen" and in their own topic');
console.assert(QDg.bank.filter(q=>!q.x).every(q=>!QDg.src[q.s].startsWith('Not Galen')),'no Galen question is labelled Not Galen');
console.assert(allc.filter(c=>c.key!=='xs').every(c=>c.own.every(q=>!q.x)),'outside questions are not in any Galen category');
console.assert(allc.some(c=>c.key==='xs'&&c.own.length===xq.length&&c.group==='Other study sets (not Galen)'),'outside questions have their own group');
console.assert(xq.every(q=>q.o.length===4&&q.o.every(o=>o.length>1)&&new Set(q.o).size===4&&q.a>=0&&q.a<4&&q.r.includes('Not from Galen')),'outside questions have four distinct options, a valid key and a not-Galen note');
{const TL=require('../renderer/tutorlogic.js');const w=TL.weakSpots(QDg,{a:Object.fromEntries(xq.slice(0,6).map(q=>[q.id,{n:3,c:0,l:0,t:1}]))});
 console.assert(!w.all.some(t=>t.name==='Other study sets (not Galen)')&&w.answered===0,'Tutor weak spots ignore outside sets');
 console.assert(TL.questionsFor(QDg,{query:'priority nursing action client',limit:200}).every(q=>!q.x),'Tutor picks never use outside sets');}
const fp=buildPrompt({...cq,stage:'followup',explanation:'ECG first',coachFeedback:'Good start.',history:[{role:'user',content:'why not B?'},{role:'assistant',content:'Because...'}],ask:'what about C?',correct:[0],rationale:'SECRET-RATIONALE'});
console.assert(fp.messages[0].role==='user'&&fp.messages.every((m,i)=>i===0||m.role!==fp.messages[i-1].role)&&fp.messages[fp.messages.length-1].role==='user','follow-up turns alternate user/assistant and end with the student');
console.assert(/SECRET-RATIONALE/.test(fp.messages[0].content)&&/what about C\?/.test(fp.messages[fp.messages.length-1].content)&&fp.messages.some(m=>m.role==='assistant'&&/Good start/.test(m.content)),'follow-up includes the key, the coach feedback and the new question');
console.assert(!/SECRET/.test(buildPrompt({...cq,stage:'bogus',rationale:'SECRET'}).messages[0].content),'an unknown stage is treated as the first prompt: no rationale');
const dq=(i,ok)=>({question:'Q'+i+' text',options:['a','b','c'],chosen:[0],correct:[ok?0:1],ok,reasoning:'I thought '+i,guessed:false,coach:'fb'+i,topic:'Cardio'});
const d1=buildPrompt({stage:'debrief',items:[dq(1,true),dq(2,false)]});
console.assert(d1.messages.length===1&&d1.messages[0].role==='user'&&/1 of 2 correct/.test(d1.messages[0].content)&&/PATTERNS/.test(d1.messages[0].content)&&/Student's reasoning: "I thought 2"/.test(d1.messages[0].content)&&/INCORRECT/.test(d1.messages[0].content),'debrief sees every question, the keys and the student reasoning, and asks for patterns');
const d2=buildPrompt({stage:'debrief',items:[dq(1,false)],history:[{role:'assistant',content:'Debrief text'}],ask:'what should I fix first?'});
console.assert(d2.messages.every((m,i)=>i===0||m.role!==d2.messages[i-1].role)&&d2.messages[d2.messages.length-1].role==='user'&&d2.messages[d2.messages.length-1].content==='what should I fix first?'&&d2.messages.some(m=>m.role==='assistant'&&/Debrief text/.test(m.content))&&!/PATTERNS/.test(d2.messages[0].content),'debrief chat alternates turns and ends with the student question');
console.assert(buildPrompt({stage:'debrief',items:Array.from({length:40},(_,i)=>dq(i,true))}).messages[0].content.split('--- Question').length-1===25,'debrief caps at 25 questions');
console.log('challenge coach tests ran');
// Glossary: unique terms, valid categories, and every class-material entry cites a real line in a bundled deck.
const GLD=JSON.parse(fs.readFileSync(path.join(__dirname,'..','data','glossary.js'),'utf8').replace(/^window\.GLOSSARY=/,'').replace(/;$/,''));
console.assert(GLD.terms.length>600&&new Set(GLD.terms.map(x=>x.t.toLowerCase())).size===GLD.terms.length,'many glossary terms, none duplicated');
console.assert(GLD.terms.every(x=>x.d&&x.d.length>=3&&GLD.cats.includes(x.c)),'every term has a definition and a valid category');
const gnorm=s=>String(s).replace(/’/g,"'").replace(/\u00a0/g,' ').replace(/\s+/g,' ').trim();
const gdecks=new Map();for(const f of fs.readdirSync(path.join(__dirname,'..','data','seed'))){const d=JSON.parse(fs.readFileSync(path.join(__dirname,'..','data','seed',f,'deck.json'),'utf8'));if(d.kind!=='questions')gdecks.set(d.id,d)}
const gmat=GLD.terms.filter(x=>x.m);
console.assert(gmat.length>50&&gmat.every(x=>{const d=gdecks.get(x.m.d);const sl=d&&d.slides.find(s=>s.n===x.m.n);return sl&&sl.text.some(l=>gnorm(l).includes(gnorm(x.m.l).slice(0,60)))}),'every class-material glossary entry cites a real slide or page line');
console.assert(gmat.every(x=>{const d=gdecks.get(x.m.d);const sl=d.slides.find(s=>s.n===x.m.n);const blob=gnorm(sl.text.join(' ')).toLowerCase();return gnorm(x.d).toLowerCase().replace(/[.)]+$/,'').split(' ').slice(0,4).every(w=>blob.includes(w.replace(/[.,;]/g,'')))}),'class-material definitions come from the cited slide text');
console.assert(['Aphasia','-itis','Hemiplegia','Goodell sign'].every(k=>GLD.terms.some(x=>x.t.toLowerCase()===k.toLowerCase())),'key terms and word parts are present');
console.log('glossary tests ran:',GLD.terms.length,'terms,',gmat.length,'from class materials');
// Built-in AI (optional): off until the disclaimer is accepted; installs from downloads; labels every answer; offline fallback quotes materials.
{const LC=require('../lib/local'),JZ=require('jszip'),os=require('os');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nd-local-'));
const zip=new JZ();zip.file('llama-server.exe','x');zip.file('ggml.dll','y');const zbuf=await zip.generateAsync({type:'nodebuffer'});
const calls2=[];const stream=b=>({ok:true,status:200,headers:{get:()=>String(b.length)},body:(async function*(){yield b})()});
const fake=async(u,o)=>{calls2.push(String(u));
 if(/releases\?per_page/.test(u))return{ok:true,json:async()=>([{tag_name:'b2',assets:[]},{tag_name:'b1',assets:[{name:'llama-b1-bin-win-cpu-x64.zip',browser_download_url:'https://x/engine.zip'},{name:'other.zip',browser_download_url:'https://x/o.zip'}]}])};
 if(/engine\.zip/.test(u))return stream(zbuf);if(/\.gguf/.test(u))return stream(Buffer.from('model'));
 if(/\/health/.test(u))return{ok:true,json:async()=>({})};
 if(/chat\/completions/.test(u)){const b=JSON.parse(o.body);fake.last=b;return{ok:true,json:async()=>({choices:[{message:{content:' Probably X. '}}]})}}
 return{ok:false,status:404,json:async()=>({})}};
const sp=()=>({on(){},kill(){}});
const L=LC.create({dir,fetchFn:fake,platform:'win32',spawnFn:sp});
console.assert(L.state().enabled===false&&L.state().installed===false,'built-in AI is off by default');
let e1='';try{L.setEnabled(true,false)}catch(e){e1=e.message}console.assert(/disclaimer/.test(e1),'cannot switch on without accepting the disclaimer');
const prog=[];await L.install(s=>prog.push(s));
console.assert(L.state().installed&&fs.existsSync(path.join(dir,'bin','llama-server.exe'))&&calls2.some(u=>/\.gguf/.test(u)),'engine and model download and unpack');
L.setEnabled(true,true);console.assert(L.state().enabled,'switched on after accepting');
const ans=await L.chat([{role:'user',content:'What is digoxin toxicity?'}],[{deck:'Unit 8',unit:'slide',n:36,title:'Lanoxin',body:'x\nVisual halos'}]);
console.assert(ans.startsWith(LC.LABEL)&&/Probably X\./.test(ans),'every built-in answer is labelled as its own thoughts');
const um=fake.last.messages;console.assert(um[0].role==='system'&&/Unit 8, slide 36/.test(um[um.length-1].content)&&/digoxin toxicity/.test(um[um.length-1].content),'question and excerpts reach the model');
const off=LC.offlineText('q',[{deck:'Unit 8',unit:'slide',n:36,title:'Lanoxin',body:'x\nVisual halos'}]);console.assert(/word-for-word/.test(off)&&/Unit 8, slide 36/.test(off),'offline fallback quotes the library with citations');
console.assert(/nothing in your library/.test(LC.offlineText('q',[])),'offline fallback says when nothing matched');
console.assert(LC.create({dir:fs.mkdtempSync(path.join(os.tmpdir(),'nd-l2-')),fetchFn:fake,platform:'linux'}).state().supported===false,'only supported on Windows');
const bad=async()=>{throw Object.assign(new TypeError('fetch failed'),{cause:{code:'ENOTFOUND'}})};
let ne='';try{await LC.create({dir:fs.mkdtempSync(path.join(os.tmpdir(),'nd-l3-')),fetchFn:bad,netFetch:bad,platform:'win32'}).install()}catch(e){ne=e.message}
console.assert(/api\.github\.com/.test(ne)&&/ENOTFOUND/.test(ne),'network failures name the site and the cause, not just "fetch failed"');
const gp=path.join(os.tmpdir(),'m.gguf'),fb=Buffer.alloc(60*1048576);fb.write('GGUF');fs.writeFileSync(gp,fb);
const L4=LC.create({dir:fs.mkdtempSync(path.join(os.tmpdir(),'nd-l4-')),fetchFn:fake,platform:'win32'});L4.importModel(gp);
const before=calls2.length;await L4.install();console.assert(L4.state().installed&&!calls2.slice(before).some(u=>/\.gguf/.test(u)),'an imported model is used and not downloaded again');
fs.writeFileSync(gp,Buffer.alloc(60*1048576));let ie='';try{L4.importModel(gp)}catch(e){ie=e.message}console.assert(/not a .gguf/.test(ie),'a non-gguf file is rejected');
fs.writeFileSync(gp,Buffer.from('GGUFxx'));ie='';try{L4.importModel(gp)}catch(e){ie=e.message}console.assert(/too small/.test(ie),'a tiny file is rejected');fs.rmSync(gp);
L.remove();console.assert(!L.state().installed&&!L.state().enabled,'delete removes the download and switches off');
console.log('built-in AI tests ran');}
// Key check + usage tracking
{const {Usage}=require('../lib/usage'),os2=require('os');const U2=new Usage(path.join(fs.mkdtempSync(path.join(os2.tmpdir(),'nd-u-')),'u.json'));
const nowd=new Date('2026-11-19T12:00:00Z');
U2.add({input_tokens:1000,output_tokens:200},nowd);U2.add({input_tokens:500,output_tokens:100,cache_read_input_tokens:50},nowd);
let sm=U2.summary(nowd);console.assert(sm.month.in===1550&&sm.month.out===300&&sm.month.calls===2&&sm.all.calls===2,'usage adds tokens exactly');
console.assert(sm.monthCost===null&&sm.remaining===null,'no dollar figures until the student enters prices');
U2.setPrices(3,15);U2.setCredit(10,nowd);sm=U2.summary(nowd);const exp=(1550*3+300*15)/1e6;
console.assert(Math.abs(sm.monthCost-exp)<1e-9&&Math.abs(sm.remaining-(10-0))<1e-9,'cost is tokens x entered price; remaining counts spending after the credit was set');
U2.add({input_tokens:1000000,output_tokens:0},new Date('2026-12-02T00:00:00Z'));sm=U2.summary(new Date('2026-12-02T00:00:00Z'));
console.assert(sm.month.in===1000000&&sm.all.in===1001550&&Math.abs(sm.remaining-7)<1e-9,'months roll over and credit left drops by later spending');
const AIK=require('../lib/ai');const mk=(st,body,h)=>async()=>({ok:st<300,status:st,json:async()=>body,headers:{get:n=>(h||{})[n]||null}});
console.assert((await AIK.checkKey('k',mk(200,{usage:{input_tokens:8,output_tokens:1}},{'anthropic-ratelimit-requests-remaining':'49','anthropic-ratelimit-requests-limit':'50'}))).limits.requestsRemaining==='49','valid key reports its rate limits');
console.assert((await AIK.checkKey('k',mk(401,{error:{message:'invalid x-api-key'}}))).status==='rejected','401 means rejected');
console.assert((await AIK.checkKey('k',mk(400,{error:{message:'Your credit balance is too low to access the Anthropic API.'}}))).status==='no_credit','low credit is detected');
console.assert((await AIK.checkKey('k',mk(429,{error:{message:'rate'}}))).status==='rate_limited','429 is rate limited');
console.assert((await AIK.checkKey('k',async()=>{throw new Error('net')})).status==='offline'&&(await AIK.checkKey('')).status==='none','offline and no-key cases');
let got=null;AIK.setUsageHook(u=>{got=u});const sf=global.fetch;global.fetch=async()=>({ok:true,status:200,json:async()=>({content:[{type:'text',text:'x'}],usage:{input_tokens:7,output_tokens:3}})});
await AIK.complete({key:'k',system:'s',messages:[{role:'user',content:'q'}]});global.fetch=sf;AIK.setUsageHook(null);
console.assert(got&&got.input_tokens===7&&got.output_tokens===3,'real requests report their token usage to the tracker');
{const T=AIK.trimCut;
console.assert(T('You did well. **Strong:** good elimination.\n\n**Gap:')==='You did well. **Strong:** good elimination.','a dangling heading is removed');
console.assert(T('First point is long enough to count here. Second point is cut off mid')==='First point is long enough to count here. …','a half sentence is dropped and marked');
console.assert(T('Complete sentence.')==='Complete sentence.'&&!/…/.test(T('**Bold** done.')),'complete text is untouched');
let n=0;const sf2=global.fetch;global.fetch=async(u,o)=>{n++;const b=JSON.parse(o.body);return{ok:true,status:200,json:async()=>n===1?{stop_reason:'max_tokens',content:[{type:'text',text:'Cut **Gap:'}],usage:{}}:{stop_reason:'end_turn',content:[{type:'text',text:'Full answer, '+b.max_tokens+'.'}],usage:{}}}};
const rr=await AIK.complete({key:'k',system:'s',messages:[{role:'user',content:'q'}],maxTokens:500});global.fetch=sf2;
console.assert(n===2&&/Full answer, 1500\./.test(rr),'a reply that hit the limit is retried once with more room');}
console.log('key status tests ran');}
// Abbreviation hints: dictionary and matcher
{const AB=require('../renderer/abbr.js');
console.assert(Object.keys(AB.ABBR).length>250&&Object.values(AB.ABBR).every(v=>v&&v.length>3),'abbreviation list is large and every entry has a meaning');
const sp=AB.split('Check BP and SpO2, give IV PRN. Not PIVOT or CBCs or iv.');
const hit=sp.filter(p=>p.t==='abbr').map(p=>p.x);
console.assert(JSON.stringify(hit)===JSON.stringify(['BP','SpO2','IV','PRN','CBCs']),'matches whole abbreviations (and simple plurals) only, case-sensitive: '+hit);
console.assert(AB.split('x I&O y')[1].m==='Intake and output'&&AB.split('(MI)')[1].x==='MI'&&AB.split('AIDS')[0].x==='AIDS','handles symbols, brackets and whole words');
console.assert(AB.split('plain words only').length===1,'plain text is left alone');
console.log('abbreviation tests ran');}
// Assist highlighter: marks key words in the question text only, never changes the text
{const AS=require('../renderer/assist.js');AS.setMeds(['heparin','ibuprofen']);AS.setTerms(['meningitis']);
const q='A client 2 days post-op reports sudden chest pain and a BP of 90/60 mmHg & bacterial meningitis <b>. Which action should the nurse take FIRST? The client takes heparin.';
const sp=AS.split(q,{});const by=k=>sp.filter(p=>p.k===k).map(p=>p.x);
console.assert(sp.map(p=>p.x).join('')===q,'highlighting never changes the question text');
console.assert(by('a').includes('FIRST')&&by('c').includes('sudden')&&by('d').includes('heparin')&&by('b').includes('chest pain')&&by('b').includes('90/60 mmHg')&&by('b').includes('meningitis')&&by('b').some(x=>/2 days/.test(x)),'finds what is asked, red flags, medications, findings and numbers');
const h=AS.html(q,{});console.assert(!/<b>/.test(h)&&/&lt;b&gt;/.test(h)&&/&amp;/.test(h)&&(h.match(/<mark /g)||[]).length>=6,'output is escaped HTML with marks');
console.assert(AS.split('Which of the following is true?',{}).every(p=>!p.k),'plain generic stems get no highlights');
console.assert(AS.split('Give it NOT at bedtime',{})[1].k==='a','the word NOT is flagged');
console.log('assist tests ran');}
// FDA label lookups (data/fda.js): short, cited, dose-free excerpts
{const FD=JSON.parse(fs.readFileSync(path.join(__dirname,'..','data','fda.js'),'utf8').replace(/^window\.FDA=/,'').replace(/;$/,''));
const names=new Set(JSON.parse(fs.readFileSync(path.join(__dirname,'..','data','meds.js'),'utf8').replace(/^window\.MEDS=/,'').replace(/;$/,'')).meds.map(m=>m.name));
console.assert(Object.keys(FD).length>350&&Object.keys(FD).every(n=>names.has(n)),'FDA lookups exist for most medications and only for known ones');
console.assert(Object.values(FD).every(v=>/^[0-9a-f-]{36}$/.test(v.meta.set)&&v.meta.t),'every lookup carries the label id so it can be cited and opened');
const dose=/\b\d+(?:[.,]\d+)?\s?(?:mg|mcg|mL|units?|IU|mEq|mmol)\b/i,ex=Object.values(FD).flatMap(v=>['cls','moa','adm','se','labs','nsg'].flatMap(k=>v[k]||[]));
console.assert(!ex.some(x=>dose.test(x))&&ex.every(x=>x.length<=420),'FDA excerpts contain no doses and are short');
console.assert(!ex.some(x=>/\[\s*see|\(\s*\d+\.\d+\s*\)/i.test(x)),'cross-references like [see Warnings (5.1)] were removed');
console.assert(FD.warfarin.box&&/bleed/i.test(FD.warfarin.box)&&/INR/.test((FD.warfarin.labs||[]).join(' ')),'warfarin: boxed warning about bleeding and INR monitoring');
console.assert(!FD['St. John\'s wort']&&!FD['influenza vaccine'],'supplements and vaccines have no FDA drug label entry');
console.log('FDA lookup tests ran:',Object.keys(FD).length,'medications');}
// Drug-specific plain-language text (tools/meds/core.py): each medication page describes only that drug
{const MM=JSON.parse(fs.readFileSync(path.join(__dirname,'..','data','meds.js'),'utf8').replace(/^window\.MEDS=/,'').replace(/;$/,'')).meds;
const grp=new Set(['statins','corticosteroids','HIV antiretrovirals','salicylates','parenteral nutrition','chemotherapeutic agents','multivitamin']);
const own=MM.filter(m=>!grp.has(m.name));
const FK2=['cls','moa','adm','se','labs','nsg'];
console.assert(own.length>450&&own.every(m=>FK2.every(k=>m.f[k].g.length>0)),'every individual drug has text in all six sections');
console.assert(MM.every(m=>FK2.every(k=>!m.f[k].c)),'no medication still carries borrowed whole-class text');
const dose=/\b\d+(?:\.\d+)?\s?(?:mg|mcg|mL|units?|IU|mEq|mmol)\b(?!\/)/i;
console.assert(!own.some(m=>FK2.some(k=>m.f[k].g.some(x=>dose.test(x)&&!/mg\/dL|mcg\/mL|ng\/mL|mEq\/L/.test(x)))),'plain-language text contains no doses (lab targets are allowed)');
const wf=MM.find(m=>m.name==='warfarin');
console.assert(/vitamin K/i.test(wf.f.nsg.g.join(' '))&&/INR/.test(wf.f.labs.g.join(' '))&&!/aPTT/.test(wf.f.labs.g.join(' ')),'warfarin text is about warfarin (INR, vitamin K), not heparin (aPTT)');
const cd=MM.find(m=>m.name==='codeine');console.assert(!/meperidine|methadone|fentanyl/i.test(FK2.map(k=>cd.f[k].g.join(' ')).join(' ')),'codeine page does not describe other opioids');
console.log('plain-language drug text tests ran:',own.length,'drugs');}
// Class-slide questions are word for word from the decks: the stem and every option must appear in the same slide; no duplicate options; none written by the app
{const QQ=JSON.parse(fs.readFileSync(path.join(__dirname,'..','data','questions.js'),'utf8').replace(/^window\.QD=/,'').replace(/;$/,''));
const nkk=s=>String(s).toLowerCase().replace(/[’‘]/g,"'").replace(/[^a-z0-9]/g,'');
const slidesAll=[];for(const f of fs.readdirSync(path.join(__dirname,'..','data','seed'))){const d=JSON.parse(fs.readFileSync(path.join(__dirname,'..','data','seed',f,'deck.json'),'utf8'));if(d.kind!=='questions')d.slides.forEach(s=>slidesAll.push(nkk(s.text.join(' '))))}
const cls=QQ.bank.filter(q=>/^Class slides/.test(QQ.src[q.s]));
const missing=cls.filter(q=>{const st=nkk(q.q.replace(/\s*\[In this app[^\]]*\]/,''));const sl=slidesAll.find(s=>s.includes(st.slice(0,80)));return !sl||!q.o.every(o=>sl.includes(nkk(o.replace(/^[“"]|[”"]$/g,''))))});
console.assert(cls.length>=60&&missing.length===0,'every class-slide question and each of its options appears word for word on its slide: '+missing.map(q=>q.id));
console.assert(QQ.bank.every(q=>new Set(q.o).size===q.o.length||q.id===371||q.id===498),'no question repeats an option (371 and 498 repeat in the source file itself)');
console.assert(![241,243,244,245].some(id=>QQ.bank.some(q=>q.id===id)),'questions that were not on any slide were removed');
console.log('class-slide wording tests ran:',cls.length,'questions');}
// Tutor tab logic: weak spots, practice picks, trusted links, citations, the rules the tutor always gets
{const TL=require('../renderer/tutorlogic.js');
const QT=JSON.parse(fs.readFileSync(path.join(__dirname,'..','data','questions.js'),'utf8').replace(/^window\.QD=/,'').replace(/;$/,''));
const t0=QT.bank.filter(q=>q.t===0).slice(0,4),t1=QT.bank.filter(q=>q.t===1).slice(0,4),a={};
t0.forEach((q,i)=>a[q.id]={n:1,c:i===0?1:0,l:i===0?1:0,t:1});t1.forEach(q=>a[q.id]={n:1,c:1,l:1,t:1});
const W=TL.weakSpots(QT,{a,mr:[{id:t0[1].id,t:1}]});
console.assert(W.weak.length===1&&W.weak[0].i===0&&Math.round(W.weak[0].pct)===25&&W.weak[0].wrong===3&&W.weak[0].mr===1,'weak spot found from answers: topic with 1 of 4 right, 3 still wrong, 1 marked as rushed');
console.assert(W.rest.some(x=>x.i===1)&&W.untried.length>5&&W.answered===8,'strong and untried topics are kept apart');
console.assert(TL.weakSpots(QT,{a:{}}).weak.length===0&&TL.weakSpots(QT,null).answered===0,'no data means no weak spots');
const qs=TL.questionsFor(QT,{topic:0,missed:W.weak[0].missed,limit:6});
console.assert(qs.length===6&&W.weak[0].missed.every((id,i)=>qs[i].id===id),'practice picks start with the missed questions');
const kq=TL.questionsFor(QT,{query:'lithium toxicity',limit:5});console.assert(kq.length>0&&kq.every(q=>/lithium|toxic/i.test(q.q+q.o.join(' ')+(q.r||''))),'keyword practice picks mention the topic');
const L=TL.trustedLinks('heart failure & edema');console.assert(L.length===6&&L.every(l=>/^https:\/\//.test(l.url))&&L[0].url.includes(encodeURIComponent('heart failure & edema')),'trusted links are https and encode the topic');
const dk=[{id:'d8',name:'Unit 8 - Cardiac'},{id:'ati',name:'ATI Comprehensive Predictor Study Guide'}];
console.assert(TL.resolveCitation('Unit 8 - Cardiac','slide',36,dk).deckId==='d8'&&TL.resolveCitation('ATI Comprehensive Predictor Study Guide','page',87,dk).n===87&&TL.resolveCitation('Made Up Deck','slide',1,dk)===null,'citations link to real decks and unknown decks stay plain text');
const lp=TL.lessonPrompt({topic:'Heart failure',pct:25,missed:[QT.bank[0]]});
console.assert(/NCLEX-RN style/.test(lp)&&/\[Deck name, slide N\]/.test(lp)&&/ONE short check question/.test(lp)&&/25%/.test(lp)&&/Correct:/.test(lp),'lesson prompt: class first, cited, exam thinking, one check question, and the missed questions');
console.assert(/Outside your class materials:/.test(TL.TUTOR_RULES)&&/Never invent doses/.test(TL.TUTOR_RULES)&&/Do not write web addresses/.test(TL.TUTOR_RULES)&&/not sure/.test(TL.TUTOR_RULES),'tutor rules forbid guessing, invented doses and made-up links');
console.log('tutor tests ran');}
console.log('all tests ran; calls',calls,'| top hit:',r[0].title);
})();
{const RF=require('../renderer/ratfmt.js');
 const h=RF.fmt('Weekly quiz key (one answer):\n• Medication reconciliation\n(This answer is keyed in the original quiz source.)\n\nStudy notes from your master guide (not official Galen rationales):\n• “Medication reconciliation” – Prevents omissions\n\nNot correct:\n• “Providing a list” – Useful but less safety-critical\n\nConflicting answer: the same question in X gives a different answer: "Y".');
 console.assert(/rh-key/.test(h)&&/rh-notes/.test(h)&&/rh-bad/.test(h)&&/rw-conf/.test(h)&&/class="rs"/.test(h)&&/rb-bad/.test(h),'rationale sections get their own styles');
 console.assert(!/<script/.test(RF.fmt('<script>alert(1)</script>'))&&RF.fmt('<b>')==='<div class="rp">&lt;b&gt;</div>','rationale formatter escapes HTML');
 console.log('rationale format tests ran')}
{const MU=require('../renderer/music.js');
 console.assert(MU.CHORDS.length===4&&MU.CHORDS.every(c=>c.length>=4&&c.every(m=>m>=36&&m<=72)),'music chords are low, warm voicings');
 console.assert(Math.abs(MU.ns(69)-440)<1e-9&&Math.abs(MU.ns(60)-261.63)<0.01,'music note frequencies');
 console.assert(MU.BELLS.every(m=>[0,2,4,7,9].includes(m%12)),'bell notes stay in the C major pentatonic scale');
 console.assert(MU.clampVol(5)===1&&MU.clampVol(-1)===0&&MU.clampVol('x')===0.3,'music volume is clamped');
 console.assert(MU.MOON.bars.length===4&&MU.MOON.bars.every(b=>b.rh.length===3&&b.bass.length===2),'Moonlight figure: four bars of triplet groups over octave basses');
 console.assert(MU.MOON.bars[0].rh.join()==='56,61,64'&&MU.MOON.bars[0].bass.join()==='37,49','Moonlight bar 1 is G#-C#-E over C# octaves');
 console.assert(MU.MODES.join()==='pad,moon,files','music modes');
 console.log('music tests ran')}

{const RF=require('../renderer/ratfmt.js');
 const h=RF.aiBlocks('<b>Graves disease overview</b>\n\nYour library covers this.\n- <b>What it is:</b> hyperthyroidism [Unit 9 Endocrine, slide 11].\n- <b>Labs:</b> T3, T4\n\n<b>Your question:</b> my own explanation, not from a source.');
 console.assert(/class="aiah">Graves disease overview/.test(h)&&/class="aiab"><span class="aial">What it is:/.test(h)&&/class="aiac">\[Unit 9 Endocrine, slide 11\]/.test(h)&&/class="aiaw">my own explanation/.test(h)&&/class="aiap"><span class="aial">Your question:/.test(h),'AI answers get headline, label, citation and warning styles');
 console.assert(RF.aiBlocks('Short answer here.')==='<div class="aiap">Short answer here.</div>','a plain first sentence is not turned into a headline');
 console.log('AI answer format tests ran')}
{const sd=path.join(__dirname,'..','data','seed');const qdk=fs.readdirSync(sd).filter(x=>x.startsWith('questions-')).map(x=>JSON.parse(fs.readFileSync(path.join(sd,x,'deck.json'),'utf8')));
 const total=qdk.reduce((s,d)=>s+d.slides.length,0),galen=JSON.parse(fs.readFileSync(path.join(__dirname,'..','data','questions.js'),'utf8').replace(/^window\.QD=/,'').replace(/;$/,'')).bank.filter(q=>!q.x).length;
 console.assert(qdk.length>=30&&qdk.every(d=>d.kind==='questions'&&d.slides.every(s=>/^Question: /.test(s.text[0])&&s.text.some(l=>/^Correct answers?: /.test(l)))),'question decks in the Library have the question, options and answer');
 console.assert(total===galen,'every Galen question is in a Library question deck');
 console.assert(!qdk.some(d=>/Not Galen/.test(d.name)),'outside sets are not in the Library');
 console.log('library question deck tests ran')}
{const HL=require('../renderer/hintlogic.js');
 const q={q:'Which client should the nurse see first?',o:['Client alpha','Client bravo','Client charlie','Client delta'],a:2,r:'SECRET-RATIONALE charlie is unstable'};
 const m=HL.buildMessages(q,[2,0,1,3],[{role:'user',content:'What is this asking?'}]);
 const all=JSON.stringify(m)+HL.HINT_RULES;
 console.assert(m.length===1&&/Student: What is this asking/.test(m[0].content)&&/A\. Client charlie/.test(m[0].content),'hint context lists the options in the shown order');
 console.assert(!/SECRET-RATIONALE|Keyed|correct answer/i.test(JSON.stringify(m)),'hint context never contains the key or rationale');
 console.assert(/Never say or imply which option is correct/.test(HL.HINT_RULES),'hint rules forbid revealing the answer');
 console.assert(HL.leaks('The correct answer is C.')&&HL.leaks('Option B is correct')&&HL.leaks('I would choose D')&&HL.leaks('C is the correct choice'),'answer-giving replies are caught');
 console.assert(!HL.leaks('Think about ABCs: which client has an airway or breathing problem?')&&!HL.leaks('Look at option B and ask what changed in the client.'),'coaching replies pass');
 console.log('hint tests ran')}
{const LG=require('../renderer/medrecalllogic.js');const MR=require('../lib/medrecall.js');
 const MD=JSON.parse(fs.readFileSync(path.join(__dirname,'..','data','meds.js'),'utf8').replace(/^window\.MEDS=/,'').replace(/;$/,''));
 const ok=MD.meds.filter(LG.usable);console.assert(ok.length>300,'most medications have facts to drill');
 const set=LG.pickMeds(ok,5,{});console.assert(set.length===5&&new Set(set.map(m=>m.name)).size===5,'a drill picks 5 different medications');
 const ms=ok[0];const hist={};hist[ms.name]={n:2,c:0,last:0};let hits=0;for(let i=0;i<300;i++)if(LG.pickMeds(ok,5,hist).some(m=>m.name===ms.name))hits++;
 console.assert(hits>300*5/ok.length*2,'medications missed last time are picked more often');
 const f=LG.facts(MD.meds.find(m=>m.name==='fosinopril'));
 console.assert(/ACE/i.test(f.cls+f.does.join(' '))&&f.watch.length>0,'study facts for fosinopril');
 console.assert(LG.offlineGrade('It is an ACE inhibitor that lowers blood pressure and helps heart failure',f).score===2,'offline grader accepts a good answer');
 console.assert(LG.offlineGrade('an antibiotic for ear infections',f).score===0&&LG.offlineGrade('',f).score===0,'offline grader marks wrong or blank answers as missed');
 console.assert(JSON.stringify(LG.parseGrade('Sure! {"results":[{"i":0,"score":2,"got":"class","missed":""},{"i":1,"score":9,"got":"","missed":"use"}]}',2).map(x=>x.score))==='[2,2]','AI grades are read and clamped to 0-2');
 console.assert(LG.parseGrade('not json',2)===null&&LG.parseGrade('{"results":[{"i":0,"score":1}]}',2)===null,'a bad or incomplete AI grade falls back');
 const b=MR.build({items:[{name:'x',cls:'c',does:'d',watch:'w',nsg:'n',answer:'mine'}]});
 console.assert(b.n===1&&/Student wrote: mine/.test(b.messages[0].content)&&/JSON only/.test(b.system)&&!/dose/i.test(b.messages[0].content),'grader prompt has the reference and the student answer');
 let called=null;MR.grade({items:[{name:'x',answer:'a'}]},{key:'k',complete:async o=>{called=o;return '{"results":[{"i":0,"score":1,"got":"g","missed":"m"}]}'}}).then(r=>{console.assert(r[0].score===1&&called.maxTokens>=1000,'grade() returns parsed results')});
 console.log('med recall tests ran')}
{const U=require('../lib/updater.js');const EV=require('events');const os=require('os');
 const au=new EV.EventEmitter();const states=[];const lf=path.join(os.tmpdir(),'nd-upd-test-'+process.pid+'.log');const log=U.makeLogger(lf);
 const st=U.configure(au,{setUpd:s=>states.push(s),log,logFile:lf});
 console.assert(au.disableDifferentialDownload===true&&au.autoDownload===false&&au.logger===log,'updater: full downloads, manual download, logging on');
 au.emit('checking-for-update');au.emit('update-available',{version:'9.9.9'});au.emit('download-progress',{percent:41.6});
 console.assert(states.at(-1).state==='downloading'&&states.at(-1).percent===42,'updater reports progress');
 au.downloadUpdate=async()=>{throw new Error('sha512 checksum mismatch')};
 U.download(au,st,{setUpd:s=>states.push(s),log,logFile:lf}).then(()=>{const e=states.at(-1);
   console.assert(e.state==='error'&&e.phase==='download'&&/checksum/.test(e.message)&&e.log===lf,'a failed download says which step failed and where the log is');
   console.assert(/checksum mismatch/.test(fs.readFileSync(lf,'utf8')),'a failed download is written to the log');
   const order=[];const app={removeAllListeners:n=>order.push('rm:'+n)};
   au.quitAndInstall=(a,b)=>order.push('install:'+a+','+b+',auto='+au.autoInstallOnAppQuit);
   U.installNow(au,{app,windows:()=>[{destroy:()=>order.push('win')}],stopLocal:()=>order.push('stop'),setUpd:s=>states.push(s),log,logFile:lf});
   setImmediate(()=>{console.assert(order.join('|')==='stop|rm:window-all-closed|win|install:false,true,auto=false','install: stop the built-in AI, close windows, then hand over to the installer once');
     au.quitAndInstall=()=>{throw new Error('EPERM')};U.installNow(au,{app,windows:()=>[],setUpd:s=>states.push(s),log,logFile:lf});
     setImmediate(()=>{console.assert(states.at(-1).phase==='install'&&/EPERM/.test(states.at(-1).message),'an install failure is reported');try{fs.unlinkSync(lf)}catch(e){}console.log('updater tests ran')})})});
}
