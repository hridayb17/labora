// Labora core — state, navigation, Notebook (localStorage), XP, drag helper.
// Version shown in the footer so a live check can confirm which build is deployed.
window.LABORA_VERSION = '1.3.5';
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
function save(){state.updatedAt=Date.now();localStorage.setItem(KEY,JSON.stringify(state)); renderXP(); if(window.LaboraAuth)LaboraAuth.scheduleSync();}
// Replace local state with the server copy after login (server wins on
// conflict — see auth.js / README). Re-renders everything that reads state.
function applyServerState(data){const clean={...def,...data};if(window.LaboraAuth)LaboraAuth._applying=true;Object.keys(state).forEach(k=>delete state[k]);Object.assign(state,clean);save();if(window.LaboraAuth)LaboraAuth._applying=false;renderXP();if(window.LaboraWork)LaboraWork.render();if(window.Labora&&Labora.renderCalendar)Labora.renderCalendar();}
var toastTimer=null;
function toast(m){const t=document.getElementById('toast');if(!t)return;t.textContent=m;t.style.display='block';if(toastTimer)clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.style.display='none',2600);}
function renderXP(){const el=document.getElementById('xp-badge');if(el)el.textContent=`${state.xp} XP · Level ${1+Math.floor(state.xp/100)}`;}
function addXP(n){state.xp+=n;save();toast(`+${n} XP`);}
function saveNote(title,body){state.notes.unshift({title,body,date:new Date().toISOString()});save();toast('Saved to Notebook');if(window.LaboraWork)LaboraWork.render();}
function el(html){const d=document.createElement('div');d.innerHTML=html.trim();return d.firstElementChild;}
function show(sec,sub){document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));const s=document.getElementById('sec-'+sec);if(s)s.classList.add('active');window.scrollTo(0,0);
 // Self-heal: if Learn/Analyze content never rendered (init interrupted
 // or a module failed), render it now instead of showing empty headings.
 if(sec==='analyse'||sec==='learn'){try{var m=window.LaboraAnalyse;var empty=['#gel-scan','#r-lab','#mol-list','#toolkit','#quiz'].some(function(sel){var h=document.querySelector(sel);return h&&!h.innerHTML.trim();});if(m&&m.render&&empty)m.render();}catch(e){console.error('Labora: Analyse re-render failed',e);}}
 // data-sub="calendar"/"profile" (and the home "Open Calendar" button):
 // land on that section instead of the top of the My work page.
 if(sub){const t=document.getElementById(sub);if(t)setTimeout(()=>t.scrollIntoView({behavior:'smooth',block:'start'}),30);}}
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
function init(){
 renderXP();
 document.querySelectorAll('[data-nav]').forEach(b=>b.addEventListener('click',()=>{show(b.dataset.nav,b.dataset.sub); if(b.dataset.sub==='calendar'&&Labora.renderCalendar)Labora.renderCalendar();}));
 document.getElementById('mode-beginner').onclick=()=>setMode('beginner');
 document.getElementById('mode-expert').onclick=()=>setMode('expert');
 setMode(state.mode||'beginner',true);
 const hc=document.getElementById('home-cards');
 if(hc){hc.innerHTML=[['Play Lab','7 drag-and-drop bench games','play'],['Virtual Lab','12 simulated instruments','lab'],['Experiments','10 guided experiments','experiments'],['Analyze','Gel Scan + R Code Lab','analyse']].map(([t,d,s])=>`<div class="card"><h3>${t}</h3><p>${d}</p><button class="btn" data-nav="${s}">Open →</button></div>`).join('');
 hc.querySelectorAll('[data-nav]').forEach(b=>b.addEventListener('click',()=>show(b.dataset.nav)));}
 // Render each module in isolation: one module throwing must never blank
 // out the rest (that is how Learn + Analyze both ended up empty on a
 // real user's browser while working in a fresh one). Errors are logged
 // to the console instead of stopping init.
 [['LaboraPlay','render'],['LaboraInstruments','render'],['LaboraExperiments','render'],['LaboraAnalyse','render'],['LaboraWork','render']].forEach(function(pair){
   try{var m=window[pair[0]];if(m&&m[pair[1]])m[pair[1]]();}catch(e){console.error('Labora: '+pair[0]+'.'+pair[1]+' failed',e);}
 });
}
function setMode(m,silent){state.mode=m;save();document.getElementById('mode-beginner').classList.toggle('active',m==='beginner');document.getElementById('mode-expert').classList.toggle('active',m==='expert');document.body.dataset.mode=m;if(!silent)toast(m==='beginner'?'Beginner mode — simple, guided':'Experienced mode — full tools');}
window.Labora={state,save,toast,addXP,saveNote,el,show,makeDraggable,dropZone,init,renderXP,setMode,applyServerState};
})();
