// Labora core — state, navigation, Notebook (localStorage), XP, drag helper.
// Contract for modules: each module exposes Labora.renderXxx() called from Labora.init().
// Modules may use: Labora.state, Labora.save(), Labora.addXP(n), Labora.saveNote(title, body),
// Labora.toast(msg), Labora.el(html) -> element, Labora.makeDraggable(el, data), Labora.dropZone(el, onDrop).
(function(){
const KEY='labora-v1';
const def={xp:0,mode:'beginner',notes:[],projects:[],profile:{name:'',program:'Molecular Biology & Genetics',university:'University of Guelph',interests:''},events:[],progress:{},updatedAt:0};
let state; try{state=JSON.parse(localStorage.getItem(KEY))||def}catch(e){state=def}
state={...def,...state};
function save(){state.updatedAt=Date.now();localStorage.setItem(KEY,JSON.stringify(state)); renderXP(); if(window.LaboraAuth)LaboraAuth.scheduleSync();}
// Replace local state with the server copy after login (server wins on
// conflict — see auth.js / README). Re-renders everything that reads state.
function applyServerState(data){const clean={...def,...data};if(window.LaboraAuth)LaboraAuth._applying=true;Object.keys(state).forEach(k=>delete state[k]);Object.assign(state,clean);save();if(window.LaboraAuth)LaboraAuth._applying=false;renderXP();if(window.LaboraWork)LaboraWork.render();if(window.Labora&&Labora.renderCalendar)Labora.renderCalendar();}
function toast(m){const t=document.getElementById('toast');t.textContent=m;t.style.display='block';setTimeout(()=>t.style.display='none',2600);}
function renderXP(){const el=document.getElementById('xp-badge');if(el)el.textContent=`${state.xp} XP · Level ${1+Math.floor(state.xp/100)}`;}
function addXP(n){state.xp+=n;save();toast(`+${n} XP`);}
function saveNote(title,body){state.notes.unshift({title,body,date:new Date().toISOString()});save();toast('Saved to Notebook');}
function el(html){const d=document.createElement('div');d.innerHTML=html.trim();return d.firstElementChild;}
function show(sec){document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));const s=document.getElementById('sec-'+sec);if(s)s.classList.add('active');window.scrollTo(0,0);}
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
 document.querySelectorAll('[data-nav]').forEach(b=>b.addEventListener('click',()=>{show(b.dataset.nav); if(b.dataset.sub==='calendar'&&Labora.renderCalendar)Labora.renderCalendar();}));
 document.getElementById('mode-beginner').onclick=()=>setMode('beginner');
 document.getElementById('mode-expert').onclick=()=>setMode('expert');
 setMode(state.mode||'beginner');
 const hc=document.getElementById('home-cards');
 if(hc)hc.innerHTML=[['Play Lab','7 drag-and-drop bench games','play'],['Virtual Lab','12 simulated instruments','lab'],['Experiments','10 guided experiments','experiments'],['Analyse','Gel Scan + R Code Lab','analyse']].map(([t,d,s])=>`<div class="card"><h3>${t}</h3><p>${d}</p><button class="btn" data-nav="${s}">Open →</button></div>`).join('');
 hc.querySelectorAll('[data-nav]').forEach(b=>b.addEventListener('click',()=>show(b.dataset.nav)));
 if(window.LaboraPlay)LaboraPlay.render(); if(window.LaboraInstruments)LaboraInstruments.render();
 if(window.LaboraExperiments)LaboraExperiments.render(); if(window.LaboraAnalyse)LaboraAnalyse.render();
 if(window.LaboraWork)LaboraWork.render();
}
function setMode(m){state.mode=m;save();document.getElementById('mode-beginner').classList.toggle('active',m==='beginner');document.getElementById('mode-expert').classList.toggle('active',m==='expert');document.body.dataset.mode=m;toast(m==='beginner'?'Beginner mode — simple, guided':'Experienced mode — full tools');}
window.Labora={state,save,toast,addXP,saveNote,el,show,makeDraggable,dropZone,init,renderXP,setMode,applyServerState};
})();
