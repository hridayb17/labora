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
function saveNote(title,body,courseId){const note={title,body,date:new Date().toISOString()};if(courseId)note.courseId=courseId;state.notes.unshift(note);save();toast('Saved to Notebook');if(window.LaboraWork)LaboraWork.render();}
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
 {name:'LaboraManuals',file:'manuals.js',hosts:['#manual-upload','#manual-list']},
 {name:'LaboraExams',file:'exams.js',hosts:['#exams']},
 {name:'LaboraCourses',file:'courses.js',hosts:['#courses']},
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
 var INS_NAMES={microscope:'Microscope',pipette:'Micropipette',spectro:'Spectrophotometer',titration:'Titration',gel:'Gel Electrophoresis',chrom:'Chromatography',enzyme:'Enzyme Kinetics',centrifuge:'Centrifuge',pcr:'PCR / Thermal Cycler',phmeter:'pH Meter',balance:'Analytical Balance',dnaviewer:'DNA Viewer'};
 function escHtml(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
 function fmtDay(ds){try{var d=new Date(ds+'T00:00:00');return d.toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'});}catch(e){return ds;}}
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
   var rec='';
   if(!notes.length)rec='No results saved yet — play Titration or run the DNA Purity experiment, then save the result to your Notebook.';
   else if(!lastResult)rec='Your Notebook has notes but no experiment results yet — finish a guided experiment and save its result.';
   else if(!upcoming.length)rec='Nothing scheduled — add your next lab session in Calendar so preparation shows up here.';
   else rec='You are on track. Next: open the Lab Concepts library for the idea behind your next lab.';
   function noteDate(n){try{return new Date(n.date).toLocaleDateString(undefined,{month:'short',day:'numeric'});}catch(e){return '';}}
   host.innerHTML=
   '<div class="card dash-card"><h3>Continue</h3>'+(lastResult
     ?'<p><strong>'+escHtml(lastResult.title)+'</strong></p><p class="muted">Saved '+escHtml(noteDate(lastResult))+'</p><div class="row"><button class="btn primary" data-dash-goto="'+(/Play Lab/.test(lastResult.title)?'play':'experiments')+'">'+(/Play Lab/.test(lastResult.title)?'Back to Play Lab →':'Back to Experiments →')+'</button></div>'
     :'<p class="muted">No experiment or game result saved yet.</p><div class="row"><button class="btn primary" data-dash-goto="play">Play Titration →</button><button class="btn" data-dash-goto="experiments">Try an experiment</button></div>')+'</div>'+
   '<div class="card dash-card"><h3>Upcoming sessions</h3>'+(upcoming.length
     ?'<ul class="dash-list">'+upcoming.slice(0,3).map(function(e){return '<li><strong>'+escHtml(e.title)+'</strong> <span class="muted">'+escHtml(fmtDay(e.date))+(e.time?' · '+escHtml(e.time):'')+'</span></li>';}).join('')+'</ul><button class="btn" data-dash-goto="work" data-dash-sub="calendar">Open Calendar →</button>'
     :'<p class="muted">No upcoming sessions. Add a lab, lecture or deadline in Calendar.</p><button class="btn" data-dash-goto="work" data-dash-sub="calendar">Open Calendar →</button>')+'</div>'+
   '<div class="card dash-card"><h3>Your Notebook</h3>'+(notes.length
     ?'<ul class="dash-list">'+notes.slice(0,3).map(function(n){return '<li><strong>'+escHtml(n.title)+'</strong> <span class="muted">'+escHtml(noteDate(n))+'</span></li>';}).join('')+'</ul><p class="muted">'+notes.length+' note'+(notes.length===1?'':'s')+' saved.</p><button class="btn" data-dash-goto="work" data-dash-sub="notebook">Open Notebook →</button>'
     :'<p class="muted">Nothing saved yet — results you save from instruments, games and experiments land here.</p><button class="btn" data-dash-goto="work" data-dash-sub="notebook">Open Notebook →</button>')+'</div>'+
   '<div class="card dash-card"><h3>Progress</h3>'+
     '<p>Guided experiments with a saved result: <strong>'+expCount+' / 10</strong></p><div class="progress" role="progressbar" aria-valuenow="'+Math.round(expCount/10*100)+'" aria-valuemin="0" aria-valuemax="100" aria-label="Guided experiments completed"><i style="width:'+(expCount*10)+'%"></i></div>'+
     '<p>Profile: <strong>'+profFilled+' / 4</strong> fields filled · <strong>'+state.xp+' XP</strong> · Level '+(1+Math.floor(state.xp/100))+(streak?' · 🔥 '+streak+'-day streak':'')+'</p>'+
     (recentIns.length?'<p class="muted">Recently used: '+recentIns.map(function(id){return escHtml(INS_NAMES[id]||id);}).join(', ')+'</p>':'<p class="muted">No instruments used yet — open the Virtual Lab to start.</p>')+
     '<p class="muted"><strong>Recommended:</strong> '+escHtml(rec)+'</p></div>';
   host.querySelectorAll('[data-dash-goto]').forEach(function(b){b.addEventListener('click',function(){show(b.dataset.dashGoto,b.dataset.dashSub);});});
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
  ['🔬','Virtual Lab','12 simulated instruments — titration and chromatography beside PCR, gels and the microscope.','lab',''],
  ['🎮','Play Lab','10 drag-and-drop bench games — titration, Gram staining, PCR setup, dilution and plating.','play',''],
  ['🧪','Guided Experiments','10 step-by-step experiments with real calculations — qPCR, DNA purity, enzyme kinetics, Bradford.','experiments',''],
  ['🧬','Molecular View','17 animated diagrams — replication, PCR, titration, the gel, mitosis and more.','learn','mol-stage'],
  ['📚','Lab Concepts','Concepts and techniques across every bio major, each linked to the tool that teaches it.','concepts',''],
  ['🧮','Scientific Toolkit','Molarity, dilutions, RCF, Beer–Lambert, stoichiometry and yield — with working shown.','learn','toolkit'],
  ['📊','Results Analyzer','Compare your real results with your expected ones.','analyse','results-analyzer-soon'],
  ['💻','R Code Lab','Real R in your browser — ΔΔCt, standard curves, gel sizing and t-tests.','analyse','r-lab'],
  ['📄','Manual-to-Lab','Turn your lab manual into a virtual lab. Live now, rule-based, nothing invented.','manuals',''],
  ['✨','Lab AI','Your future lab partner — an assistant built for lab science.','labai',''],
  ['📓','My Workspace','Notebook, projects, calendar and profile — your saved work in one place.','work','']
 ].map(([ic,t,d,s,sub])=>`<div class="card feature-card"><div class="feature-ico" aria-hidden="true">${ic}</div><h3>${t}</h3><p>${d}</p>${(t==='Lab AI'||t==='Results Analyzer')?'<p><span class="badge concept-nosim">Coming soon</span></p>':''}${t==='Lab Concepts'?'<p><span class="badge concept-sim">New</span></p>':''}<button class="btn" data-nav="${s}"${sub?` data-sub="${sub}"`:''}>Open →</button></div>`).join('');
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
})();
