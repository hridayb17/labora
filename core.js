// Labora core — state, navigation, Notebook (localStorage), XP, drag helper.
// Version shown in the footer so a live check can confirm which build is deployed.
window.LABORA_VERSION = '2.1.2';
// Contract for modules: each module exposes Labora.renderXxx() called from Labora.init().
// Modules may use: Labora.state, Labora.save(), Labora.addXP(n), Labora.saveNote(title, body),
// Labora.toast(msg), Labora.el(html) -> element, Labora.makeDraggable(el, data), Labora.dropZone(el, onDrop).
(function(){
const KEY='labora-v1';
const def={xp:0,mode:'beginner',notes:[],projects:[],profile:{name:'',program:'Molecular Biology & Genetics',university:'University of Guelph',interests:''},events:[],progress:{},updatedAt:0};
let state; try{state=JSON.parse(localStorage.getItem(KEY))||def}catch(e){state=def}
state={...def,...state};
// Sanitise loaded state: a corrupt/old localStorage must never produce
// string XP ("0"+15), non-array lists, or a non-object profile.
if(typeof state.xp!=='number'||!isFinite(state.xp)||state.xp<0)state.xp=0;
if(!Array.isArray(state.notes))state.notes=[];
if(!Array.isArray(state.projects))state.projects=[];
if(!Array.isArray(state.events))state.events=[];
if(!state.profile||typeof state.profile!=='object'||Array.isArray(state.profile))state.profile={};
if(!state.progress||typeof state.progress!=='object'||Array.isArray(state.progress))state.progress={};
if(typeof state.mode!=='string')state.mode='beginner';
function save(){state.updatedAt=Date.now();try{localStorage.setItem(KEY,JSON.stringify(state));}catch(e){/* storage full or blocked (e.g. private mode): keep working in memory and never let a save crash init or a click */} renderXP(); if(window.LaboraAuth&&typeof LaboraAuth.scheduleSync==='function')LaboraAuth.scheduleSync();}
// Replace local state with the server copy after login (server wins on
// conflict — see auth.js / README). Re-renders everything that reads state.
function applyServerState(data){const clean={...def,...data};if(window.LaboraAuth)LaboraAuth._applying=true;Object.keys(state).forEach(k=>delete state[k]);Object.assign(state,clean);save();if(window.LaboraAuth)LaboraAuth._applying=false;renderXP();if(window.LaboraWork)LaboraWork.render();if(window.Labora&&Labora.renderCalendar)Labora.renderCalendar();if(window.LaboraCourses&&window.LaboraCourses.refreshFromServer)window.LaboraCourses.refreshFromServer().catch(()=>{});}
var toastTimer=null;
function toast(m){const t=document.getElementById('toast');if(!t)return;t.textContent=m;t.style.display='block';if(toastTimer)clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.style.display='none',2600);}
function renderXP(){const el=document.getElementById('xp-badge');if(el)el.textContent=`${state.xp} XP · Level ${1+Math.floor(state.xp/100)}`;}
function addXP(n){state.xp+=n;save();toast(`+${n} XP`);}
function newNoteId(){return 'note-'+Date.now().toString(36)+'-'+Math.floor(Math.random()*1e6).toString(36);}
// Notebook 2.0 note shape (see work.js). saveNote keeps the old
// (title, body, courseId) call shape every existing caller uses, and
// fills in the v2 fields so programmatic saves (instruments, games,
// experiments, exam reports) are searchable, timestamped and keep a
// revision history like hand-written notes. opts: {kind, tags, template}
function saveNote(title,body,courseId,opts){opts=opts||{};var now=new Date().toISOString();
 var note={id:newNoteId(),title:title,body:body,bodyText:String(body||''),bodyHtml:escHtml(body||'').replace(/\n/g,'<br>'),date:now,createdAt:now,updatedAt:now,courseId:courseId||'',tags:Array.isArray(opts.tags)?opts.tags.slice(0,20):[],kind:opts.kind||'general',template:opts.template||'',history:[],attachments:[]};
 state.notes.unshift(note);save();toast('Saved to Notebook');if(window.LaboraWork)LaboraWork.render();return note;}
function el(html){const d=document.createElement('div');d.innerHTML=html.trim();return d.firstElementChild;}
function show(sec,sub){document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));const s=document.getElementById('sec-'+sec);if(s)s.classList.add('active');window.scrollTo(0,0);
 // Navigating closes the mobile drawer (desktop sidebar is unaffected).
 document.body.classList.remove('nav-open');
 var nt=document.getElementById('nav-toggle');if(nt){nt.setAttribute('aria-expanded','false');nt.setAttribute('aria-label','Open navigation');}
 try{markNav(sec);}catch(e){}
 // Home data changes while the student is elsewhere (notes saved, XP
 // earned): refresh the dashboard every time Home is shown.
 if(sec==='home'){try{renderDashboard();}catch(e){}}
 // Self-heal: if a section's content never rendered (init interrupted,
 // a module failed to load, or an old cached copy broke), re-render it
 // now instead of showing empty headings. If the module itself is
 // missing, say so in the page with a Retry button — never blank.
 if(sec==='analyse'||sec==='learn'||sec==='work'){
   try{
     var mod=MODULES.find(function (m) { return m.name === (sec === 'work' ? 'LaboraWork' : 'LaboraAnalyze'); });
     var m=window[mod.name];
     if(m&&m.render&&hostsEmpty(mod.hosts)){m.render();}
     else if(!m||typeof m.render!=='function'){showModuleError(mod,moduleMissingDetail(mod));}
     else if(hostsEmpty(mod.hosts)){showModuleError(mod,mod.name.replace('Labora','')+' did not finish loading. Press Retry to load it again.');}
   }catch(e){console.error('Labora: re-render failed for '+sec,e);}
   // Results Analyzer is a second module on the Analyse page: re-render
   // it too when its host is empty, and say so when it never loaded.
   if(sec==='analyse'){
     try{
       var rh=document.querySelector('#results-analyzer');
       if(rh&&!rh.innerHTML.trim()){
         if(window.LaboraResults&&typeof window.LaboraResults.render==='function')window.LaboraResults.render();
         else{var rmod=MODULES.find(function (m) { return m.name === 'LaboraResults'; });if(rmod)showModuleError(rmod,moduleMissingDetail(rmod));}
       }
     }catch(e){console.error('Labora: re-render failed for Results Analyzer',e);}
   }
 }
 // data-sub="calendar"/"profile" (and the home "Open Calendar" button):
 // land on that section instead of the top of the My work page.
 if(sub){const t=document.getElementById(sub);if(t)setTimeout(()=>{try{if(t.scrollIntoView)t.scrollIntoView({behavior:'smooth',block:'start'});}catch(e){/* scrolling is a nicety */}},30);}}
function makeDraggable(node,data){node.classList.add('draggable');node.draggable=true;node.dataset.drag=JSON.stringify(data);
 node.addEventListener('pointerdown',e=>{node.setPointerCapture(e.pointerId);});
 node.addEventListener('dragstart',e=>{e.dataTransfer.setData('text/plain',node.dataset.drag);});
 node.addEventListener('click',()=>{if(node._onTap)node._onTap(data);});
}
function dropZone(node,onDrop){node.classList.add('dropzone');
 node.addEventListener('dragover',e=>{e.preventDefault();node.classList.add('over');});
 node.addEventListener('dragleave',()=>node.classList.remove('over'));
 node.addEventListener('drop',e=>{e.preventDefault();node.classList.remove('over');try{onDrop(JSON.parse(e.dataTransfer.getData('text/plain')))}catch(_){}});
 node.addEventListener('click',()=>{if(node._onTap)node._onTap();});
}
// ---- module health: a failed module must be VISIBLE, never silent ----
// v1.3.5 wrapped each render in try/catch, but that only helps when the
// module actually loaded. If a script fails to download (or the browser
// runs a broken cached copy), window.LaboraAnalyze is simply undefined,
// init skipped it silently, and Learn/Analyze showed only headings —
// exactly what happened on a real user's laptop while fresh browsers
// passed. So init now verifies every module AND its hosts, fills any
// empty host with the real error + a Retry button, and shows a banner.
var MODULES=[
 {name:'LaboraPlay',file:'playlab.js',hosts:['#game-list']},
 {name:'LaboraInstruments',file:'instruments.js',hosts:['#instrument-list']},
 {name:'LaboraExperiments',file:'experiments.js',hosts:['#exp-list']},
 {name:'LaboraAnalyze',file:'analyze.js',hosts:['#gel-scan','#r-lab','#mol-list','#toolkit','#quiz']},
 {name:'LaboraResults',file:'results.js',hosts:['#results-analyzer']},
 {name:'LaboraManuals',file:'manuals.js',hosts:['#manual-upload','#manual-list']},
 {name:'LaboraExams',file:'exams.js',hosts:['#exams']},
 {name:'LaboraCourses',file:'courses.js',hosts:['#courses']},
 {name:'LaboraBuilder',file:'builder.js',hosts:['#builder']},
 {name:'LaboraRadar',file:'radar.js',hosts:['#radar']},
 {name:'LaboraWorkflow',file:'workflow.js',hosts:['#workflow','#prepare-next']},
 {name:'LaboraConcepts',file:'concepts.js',hosts:['#concepts']},
 {name:'LaboraDaily',file:'daily.js',hosts:['#daily-challenge','#concept-day','#daily-drills']},
 {name:'LaboraWork',file:'work.js',hosts:['#notebook','#calendar','#profile']}
];
function hostsEmpty(hosts){return hosts.some(function(sel){var h=document.querySelector(sel);return h&&!h.innerHTML.trim();});}
function moduleMissingDetail(mod){
  var seen=(window.__laboraLoadErrors||[]).indexOf(mod.file)!==-1;
  return mod.name.replace('Labora','')+' could not load ('+mod.file+(seen?' failed to download':' did not run')+'). Your other sections still work — press Retry to load it again.';
}
function showModuleError(mod,detail){
  mod.hosts.forEach(function(sel){
    var h=document.querySelector(sel);
    if(!h)return;
    h.innerHTML='<p><strong>This section didn\u2019t load.</strong></p><p class="muted">'+detail+'</p><div class="row"><button type="button" class="btn primary" data-retry>Retry loading this page</button></div>';
    h.querySelectorAll('[data-retry]').forEach(function(b){b.addEventListener('click',function(){retryModules();});});
  });
  if(window.__laboraShowError)window.__laboraShowError(detail);
}
function renderAllModules(){
  MODULES.forEach(function(mod){
    try{var m=window[mod.name];if(m&&m.render)m.render();}catch(e){console.error('Labora: '+mod.name+'.render failed',e);}
  });
}
function checkModules(){
  var failed=[];
  MODULES.forEach(function(mod){
    var m=window[mod.name];
    var missing=!m||typeof m.render!=='function';
    if(missing){failed.push(mod.name);showModuleError(mod,moduleMissingDetail(mod));}
    else if(hostsEmpty(mod.hosts)){failed.push(mod.name);showModuleError(mod,mod.name.replace('Labora','')+' did not finish loading. Press Retry to load it again.');}
  });
  return failed;
}
var retrying=false;
function retryModules(){
  if(retrying)return; retrying=true;
  if(window.__laboraShowError)window.__laboraShowError('Retrying — downloading the sections again…');
  var files=[];
  MODULES.forEach(function(mod){
    var m=window[mod.name];
    if(!m||typeof m.render!=='function'||hostsEmpty(mod.hosts))files.push(mod.file);
  });
  // Nothing actually needs re-downloading (e.g. the banner was a
  // first-load false positive and the module has since rendered): do
  // not leave the "Retrying…" banner up forever — re-check and clear
  // it when everything passes.
  if(!files.length){retrying=false;renderAllModules();var still0=checkModules();if(!still0.length){var banner0=document.getElementById('load-error');if(banner0)banner0.style.display='none';toast('Sections reloaded.');}return;}
  var remaining=files.length, done=false;
  function finish(){
    if(done)return; done=true; retrying=false;
    renderAllModules();
    var still=checkModules();
    if(!still.length){var banner=document.getElementById('load-error');if(banner)banner.style.display='none';toast('Sections reloaded.');}
    else {
      // A module that fills its hosts asynchronously (after a fetch or
      // a promise) gets a grace window before the failure stands.
      setTimeout(function(){
        var still2=checkModules();
        if(!still2.length){var b2=document.getElementById('load-error');if(b2)b2.style.display='none';toast('Sections reloaded.');}
      }, 800);
    }
  }
  files.forEach(function(f){
    var s=document.createElement('script');
    s.src=f+'?v='+window.LABORA_VERSION+'&retry='+Date.now();
    s.onload=function(){if(--remaining<=0)finish();};
    s.onerror=function(){
      if(window.__laboraLoadErrors)window.__laboraLoadErrors.push(f);
      if(--remaining<=0)finish();
    };
    document.body.appendChild(s);
  });
  setTimeout(finish,15000); // never hang on Retry
}
 // Active-page indicator for the sidebar: every nav button for the
 // current section gets .active + aria-current.
 function markNav(sec){
   document.querySelectorAll('.mainnav button[data-nav]').forEach(function(b){
     var on=b.dataset.nav===sec;
     b.classList.toggle('active',on);
     if(on)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
   });
 }
 // Home dashboard: a practical workspace built only from the student's
 // own saved data (state.notes / state.events / state.progress). Empty
 // states say what is missing and where to add it — nothing is invented.
 var INS_NAMES={microscope:'Microscope',pipette:'Micropipette',spectro:'Spectrophotometer',titration:'Titration',gel:'Gel Electrophoresis',chrom:'Chromatography',enzyme:'Enzyme Kinetics',centrifuge:'Centrifuge',pcr:'PCR / Thermal Cycler',phmeter:'pH Meter',balance:'Analytical Balance',distillation:'Distillation Apparatus',dnaviewer:'DNA Viewer'};
 function escHtml(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
 function fmtDay(ds){try{var d=new Date(ds+'T00:00:00');return d.toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'});}catch(e){return ds;}}
 // ---- Personalised dashboard (Phase 3): pure derivations from saved state ----
 // Everything here reads ONLY state.progress.examHistory /
 // examMisunderstandings, state.notes, state.events and course sessions.
 // No invented statistics: with no recorded attempts there are no
 // priorities, and every card has an honest empty state.
 var TOPIC_LABELS={equipment:'Equipment identification',selection:'Instrument selection',measurement:'Measurement interpretation',calculations:'Calculations',concepts:'Concepts',graphs:'Graph interpretation',controls:'Experimental controls',mistakes:'Recognising simulated mistakes',results:'Results interpretation',safety:'Safety'};
 var EXP_TITLES=['1. Quantitative PCR (qPCR)','2. DNA Purity — A260/A280','3. Restriction Mapping','4. Gram Staining','5. Plasmid DNA Isolation','6. PCR & Gel Electrophoresis','7. Bacterial Transformation','8. Bradford Protein Assay','9. Enzyme Kinetics','10. Serial Dilution'];
 var CALC_RE=/calculator|calculation|instrument reading|measurement log|Gel Scan|— result|— Play Lab result/i;
 function examHistoryOf(st){var p=(st&&st.progress)||{};return Array.isArray(p.examHistory)?p.examHistory:[];}
 function misunderstandingsOf(st){var p=(st&&st.progress)||{};return (p.examMisunderstandings&&typeof p.examMisunderstandings==='object')?p.examMisunderstandings:{};}
 // Weak topics: aggregate correct/total per topic across recorded
 // history entries that carry a byTopic breakdown (stored since v2.2
 // dev; older entries without one are skipped, never guessed).
 function aggregateWeakTopics(history){
   var agg={};
   (history||[]).forEach(function(e){var bt=e&&e.byTopic;if(!bt||typeof bt!=='object')return;
     Object.keys(bt).forEach(function(t){var b=bt[t];if(!b||typeof b.total!=='number'||!b.total)return;
       var a=agg[t]||(agg[t]={topic:t,correct:0,total:0});a.correct+=b.correct||0;a.total+=b.total;});});
   return Object.keys(agg).map(function(t){var a=agg[t];a.pct=a.total?Math.round(a.correct/a.total*100):0;return a;})
     .filter(function(a){return a.pct<60;}).sort(function(a,b){return a.pct-b.pct||b.total-a.total;});
 }
 // Concept stats: examMisunderstandings is the authoritative running
 // tally (updated on every finished attempt). Only when it is empty do
 // we fall back to counting missedConcepts recorded in history, so a
 // concept is never double-counted.
 function conceptStats(st){
   var mis=misunderstandingsOf(st);
   var rows=Object.keys(mis).map(function(k){return {concept:k,wrong:mis[k].wrong||0,total:mis[k].total||0};}).filter(function(r){return r.wrong>0;});
   if(rows.length)return rows.sort(function(a,b){return b.wrong-a.wrong||b.total-a.total;});
   var counts={};
   examHistoryOf(st).forEach(function(e){(e.missedConcepts||[]).forEach(function(c){if(!c)return;counts[c]=(counts[c]||0)+1;});});
   return Object.keys(counts).map(function(k){return {concept:k,wrong:counts[k],total:counts[k]};}).sort(function(a,b){return b.wrong-a.wrong;});
 }
 function recLinksFor(concept){
   try{if(window.LaboraExams&&typeof window.LaboraExams.recommendationFor==='function'){var r=window.LaboraExams.recommendationFor(concept);return r&&r.links?r.links:[];}}catch(e){}
   return [{kind:'manuals',id:'',label:'Open Manual-to-Lab →'}];
 }
 // Revision priorities: recurring wrong concepts first, then weak
 // topics (<60%), each with a link to the instrument / concept / game
 // that teaches it. Empty array = nothing recorded to revise from.
 function computeRevisionPriorities(st){
   var out=[];
   conceptStats(st).slice(0,3).forEach(function(r){
     out.push({kind:'concept',name:r.concept,detail:'wrong '+r.wrong+' of '+r.total+' attempt'+(r.total===1?'':'s')+(r.total?' ('+Math.round(r.wrong/r.total*100)+'% wrong)':''),links:recLinksFor(r.concept)});
   });
   aggregateWeakTopics(examHistoryOf(st)).slice(0,3).forEach(function(t){
     if(out.some(function(o){return o.kind==='topic'&&o.name===t.topic;}))return;
     out.push({kind:'topic',name:TOPIC_LABELS[t.topic]||t.topic,topic:t.topic,detail:t.correct+' / '+t.total+' correct ('+t.pct+'%) across your assessments',links:[{kind:'exams',id:'',label:'Practise this topic →'}]});
   });
   return out.slice(0,5);
 }
 function recentCalculations(notes){
   return (notes||[]).filter(function(n){return CALC_RE.test((n.title||'')+' '+(n.bodyText||n.body||''));});
 }
 // The next lab to prepare for: the workflow module's own
 // prepareNext() when loaded, else the earliest upcoming calendar
 // event / course session from saved state. Null when there is none.
 function nextLabPrep(st){
   try{if(window.LaboraWorkflow&&typeof window.LaboraWorkflow.prepareNext==='function'){var p=window.LaboraWorkflow.prepareNext();if(p&&p.session)return p;}}catch(e){}
   var today=new Date();today.setHours(0,0,0,0);
   function dayKey(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
   var cands=[];
   try{if(window.LaboraCourses&&typeof window.LaboraCourses.list==='function'){window.LaboraCourses.list().forEach(function(c){(c.sessions||[]).forEach(function(s){if(s.date&&s.date>=dayKey(today))cands.push({kind:'session',id:s.id,title:s.title,date:s.date,time:s.time||'',courseId:c.id,courseName:c.name,manualId:s.manualId||'',labId:s.labId||'',labTitle:s.labTitle||''});});});}}catch(e){}
   (st.events||[]).forEach(function(e){if(e.date&&e.date>=dayKey(today))cands.push({kind:'event',id:e.id,title:e.title,date:e.date,time:e.time||'',courseId:e.courseId||'',courseName:e.course||'',manualId:'',labId:'',labTitle:''});});
   if(!cands.length)return null;
   cands.sort(function(a,b){return (a.date+(a.time||''))<(b.date+(b.time||''))?-1:1;});
   var session=cands[0],prog=null,quizPreDone=null;
   try{if(session.labId&&window.LaboraWorkflow&&typeof window.LaboraWorkflow.progressFor==='function')prog=window.LaboraWorkflow.progressFor(session.labId);
     if(session.labId&&window.LaboraWorkflow&&typeof window.LaboraWorkflow.list==='function'){var recs=window.LaboraWorkflow.list();for(var i=0;i<recs.length;i++){if(recs[i].labId===session.labId){quizPreDone=!!(recs[i].quiz&&recs[i].quiz.pre);break;}}}}catch(e){}
   return {session:session,recommendations:{hasSpec:false,instruments:[],calculators:[],quizzes:null,concepts:[]},progress:prog,quizPreDone:quizPreDone};
 }
 // One concrete next activity, derived from real state in priority
 // order: unattempted pre-lab quiz for the next session → unfinished
 // pre-lab prep → top revision priority → next guided experiment
 // without a saved result → first steps for a brand-new student.
 function computeRecommendedNext(st,prep,priorities){
   var notes=st.notes||[];
   if(prep&&prep.session){
     var s=prep.session;
     if(prep.quizPreDone===false&&s.labId)return {text:'Complete the pre-lab quiz for '+s.title+' — it is not attempted yet, and it ticks off a pre-lab step.',action:{type:'prepQuiz',label:'Open pre-lab quiz →',labId:s.labId,labTitle:s.labTitle||s.title,courseId:s.courseId||'',manualId:s.manualId||''}};
     if(prep.progress&&prep.progress.preDone<prep.progress.preTotal)return {text:'Finish pre-lab prep for '+s.title+' — '+prep.progress.preDone+' of '+prep.progress.preTotal+' steps done.',action:{type:'prepLab',label:'Open pre/post-lab workflow →',labId:s.labId||'',labTitle:s.labTitle||s.title,courseId:s.courseId||'',manualId:s.manualId||''}};
   }
   if(priorities&&priorities.length){var top=priorities[0];
     return {text:'Revise '+top.name+' — '+top.detail+'.',action:{type:'revise',label:'Start revising →',links:top.links}};
   }
   var done={};notes.forEach(function(n){var m=/^(.+?) — result$/.exec(n.title||'');if(m)done[m[1]]=true;});
   var nextExp=null;EXP_TITLES.forEach(function(t){if(!nextExp&&!done[t])nextExp=t;});
   if(nextExp)return {text:(Object.keys(done).length?'You have saved results for '+Object.keys(done).length+' of 10 guided experiments. Next: ':'No guided experiment result saved yet. Start with ')+nextExp+'.',action:{type:'experiment',label:'Open '+nextExp+' →',expTitle:nextExp}};
   if(!notes.length)return {text:'New here? Play Titration — drag the bottles, stop at the first pink that stays pink.',action:{type:'play',label:'Play Titration →'}};
   return {text:'You are on track — no unfinished prep and nothing flagged to revise. Pick up your next lab from the sessions below.',action:null};
 }
 function followDashLink(link){
   if(!link)return;
   try{
     if(link.kind==='instrument'&&window.LaboraInstruments&&window.LaboraInstruments.open){show('lab');window.LaboraInstruments.open(link.id);}
     else if(link.kind==='mol'&&window.LaboraAnalyze&&typeof window.LaboraAnalyze.openMol==='function'){window.LaboraAnalyze.openMol(link.id);}
     else if(link.kind==='calc'){show('learn');setTimeout(function(){var card=document.querySelector('#tk-'+link.id+'-a260, #tk-'+link.id+'-c1, #tk-'+link.id+'-moles, #tk-'+link.id+'-seq, #tk-'+link.id+'-ct_t_ctrl, #tk-'+link.id+'-c0, #tk-'+link.id+'-rpm, #tk-'+link.id+'-abs');var t=card?card.closest('.card'):document.getElementById('toolkit');if(t&&t.scrollIntoView)t.scrollIntoView({behavior:'smooth',block:'start'});},60);}
     else if(link.kind==='manuals'){show('manuals');}
     else if(link.kind==='exams'){show('learn');setTimeout(function(){var h=document.getElementById('exams');if(h&&h.scrollIntoView)h.scrollIntoView({behavior:'smooth',block:'start'});},60);}
     else if(link.kind==='experiment'&&window.LaboraExperiments&&window.LaboraExperiments.open){show('experiments');window.LaboraExperiments.open(link.id);}
     else if(link.kind==='game'||link.kind==='play'){show('play');}
     else if(link.kind==='concept'){show('concepts');}
     else{show('learn');}
   }catch(e){/* a broken deep link must never break the dashboard */}
 }
 function openPrep(action,prep){
   if(!prep||!prep.session)return;
   var s=prep.session;
   if(action==='manual'){show('manuals');return;}
   if(action==='course'&&s.courseId&&window.LaboraCourses&&window.LaboraCourses.openCourse){window.LaboraCourses.openCourse(s.courseId);return;}
   if(s.labId&&window.LaboraWorkflow&&typeof window.LaboraWorkflow.openForLab==='function'){window.LaboraWorkflow.openForLab({labId:s.labId,labTitle:s.labTitle||s.title,courseId:s.courseId||'',manualId:s.manualId||''});return;}
   if(s.manualId){show('manuals');toast('Generate the lab from the linked manual first — then the pre/post-lab workflow unlocks.');return;}
   show('workflow');
 }
 function renderDashboard(){
   var host=document.getElementById('home-dashboard');if(!host)return;
   var st=state,notes=st.notes||[],events=(st.events||[]).slice(),prog=st.progress||{};
   var today=new Date();today.setHours(0,0,0,0);
   function dayKey(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
   var upcoming=events.filter(function(e){return e.date&&e.date>=dayKey(today);}).sort(function(a,b){return (a.date+(a.time||''))<(b.date+(b.time||''))?-1:1;});
   // Continue: the most recent saved experiment or game result.
   var lastResult=null;
   for(var i=0;i<notes.length;i++){var t=notes[i].title||'';if(/ — result$/.test(t)||/ — Play Lab result$/.test(t)){lastResult=notes[i];break;}}
   var expDone={};
   notes.forEach(function(n){var m=/^(.+?) — result$/.exec(n.title||'');if(m)expDone[m[1]]=true;});
   var expCount=Object.keys(expDone).length;
   var recentIns=(prog.recentInstruments||[]).slice(0,5);
   var prof=st.profile||{};
   var profFilled=['name','program','university','interests'].filter(function(k){return prof[k];}).length;
   var streak=(prog.daily&&typeof prog.daily.streak==='number')?prog.daily.streak:0;
   var prep=nextLabPrep(st);
   var priorities=computeRevisionPriorities(st);
   var recommended=computeRecommendedNext(st,prep,priorities);
   var history=examHistoryOf(st);
   var calcs=recentCalculations(notes);
   function noteDate(n){try{return new Date(n.date||n.createdAt).toLocaleDateString(undefined,{month:'short',day:'numeric'});}catch(e){return '';}}
   function stamp(n){var t=n.updatedAt||n.createdAt||n.date;if(!t)return '';try{return new Date(t).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});}catch(e){return '';}}
   // Next-lab prep card: one-click entry into that lab's manual,
   // virtual lab / workflow, and pre-lab quiz (via the workflow).
   var prepHtml;
   if(!prep||!prep.session){
     prepHtml='<p class="muted">No upcoming lab session — add a dated session in My Courses or Calendar and its preparation will show up here.</p><div class="row"><button class="btn" data-dash-goto="courses">Open My Courses →</button><button class="btn" data-dash-goto="work" data-dash-sub="calendar">Open Calendar →</button></div>';
   }else{
     var ps=prep.session;
     prepHtml='<p><strong>'+escHtml(ps.title)+'</strong> <span class="muted">'+escHtml(fmtDay(ps.date))+(ps.time?' · '+escHtml(ps.time):'')+(ps.courseName?' · '+escHtml(ps.courseName):'')+'</span></p>';
     if(prep.progress)prepHtml+='<p>Pre-lab: <strong>'+prep.progress.preDone+'/'+prep.progress.preTotal+'</strong> · Post-lab: <strong>'+prep.progress.postDone+'/'+prep.progress.postTotal+'</strong></p>';
     if(ps.manualId)prepHtml+='<p class="muted">Manual linked — open it in Manual-to-Lab.</p>';
     else if(ps.labId)prepHtml+='<p class="muted">Lab linked — open its pre/post-lab workflow.</p>';
     else prepHtml+='<p class="muted">No manual or lab linked to this session yet — link one in My Courses to unlock prep steps.</p>';
     prepHtml+='<div class="row">'
       +(ps.manualId?'<button class="btn" data-dash-prep="manual">Open manual →</button>':'')
       +(ps.labId?'<button class="btn primary" data-dash-prep="lab">Open virtual lab →</button><button class="btn" data-dash-prep="quiz">Pre-lab quiz →</button>':'<button class="btn primary" data-dash-prep="lab">Open workflow →</button>')
       +(ps.courseId?'<button class="btn" data-dash-prep="course">Open course →</button>':'')
       +'</div>';
   }
   // Revision priorities from the student's OWN wrong answers.
   var priHtml;
   if(!history.length){
     priHtml='<p class="muted">No assessments yet — try a practice exam and the topics you get wrong will show up here to revise.</p><div class="row"><button class="btn primary" data-dash-link="exams">Try a practice exam →</button></div>';
   }else if(!priorities.length){
     priHtml='<p class="muted">No recurring misunderstandings and no topic below 60% — nothing specific to revise from your assessments yet.</p><div class="row"><button class="btn" data-dash-link="exams">Take another practice assessment →</button></div>';
   }else{
     priHtml='<ul class="dash-list">'+priorities.map(function(p,i){
       return '<li><strong>'+escHtml(p.name)+'</strong> <span class="muted">'+escHtml(p.detail)+'</span><br>'+
         (p.links||[]).slice(0,2).map(function(l,j){return '<button class="btn btn-small" data-dash-pri="'+i+'" data-dash-pri-link="'+j+'">'+escHtml(l.label)+'</button>';}).join(' ')+'</li>';
     }).join('')+'</ul>';
   }
   // Recent work: notebook entries, calculations/results, assessments.
   var recentHtml='<h4 style="margin:8px 0 4px">Notebook</h4>'+(notes.length
     ?'<ul class="dash-list">'+notes.slice(0,3).map(function(n){return '<li><strong>'+escHtml(n.title)+'</strong> <span class="muted">'+escHtml(stamp(n))+'</span></li>';}).join('')+'</ul>'
     :'<p class="muted">No notebook entries yet.</p>')
     +'<h4 style="margin:8px 0 4px">Calculations &amp; results</h4>'+(calcs.length
     ?'<ul class="dash-list">'+calcs.slice(0,3).map(function(n){return '<li><strong>'+escHtml(n.title)+'</strong> <span class="muted">'+escHtml(noteDate(n))+'</span></li>';}).join('')+'</ul>'
     :'<p class="muted">No calculations saved yet — run a Toolkit calculator or an instrument and save the result to your Notebook.</p>')
     +'<h4 style="margin:8px 0 4px">Assessments</h4>'+(history.length
     ?'<ul class="dash-list">'+history.slice(0,3).map(function(e){return '<li><strong>'+escHtml(e.title||'Practice assessment')+'</strong> <span class="muted">'+e.score+' / '+e.max+' ('+e.pct+'%) · '+escHtml(String(e.date||'').slice(0,10))+'</span></li>';}).join('')+'</ul>'
     :'<p class="muted">No assessments yet — try a practice exam.</p>')
     +'<div class="row"><button class="btn" data-dash-goto="work" data-dash-sub="notebook">Open Notebook →</button></div>';
   var recHtml='<p>'+escHtml(recommended.text)+'</p>';
   if(recommended.action)recHtml+='<div class="row"><button class="btn primary" data-dash-rec>'+escHtml(recommended.action.label)+'</button></div>';
   host.innerHTML=
   '<div class="card dash-card"><h3>Next lab — prepare</h3>'+prepHtml+'</div>'+
   '<div class="card dash-card"><h3>Recommended next</h3>'+recHtml+'</div>'+
   '<div class="card dash-card"><h3>Revision priorities</h3>'+priHtml+'</div>'+
   '<div class="card dash-card"><h3>Recent work</h3>'+recentHtml+'</div>'+
   '<div class="card dash-card"><h3>Continue</h3>'+(lastResult
     ?'<p><strong>'+escHtml(lastResult.title)+'</strong></p><p class="muted">Saved '+escHtml(noteDate(lastResult))+'</p><div class="row"><button class="btn primary" data-dash-goto="'+(/Play Lab/.test(lastResult.title)?'play':'experiments')+'">'+(/Play Lab/.test(lastResult.title)?'Back to Play Lab →':'Back to Experiments →')+'</button></div>'
     :'<p class="muted">No experiment or game result saved yet.</p><div class="row"><button class="btn primary" data-dash-goto="play">Play Titration →</button><button class="btn" data-dash-goto="experiments">Try an experiment</button></div>')+'</div>'+
   '<div class="card dash-card"><h3>Upcoming sessions</h3>'+(upcoming.length
     ?'<ul class="dash-list">'+upcoming.slice(0,3).map(function(e){return '<li><strong>'+escHtml(e.title)+'</strong>'+(e.remindMe?' 🔔':'')+' <span class="muted">'+escHtml(fmtDay(e.date))+(e.time?' · '+escHtml(e.time):'')+'</span></li>';}).join('')+'</ul><button class="btn" data-dash-goto="work" data-dash-sub="calendar">Open Calendar →</button>'
     :'<p class="muted">No upcoming sessions. Add a lab, lecture or deadline in Calendar.</p><button class="btn" data-dash-goto="work" data-dash-sub="calendar">Open Calendar →</button>')+'</div>'+
   '<div class="card dash-card"><h3>Your Notebook</h3>'+(notes.length
     ?'<ul class="dash-list">'+notes.slice(0,3).map(function(n){return '<li><strong>'+escHtml(n.title)+'</strong> <span class="muted">'+escHtml(noteDate(n))+'</span></li>';}).join('')+'</ul><p class="muted">'+notes.length+' note'+(notes.length===1?'':'s')+' saved.</p><button class="btn" data-dash-goto="work" data-dash-sub="notebook">Open Notebook →</button>'
     :'<p class="muted">Nothing saved yet — results you save from instruments, games and experiments land here.</p><button class="btn" data-dash-goto="work" data-dash-sub="notebook">Open Notebook →</button>')+'</div>'+
   '<div class="card dash-card"><h3>Progress</h3>'+
     '<p>Guided experiments with a saved result: <strong>'+expCount+' / 10</strong></p><div class="progress" role="progressbar" aria-valuenow="'+Math.round(expCount/10*100)+'" aria-valuemin="0" aria-valuemax="100" aria-label="Guided experiments completed"><i style="width:'+(expCount*10)+'%"></i></div>'+
     '<p>Profile: <strong>'+profFilled+' / 4</strong> fields filled · <strong>'+state.xp+' XP</strong> · Level '+(1+Math.floor(state.xp/100))+(streak?' · 🔥 '+streak+'-day streak':'')+'</p>'+
     (recentIns.length?'<p class="muted">Recently used: '+recentIns.map(function(id){return escHtml(INS_NAMES[id]||id);}).join(', ')+'</p>':'<p class="muted">No instruments used yet — open the Virtual Lab to start.</p>')+
     (history.length?'<p class="muted">Assessments completed: <strong>'+history.length+'</strong> · best '+Math.max.apply(null,history.map(function(e){return e.pct||0;}))+'%</p>':'<p class="muted">No assessments yet — try a practice exam.</p>')+'</div>';
   host.querySelectorAll('[data-dash-goto]').forEach(function(b){b.addEventListener('click',function(){show(b.dataset.dashGoto,b.dataset.dashSub);});});
   host.querySelectorAll('[data-dash-prep]').forEach(function(b){b.addEventListener('click',function(){openPrep(b.dataset.dashPrep,prep);});});
   host.querySelectorAll('[data-dash-link]').forEach(function(b){b.addEventListener('click',function(){followDashLink({kind:b.dataset.dashLink,id:''});});});
   host.querySelectorAll('[data-dash-pri]').forEach(function(b){b.addEventListener('click',function(){var p=priorities[+b.dataset.dashPri];if(p&&p.links)followDashLink(p.links[+b.dataset.dashPriLink]||p.links[0]);});});
   var recBtn=host.querySelector('[data-dash-rec]');
   if(recBtn)recBtn.addEventListener('click',function(){
     var a=recommended.action;if(!a)return;
     if(a.type==='prepQuiz'||a.type==='prepLab'){if(window.LaboraWorkflow&&typeof window.LaboraWorkflow.openForLab==='function')window.LaboraWorkflow.openForLab({labId:a.labId,labTitle:a.labTitle,courseId:a.courseId||'',manualId:a.manualId||''});else show('workflow');}
     else if(a.type==='revise'){followDashLink((a.links&&a.links[0])||{kind:'exams'});}
     else if(a.type==='experiment'){var id=null;EXP_TITLES.forEach(function(t,i){if(t===a.expTitle)id=['qpcr','purity','restriction','gram','plasmid','pcrgel','transformation','bradford','enzyme','dilution'][i];});if(id&&window.LaboraExperiments&&window.LaboraExperiments.open){show('experiments');window.LaboraExperiments.open(id);}else show('experiments');}
     else if(a.type==='play'){show('play');}
   });
 }
function init(){
 renderXP();
 renderDashboard();
 document.querySelectorAll('[data-nav]').forEach(b=>b.addEventListener('click',()=>{show(b.dataset.nav,b.dataset.sub); if(b.dataset.sub==='calendar'&&Labora.renderCalendar)Labora.renderCalendar();}));
 document.getElementById('mode-beginner').onclick=()=>setMode('beginner');
 document.getElementById('mode-expert').onclick=()=>setMode('expert');
 // Sidebar: collapsible on desktop, drawer on mobile.
 var sbt=document.getElementById('sidebar-toggle');
 if(sbt)sbt.addEventListener('click',()=>{var c=document.body.classList.toggle('sidebar-collapsed');sbt.setAttribute('aria-expanded',String(!c));sbt.setAttribute('aria-label',c?'Expand sidebar':'Collapse sidebar');sbt.title=c?'Expand sidebar':'Collapse sidebar';});
 var nvt=document.getElementById('nav-toggle');
 if(nvt)nvt.addEventListener('click',()=>{var open=document.body.classList.toggle('nav-open');nvt.setAttribute('aria-expanded',String(open));nvt.setAttribute('aria-label',open?'Close navigation':'Open navigation');});
 markNav('home');
 var hat=document.getElementById('home-all-toggle');
 if(hat)hat.addEventListener('click',()=>{var on=document.body.classList.toggle('show-all');hat.textContent=on?'Hide all sections ↑':'Show all sections ↓';});
 setMode(state.mode||'beginner',true);
 const hc=document.getElementById('home-cards');
 if(hc){hc.innerHTML=[
  ['🔬','Virtual Lab','13 simulated instruments — titration and chromatography beside PCR, gels and the microscope.','lab',''],
  ['🎮','Play Lab','15 drag-and-drop bench games — titration, Gram staining, PCR setup, dilution and plating, equipment ID and gel puzzles.','play',''],
  ['🧪','Guided Experiments','10 step-by-step experiments with real calculations — qPCR, DNA purity, enzyme kinetics, Bradford.','experiments',''],
  ['🧬','Molecular View','17 animated diagrams — replication, PCR, titration, the gel, mitosis and more.','learn','mol-stage'],
  ['📚','Lab Concepts','Concepts and techniques across every bio major, each linked to the tool that teaches it.','concepts',''],
  ['🧮','Scientific Toolkit','Molarity, dilutions, RCF, Beer–Lambert, stoichiometry and yield — with working shown.','learn','toolkit'],
  ['📊','Results Analyzer','Compare your real results with your expected ones.','analyse','results-analyzer'],
  ['💻','R Code Lab','Real R in your browser — ΔΔCt, standard curves, gel sizing and t-tests.','analyse','r-lab'],
  ['📄','Manual-to-Lab','Turn your lab manual into a virtual lab. Live now, rule-based, nothing invented.','manuals',''],
  ['🛠️','Lab Builder','Build your own virtual lab from Labora\u2019s real instruments — bench, samples, steps and checkpoints.','builder',''],
  ['✨','Lab AI','Your future lab partner — an assistant built for lab science.','labai',''],
  ['📓','My Workspace','Notebook, projects, calendar and profile — your saved work in one place.','work','']
 ].map(([ic,t,d,s,sub])=>`<div class="card feature-card"><div class="feature-ico" aria-hidden="true">${ic}</div><h3>${t}</h3><p>${d}</p>${(t==='Lab AI')?'<p><span class="badge concept-nosim">Coming soon</span></p>':''}${t==='Lab Concepts'?'<p><span class="badge concept-sim">New</span></p>':''}<button class="btn" data-nav="${s}"${sub?` data-sub="${sub}"`:''}>Open →</button></div>`).join('');
 hc.querySelectorAll('[data-nav]').forEach(b=>b.addEventListener('click',()=>{show(b.dataset.nav,b.dataset.sub);if(b.dataset.sub==='calendar'&&Labora.renderCalendar)Labora.renderCalendar();}));}
 // Render each module in isolation, then VERIFY: one module throwing (or
 // never loading) must never blank out the rest, and a missing module is
 // reported on the page with a Retry button instead of empty headings.
 renderAllModules();
 checkModules();
 // Grace window: a module that fills its hosts asynchronously (after a
 // fetch or a promise) must not be condemned by the synchronous check
 // above — re-verify shortly after, and clear the banner if everything
 // has now rendered.
 setTimeout(function(){
   var still=checkModules();
   if(!still.length){var banner=document.getElementById('load-error');if(banner)banner.style.display='none';}
 }, 800);
}
function setMode(m,silent){state.mode=m;save();document.getElementById('mode-beginner').classList.toggle('active',m==='beginner');document.getElementById('mode-expert').classList.toggle('active',m==='expert');document.body.dataset.mode=m;
 // Expander state belongs to Beginner: switching back to Beginner always
 // starts collapsed again (advanced tools, R Code Lab, full card grid);
 // switching to Experienced shows everything at once.
 if(m==='beginner'){document.body.classList.remove('show-adv','show-rlab','show-all');var hat=document.getElementById('home-all-toggle');if(hat)hat.textContent='Show all sections ↓';}
 if(!silent)toast(m==='beginner'?'Beginner mode — simple, guided':'Experienced mode — full tools');}
window.Labora={state,save,toast,addXP,saveNote,el,show,makeDraggable,dropZone,init,renderXP,setMode,applyServerState,retryModules,checkModules};
// Phase 3 dashboard: pure derivations, exported for tests.
window.LaboraDashboard={computeRevisionPriorities:computeRevisionPriorities,aggregateWeakTopics:aggregateWeakTopics,conceptStats:conceptStats,computeRecommendedNext:computeRecommendedNext,nextLabPrep:nextLabPrep,recentCalculations:recentCalculations,examHistoryOf:examHistoryOf};
if(typeof module!=='undefined'&&module.exports)module.exports={Labora:window.Labora,LaboraDashboard:window.LaboraDashboard};
})();
