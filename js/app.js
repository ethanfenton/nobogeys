/* =====================================================================
   NoBogeys · app.js  (design team)
   All UI. Depends on NBCore (core.js), NBStore (storage.js), NBMap (map.js).
   Sections:
     0 utils · 1 state + boot · 2 theme/prefs · 3 tabs · 4 round model
     5 play screen · 6 score sheet · 7 club / hazard / hole sheets · 8 voice
     9 GPS · 10 scorecard + finish · 11 stats · 12 setup + course library
     13 GolfKit loader · 14 demo course · 15 sheets + toast
   ===================================================================== */
(function(){
'use strict';

/* ---------- 0. UTILS ---------- */
const $=id=>document.getElementById(id);
const qa=(s,r=document)=>Array.from(r.querySelectorAll(s));
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const ic=(name,cls='ic')=>`<svg class="${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const R=v=>v==null||isNaN(v)?null:Math.round(v);
const dash=v=>v==null?'–':v;
const fmtDate=s=>{if(!s)return'';const d=new Date(typeof s==='number'?s:String(s).length<=10?s+'T12:00':s);return isNaN(d)?'':d.toLocaleDateString(undefined,{month:'short',day:'numeric',year:d.getFullYear()===new Date().getFullYear()?undefined:'numeric'})};
const fmtBytes=b=>b==null?'':b<1e6?Math.max(1,Math.round(b/1e3))+' KB':(b/1e6).toFixed(b<1e7?1:0)+' MB';
const C=()=>window.NBCore;
const safe=p=>Promise.resolve(p).catch(e=>{console.warn(e);return null});

/* ---------- 1. STATE + BOOT ---------- */
const ME='me';
const CLUBS=['Driver','3 wood','5 wood','Hybrid','4 iron','5 iron','6 iron','7 iron','8 iron','9 iron','PW','GW','SW','LW','Putter'];
let course=null,round=null,cur=1,rounds=[],me=null,measure=null,view='play',undo=[],gpsErr='Finding GPS…',dismissed={},mapView='hole',mapOK=false,shownKey='';

/* iOS home-screen apps (black-translucent status bar) can report a layout viewport shorter than the screen by about the
   status-bar height, leaving a blank band under the tab bar. Measure it and let the app/tab bar/sheets extend over it. */
function fixViewport(){const sa=navigator.standalone===true||(window.matchMedia&&matchMedia('(display-mode: standalone)').matches);
  const portrait=innerHeight>=innerWidth,sh=portrait?Math.max(screen.height,screen.width):Math.min(screen.height,screen.width),gap=sa?Math.round(sh-innerHeight):0;
  const g=gap>=20&&gap<140?gap:0;document.documentElement.style.setProperty('--gapb',g+'px');document.documentElement.classList.toggle('has-gap',g>0)}
fixViewport();addEventListener('resize',fixViewport);addEventListener('orientationchange',()=>setTimeout(fixViewport,300));
async function boot(){
  if(!window.NBCore||!window.NBStore){document.body.insertAdjacentHTML('beforeend','<p style="position:fixed;inset:auto 20px 50% 20px;text-align:center;color:#fff">NoBogeys could not start: a script failed to load. Reload the page.</p>');return}
  try{await NBStore.ready}catch(e){console.warn('store ready failed',e)}
  applyTheme(NBStore.pref('theme',''));
  course=normCourse(await safe(NBStore.activeCourse()));
  round=sanitizeRound(await safe(NBStore.getRound()));
  rounds=((await safe(NBStore.listRounds()))||[]).map(sanitizeRound);
  cur=+NBStore.pref('hole',1)||1;
  if(course)cur=Math.min(Math.max(1,cur),course.holes.length);
  let bootMsg='';
  /* a round whose courseId is missing or stale (old data) but whose holes fit the active course belongs to it */
  if(course&&round&&!sameId(round.courseId,course.id)&&hasScores(round)){const known=round.courseId!=null&&await safe(NBStore.getCourse(round.courseId));
    const fits=Object.keys(round.scores[ME]||{}).every(n=>course.holes.some(h=>h.n===+n));
    if(!known&&fits){round.courseId=course.id;round.courseName=course.name;safe(NBStore.saveRound(round))}}
  /* a new day: an old round goes to Stats and today starts clean. A round from last night stays open until 6am (late finishes). */
  const stale=d=>{if(!d||d===today())return false;const t=new Date(d+'T00:00:00'),n=new Date(),days=Math.round((new Date(today()+'T00:00:00')-t)/864e5);return !(days===1&&n.getHours()<6)};
  if(course&&round&&(stale(round.date)||!sameId(round.courseId,course.id))){
    const od=round.date,had=round.scores&&Object.values(round.scores[ME]||{}).some(s=>s&&s.score!=null),kept=await archiveRound();
    newRound();if(had)bootMsg=(kept?`Your ${fmtDate(od)} round is saved in Stats. `:'')+'New round ready at hole 1.'}
  initSetupFields();
  mountMap();
  startGPS();
  show('play');
  if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
  const mr=NBStore.migrationReport;
  if(mr&&mr.migrated&&(mr.from||[]).length)toast(`Welcome to NoBogeys. ${course?esc(cname())+' and your rounds came along':'Your data came along'}, nothing re-downloaded.${bootMsg?' '+esc(bootMsg):''}`,{ms:3200});
  else if(bootMsg)toast(esc(bootMsg),{ms:4500});
}

/* ---------- 2. THEME / PREFS ---------- */
function applyTheme(t){document.documentElement.dataset.theme=t==='sun'?'sun':'';
  document.querySelector('meta[name=theme-color]').content=t==='sun'?'#FAFAF7':'#0D1210';
  if($('sunToggle'))$('sunToggle').checked=t==='sun';if(mapOK)NBMap.redraw()}
const prof=()=>NBStore.pref('me',{name:'',hcp:''})||{name:'',hcp:''};

/* ---------- 3. TABS ---------- */
function show(v){
  if(view!==v){$('toast').classList.add('hide');$('shotBar').classList.add('hide')}view=v;$('app').dataset.view=v;
  for(const s of['play','card','stats','setup'])$('v'+s[0].toUpperCase()+s.slice(1)).classList.toggle('hide',s!==v);
  qa('#tabs button').forEach(b=>b.dataset.v===v?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current'));
  if(v==='play'){renderPlay();if(mapOK)requestAnimationFrame(()=>NBMap.redraw())}
  if(v==='card')renderCard();
  if(v==='stats')renderStats();
  if(v==='setup')renderSetup();
}
qa('#tabs button').forEach(b=>b.onclick=()=>show(b.dataset.v));

/* ---------- 4. ROUND MODEL ---------- */
/* make any stored/imported/GolfKit course safe to render: numeric hole numbers, numeric par/yards/si, a name */
const numOr=v=>typeof v==='number'&&isFinite(v)?v:(typeof v==='string'&&v.trim()!==''&&isFinite(+v)?+v:null);
function normCourse(c){if(!c||!Array.isArray(c.holes))return c||null;
  c.name=String(c.name||'Course');
  c.holes.forEach((h,i)=>{h.n=numOr(h.n)??i+1;h.par=numOr(h.par);h.yards=numOr(h.yards);h.si=numOr(h.si)});return c}
const cname=(c=course)=>String((c&&c.name)||'Course').replace(/\s*\(.*\)$/,'');
const sameId=(a,b)=>a!=null&&b!=null&&String(a)===String(b);
const baseHole=(n=cur)=>course&&course.holes.find(h=>+h.n===+n);
/* the hole as played today: tee-set card numbers + tee spot, and a manual tee move (round first, then course) */
function teeSetName(){return(round&&round.tee)||(course&&NBStore.pref('tee:'+course.id,null))||(course&&course.tee)||''}
function teeOverride(n){const r=round&&round.teeOverrides&&round.teeOverrides[n];if(r)return{...r,scope:'round'};const c=course&&course.teeOverrides&&course.teeOverrides[n];return c?{...c,scope:'course'}:null}
function hole(n=cur){const b=baseHole(n);if(!b)return null;const name=teeSetName(),ts=name&&course.teeSets&&course.teeSets[name]&&course.teeSets[name].holes&&course.teeSets[name].holes[b.n],ov=teeOverride(b.n);
  if(!ts&&!ov)return b;const h={...b};
  if(ts){if(numOr(ts.par)!=null)h.par=numOr(ts.par);if(numOr(ts.yards)!=null)h.yards=numOr(ts.yards);if(numOr(ts.si)!=null)h.si=numOr(ts.si);if(ts.tee)h.tee=ts.tee}
  if(ov)h.tee={lat:ov.lat,lon:ov.lon};
  if(h.tee!==b.tee&&h.tee){h.line=b.line&&b.line.length>1?[h.tee,...b.line.slice(1)]:(b.center?[h.tee,b.center]:[]);h.teeMoved=!!ov}
  return h}
const hasScores=r=>!!(r&&r.scores&&Object.values(r.scores[ME]||{}).some(s=>s&&s.score!=null));
const hasShots=r=>!!(r&&r.scores&&Object.values(r.scores[ME]||{}).some(s=>s&&s.shots&&s.shots.length));
const pars=()=>Object.fromEntries((course?course.holes:[]).map(h=>[h.n,hole(h.n).par]));
function newRound(){const p=prof();
  /* last line of defence: an unsaved round with scores is filed under Stats before anything replaces it */
  if(round&&hasScores(round)&&!isSaved()){const c=course&&sameId(round.courseId,course.id)?course:null,r=JSON.parse(JSON.stringify(round));
    if(c){r.pars=Object.fromEntries(c.holes.map(h=>[h.n,h.par]));r.centers=Object.fromEntries(c.holes.map(h=>[h.n,h.center]));r.sis=Object.fromEntries(c.holes.map(h=>[h.n,h.si??null]))}
    r.pars=r.pars||{};rounds=rounds.filter(x=>x.id!==r.id).concat(r);safe(NBStore.saveFinishedRound(r))}
  round={id:'r'+Date.now(),date:today(),courseId:course.id,courseName:course.name,tee:NBStore.pref('tee:'+course.id,null)||course.tee||'',players:[{id:ME,name:p.name||'Me',hcp:p.hcp||''}],scores:{[ME]:{}}};
  cur=1;undo=[];persist()}
function ensureRound(){if(course&&(!round||!sameId(round.courseId,course.id)||!round.scores||!round.scores[ME]))newRound()}
function S(n=cur){const sc=round.scores[ME];return sc[n]||(sc[n]={score:null,putts:null,fw:null,pen:0,shots:[]})}
const peek=(n=cur)=>(round&&round.scores[ME][n])||{};
const isSaved=()=>!!(round&&rounds.some(r=>r.id===round.id));
function finishedCopy(c=course){const r=JSON.parse(JSON.stringify(round));
  r.pars=Object.fromEntries(c.holes.map(h=>[h.n,(c===course?hole(h.n):h).par]));r.centers=Object.fromEntries(c.holes.map(h=>[h.n,h.center]));
  r.sis=Object.fromEntries(c.holes.map(h=>[h.n,h.si??null]));   // stroke index per hole: needed later for handicap strokes / skins
  return r}
/* edits to a round that is already saved (fixing hole 3 after Finish) update the saved copy too */
function persist(){if(round){if(typeof deriveFw==='function')for(const n of Object.keys(round.scores[ME]||{}))deriveFw(+n);safe(NBStore.saveRound(round));if(isSaved()&&course&&round.courseId===course.id)safe(NBStore.saveFinishedRound(finishedCopy()))}NBStore.setPref('hole',cur)}
/* before anything replaces the current round (new round, other course, demo, import, new day), file it under Stats */
async function archiveRound(){
  if(!round||!round.scores||isSaved())return false;
  const c=course&&sameId(round.courseId,course.id)?course:normCourse(await safe(NBStore.getCourse(round.courseId)));if(!c){if(!hasScores(round)&&!hasShots(round))return false;const r=JSON.parse(JSON.stringify(round));r.pars=r.pars||{};await safe(NBStore.saveFinishedRound(r));rounds=((await safe(NBStore.listRounds()))||rounds).map(sanitizeRound);return true}
  const pp=Object.fromEntries(c.holes.map(h=>[h.n,h.par]));if(!C().summary(round.scores[ME]||{},pp).thru&&!hasShots(round))return false;   // shots alone are worth keeping (club distances)
  await safe(NBStore.saveFinishedRound(finishedCopy(c)));rounds=((await safe(NBStore.listRounds()))||rounds).map(sanitizeRound);return true}
function snap(){undo.push(JSON.stringify(round));if(undo.length>60)undo.shift()}
function change(fn,n=cur){snap();const s=S(n);if(!s.shots)s.shots=[];fn(s);persist();renderAll()}
function doUndo(){const s=undo.pop();if(!s){toast('Nothing to undo');return false}round=JSON.parse(s);if(typeof invalidateModels==='function')invalidateModels();persist();renderAll();return true}
function renderAll(){if(view==='play')renderPlay();if(view==='card')renderCard();if(!$('scoreSheet').classList.contains('hide'))renderScoreSheet();if(!$('clubSheet').classList.contains('hide'))renderShotSheet()}

/* ---- untrusted data guards: voice actions (server), stored rounds (storage), anything rendered as HTML ---- */
const intIn=(v,lo,hi)=>{const n=typeof v==='number'?v:typeof v==='string'&&/^\s*-?\d+\s*$/.test(v)?+v:NaN;return Number.isInteger(n)&&n>=lo&&n<=hi?n:null};
const FW_OK=['hit','left','right'];
const ENUMS={lie:['tee','fairway','first-cut','rough','deep-rough','fescue','sand','hardpan','divot','pine-straw','other'],slope:['flat','uphill','downhill','ball-above','ball-below'],
  shotType:['full','partial','punch','chip','layup','recovery'],wind:['none','into','down','left-to-right','right-to-left'],mishit:['thin','fat','top','shank','toe','heel'],intended:['draw','fade','straight'],
  shape:['slice','hook','push','pull','straight'],penalty:['hazard','ob','unplayable','lost']};
const str=(v,n)=>typeof v==='string'?v.replace(/[\u0000-\u001f]/g,' ').slice(0,n):undefined;
function cleanCtx(c){if(!c||typeof c!=='object')return{};const o={};
  if(typeof c.exclude==='boolean')o.exclude=c.exclude;if(typeof c.obstruction==='boolean')o.obstruction=c.obstruction;
  if(typeof c.weight==='number'&&isFinite(c.weight))o.weight=Math.max(0,Math.min(1,c.weight));
  for(const k in ENUMS)if(ENUMS[k].includes(c[k]))o[k]=c[k];
  for(const[k,n]of[['reason',80],['note',300],['transcript',400]]){const s=str(c[k],n);if(s)o[k]=s}return o}
function canonClub(c){if(typeof c!=='string')return null;const k=D()&&D().canon?D().canon(c):c;return allClubs().includes(k)?k:null}
function sanitizeActions(list){const N=course?course.holes.length:18,out=[];
  for(const a of Array.isArray(list)?list.slice(0,8):[]){if(!a||typeof a!=='object')continue;
    switch(a.type){
      case 'shot':{const c=canonClub(a.club);if(c)out.push({type:'shot',club:c});break}
      case 'score':{const v=intIn(a.score,1,15);if(v!=null)out.push({type:'score',score:v});break}
      case 'putts':{const v=intIn(a.n,0,6);if(v!=null)out.push({type:'putts',n:v});break}
      case 'penalty':{const v=intIn(a.n,1,2);if(v!=null)out.push({type:'penalty',n:v,kind:['hazard','ob','unplayable','lost'].includes(a.kind)?a.kind:'hazard'});break}
      case 'fairway':if(FW_OK.includes(a.value))out.push({type:'fairway',value:a.value});break;
      case 'nav':{const h=intIn(a.hole,1,N),d=intIn(a.delta,-1,1);if(h!=null)out.push({type:'nav',hole:h});else if(d)out.push({type:'nav',delta:d});break}
      case 'undo':out.push({type:'undo'});break;
      case 'note':out.push({type:'note',target:a.target==='current'?'current':'last',ctx:cleanCtx(a.ctx)});break;
      case 'aim':{const w=str(a.where,20);if(w&&/^[a-z-]+$/.test(w))out.push({type:'aim',where:w});break}
      case 'unknown':{const s=str(a.say,120);if(s)out.push({type:'unknown',say:s});break}}}
  return out}
/* stored rounds: numbers are numbers, fairway is an enum (guards everything rendered from storage) */
function sanitizeRound(r){if(!r||!r.scores||typeof r.scores!=='object')return r;
  for(const pid in r.scores){const sc=r.scores[pid];if(!sc||typeof sc!=='object')continue;
    for(const n in sc){const s=sc[n];if(!s||typeof s!=='object'){delete sc[n];continue}
      s.score=intIn(s.score,1,20);s.putts=intIn(s.putts,0,9);s.pen=intIn(s.pen,0,9)||0;if(!FW_OK.includes(s.fw))s.fw=null;
      s.shots=Array.isArray(s.shots)?s.shots.filter(x=>x&&typeof x==='object').map(x=>{x.club=typeof x.club==='string'?x.club.slice(0,24):null;x.ctx=Object.assign({},x.ctx&&typeof x.ctx==='object'?x.ctx:{},cleanCtx(x.ctx));return x}):[]}}
  if(r.pars)for(const n in r.pars)r.pars[n]=intIn(r.pars[n],2,7);return r}

/* commands from the basic parser (NBCore.parseCommand shape) -> same action pipeline as smart voice */
function cmdToActions(c){const a=[];if(!c)return a;if(c.undo)return[{type:'undo'}];
  if(c.club)a.push({type:'shot',club:c.club});if(c.score!=null)a.push({type:'score',score:c.score});if(c.putts!=null)a.push({type:'putts',n:c.putts});
  if(c.pen!=null)a.push({type:'penalty',n:c.pen});if(c.fw)a.push({type:'fairway',value:c.fw});if(c.nav)a.push({type:'nav',delta:c.nav});if(c.goto)a.push({type:'nav',hole:c.goto});return a}
function apply(cmd,src){applyActions(cmdToActions(cmd),src)}

/* ---------- 5. PLAY SCREEN ---------- */
function go(n,dir){
  if(!course)return;const N=course.holes.length;const t=Math.min(N,Math.max(1,n));if(t===cur&&dir!==0)return;
  const d=t>cur?'l':'r';cur=t;mapView='hole';NBStore.setPref('hole',cur);
  const bar=$('holebar');bar.classList.remove('swipe-l','swipe-r');void bar.offsetWidth;bar.classList.add('swipe-'+d);
  renderAll();if(!$('scoreSheet').classList.contains('hide'))renderScoreSheet();
}
$('prevHole').onclick=()=>go(cur-1);
$('nextHole').onclick=()=>go(cur+1);
/* swipe left/right on the hole bar or score-sheet header to change hole */
function swipeNav(el){let x0=null,y0=0,t0=0;
  el.addEventListener('pointerdown',e=>{x0=e.clientX;y0=e.clientY;t0=Date.now()});
  el.addEventListener('pointerup',e=>{if(x0==null)return;const dx=e.clientX-x0,dy=e.clientY-y0;x0=null;
    if(Math.abs(dx)>40&&Math.abs(dx)>Math.abs(dy)*1.4&&Date.now()-t0<700){el.dataset.swiped='1';setTimeout(()=>delete el.dataset.swiped,50);go(cur+(dx<0?1:-1))}});
  el.addEventListener('pointercancel',()=>x0=null)}
swipeNav($('holebar'));swipeNav($('ssHead'));
$('holeBtn').onclick=()=>{if($('holebar').dataset.swiped||!course)return;renderHoleGrid();openSheet('holeSheet')};

function mountMap(){
  if(!window.NBMap){$('mapFallback').textContent='Map unavailable: js/map.js did not load.';$('mapFallback').classList.remove('hide');return}
  /* keep the hole clear of the floating chrome: top bar above, distance card + action bar below */
  const H=window.innerHeight,hb=$('holebar').getBoundingClientRect(),ab=$('actionbar').getBoundingClientRect();
  const padTop=Math.round((hb.bottom||74)+30),padBottom=Math.round(H-(ab.top||H-130)+8);
  try{NBMap.mount($('map'),{tileURL:u=>NBStore.tileURL(u),cacheTile:u=>NBStore.cacheTile(u),padTop,padBottom,padSide:18,labelAvoid:()=>{const r=$('rail');return r?[r.getBoundingClientRect()]:[]},onMeasure:m=>{
      const ko=o=>o?o.kind+o.lat.toFixed(6)+o.lon.toFixed(6):'',moved=ko(m.origin)!==ko(measure&&measure.origin);
      const tk=x=>x&&x.target?x.target.lat.toFixed(6)+x.target.lon.toFixed(6):'',tmoved=tk(m)!==tk(measure);
      measure=m;if(pickRes&&m.mode==='target'&&m.target){const f=pickRes;f(m.target);setTimeout(()=>{try{NBMap.resetMeasure()}catch(e){}},0);return}renderMeasure();if(moved&&view==='play'&&course){renderRF();renderStrip()}if((moved||tmoved)&&view==='play'&&course)renderDisp()}});mapOK=true}
  catch(e){console.warn('map mount failed',e);$('mapFallback').textContent='Map failed to start.';$('mapFallback').classList.remove('hide')}
}
function syncMap(){
  if(!mapOK||!course)return;const h=hole();if(!h)return;const key=course.id+':'+cur+':'+(h.tee?h.tee.lat.toFixed(6)+','+h.tee.lon.toFixed(6):'');
  if(key!==shownKey){shownKey=key;measure=null;try{NBMap.showHole(h);if(NBMap.measure)measure=NBMap.measure()}catch(e){console.warn(e)}renderMeasure()}
  try{NBMap.setShots(peek().shots||[])}catch(e){}
}
/* the map decides where measuring starts (you, the tee, or a dragged marker); the rangefinder and hazards
   use the same origin so the big number always matches the line on the map */
const mOrigin=()=>measure&&measure.origin;
/* is the PLAYER on this hole? The map decides (NBMap.measure().onHole when available); fallback mirrors map.js's rule */
function playerOn(){
  if(measure&&typeof measure.onHole==='boolean')return measure.onHole;
  if(mapOK&&NBMap.measure){try{const m=NBMap.measure();if(m&&typeof m.onHole==='boolean')return m.onHole}catch(e){}}
  const h=hole();if(!me||!h||!h.center)return false;const Y=C().yards,dp=Y(me,h.center);if(dp>650)return false;if(!h.tee)return true;
  const L=Y(h.tee,h.center);if(dp>L+100)return false;const ky=110540,kx=111320*Math.cos(C().toRad(h.center.lat));
  const ax=(h.center.lon-h.tee.lon)*kx,ay=(h.center.lat-h.tee.lat)*ky,px=(me.lon-h.tee.lon)*kx,py=(me.lat-h.tee.lat)*ky,t=Math.max(0,Math.min(1,(px*ax+py*ay)/((ax*ax+ay*ay)||1)));
  return Math.hypot(px-ax*t,py-ay*t)*1.09361<=120}
const onHole=()=>{const o=mOrigin();if(o&&o.kind!=='custom')return o.kind==='me';return playerOn()};
const origin=()=>mOrigin()||(onHole()?me:(hole()||{}).tee);

function renderPlay(){
  const has=!!(course&&course.holes&&course.holes.length);
  $('vPlay').classList.toggle('no-course',!has);$('emptyPlay').classList.toggle('hide',has);
  if(!has)return;
  ensureRound();const h=hole()||course.holes[0];
  /* header */
  $('hNum').textContent=cur;
  $('hPar').textContent=['Par '+(h.par??'–'),h.si?'HCP '+h.si:null].filter(Boolean).join(' · ');
  $('prevHole').disabled=cur<=1;$('nextHole').disabled=cur>=course.holes.length;
  const sm=C().summary(round.scores[ME],pars());
  $('tpVal').textContent=sm.thru?C().fmtToPar(sm.toPar):'E';$('tpVal').classList.toggle('under',sm.thru>0&&sm.toPar<0);
  $('tpThru').textContent=sm.thru?(sm.thru===course.holes.length?'final':'thru '+sm.thru):'thru 0';
  syncMap();renderRF();renderScoreBtn();renderStrip();renderDisp();renderShotDots();
}
/* top bar: the one big number, distance to the middle of the green from wherever measuring starts */
function renderRF(){
  const h=hole();if(!h)return;const o=origin(),ok=onHole(),kind=(mOrigin()||{}).kind||(ok?'me':'tee');
  const noMap=!h.center,c=noMap?R(h.yards):(o?R(C().yards(o,h.center)):null);
  $('rfC').textContent=dash(c);
  const dot=$('gpsDot');dot.className='dot'+(ok?' ok':me?'':' warn');dot.classList.toggle('hide',!ok&&!!me);
  $('rfNoteTxt').textContent=noMap?'card yds':kind==='me'?(me&&me.demo?'demo spot':'to middle'):kind==='custom'?'from marker':'from tee';
  checkHole();
}
function hazList(){const h=hole(),o=origin();if(!h||!o)return[];
  return[...C().hazards(o,h.center,h.bunkers||[],'Bunker'),...C().hazards(o,h.center,h.water||[],'Water')].sort((a,b)=>a.reach-b.reach)}
function renderMeasure(){
  const m=measure,on=!!(m&&(m.mode==='target'||(m.origin&&m.origin.kind==='custom')));
  $('vPlay').classList.toggle('measuring',on);$('resetBtn').classList.toggle('hide',!on);
  if(on&&!NBStore.pref('hintMeasure',false))NBStore.setPref('hintMeasure',true);
  $('hint').classList.toggle('hide',on||!!NBStore.pref('hintMeasure',false)||!course||!(m&&m.d0!=null));
}
$('resetBtn').onclick=()=>{if(mapOK)NBMap.resetMeasure()};
const realShots=s=>((s&&s.shots)||[]).filter(x=>x&&x.type!=='penalty');
const penStrokes=s=>((s&&s.shots)||[]).filter(x=>x&&x.type==='penalty').reduce((a,x)=>a+(intIn(x.strokes,0,4)||0),0);
/* score suggestion: tracked strokes + penalty strokes + putts (when putts weren't tracked as Putter shots), else par */
function suggestScore(s,h){const rs=realShots(s);if(!rs.length)return h.par||4;const putterTracked=rs.some(x=>x.club==='Putter');
  return rs.length+penStrokes(s)+(putterTracked?0:(s.putts||0))}
function renderScoreBtn(){
  const h=hole(),s=peek(),b=$('scoreBtn'),badge=$('sbVal'),n=realShots(s).length,pen=penStrokes(s);
  const extra=[n?`${n} shot${n===1?'':'s'}`:null,pen?`+${pen} pen`:null];
  if(s.score==null){b.classList.remove('done');badge.className='sb-badge num';badge.innerHTML=ic('plus');
    const miss=cur>1&&peek(cur-1).score==null&&Object.keys(round.scores[ME]).length>0;
    $('sbTitle').textContent=`Hole ${cur}`;$('sbSub').textContent=miss?`Hole ${cur-1}: no score`:['Enter score',...extra].filter(Boolean).join(' · ');return}
  b.classList.add('done');badge.className='sb-badge num mk '+markCls(s.score,h.par);badge.textContent=s.score;
  $('sbTitle').textContent=C().scoreName(s.score,h.par)||`Hole ${cur}`;
  $('sbSub').textContent=[`Hole ${cur}`,s.putts!=null?s.putts+' putt'+(s.putts===1?'':'s'):null,...extra].filter(Boolean).join(' · ');
}
$('scoreBtn').onclick=()=>{if(!course)return;sheetFrom='play';renderScoreSheet();openSheet('scoreSheet')};
function checkHole(){ // suggest the hole whose tee you're standing on
  const nb=$('nudge');if(!course||!me||me.demo){nb.classList.add('hide');return}
  let best=null,bd=1e9;for(const h of course.holes){const d=C().yards(me,h.tee);if(d!=null&&d<bd){bd=d;best=h}}
  if(best&&best.n!==cur&&bd<35&&!dismissed[best.n]){
    const sheetOpen=qa('.sheet').some(s=>!s.classList.contains('hide'));
    if(best.n===cur+1&&peek().score!=null&&!sheetOpen){const from=cur;dismissed[best.n]=1;nb.classList.add('hide');go(best.n);
      toast(`You're on the ${best.n} tee`,{action:`Back to ${from}`,onAction:()=>go(from)});return}
    nb.innerHTML=`${ic('loc')}On the ${best.n} tee <b>Go to ${best.n}</b>`;nb.onclick=()=>{dismissed[best.n]=1;go(best.n)};nb.classList.remove('hide')}
  else nb.classList.add('hide');
}
$('emptySetup').onclick=()=>{show('setup');setTimeout(()=>$('cq').focus(),50)};
$('emptyDemo').onclick=()=>loadDemo();

/* ---------- 6. SCORE SHEET ---------- */
const markCls=(s,p)=>s==null||p==null?'':s-p<=-2?'mk-eagle':s-p===-1?'mk-birdie':s-p===1?'mk-bogey':s-p>=2?'mk-double':'';
const SHORT={'-3':'Alb','-2':'Eagle','-1':'Birdie','0':'Par','1':'Bogey','2':'Double','3':'Triple'};
function renderScoreSheet(){
  const h=hole();if(!h)return;const s=peek();
  $('ssTitle').textContent='Hole '+cur;$('ssSub').textContent=[`Par ${h.par??'–'}`,h.yards?R(h.yards)+' yds':null,h.si?'HCP '+h.si:null].filter(Boolean).join(' · ');
  $('ssPrev').disabled=cur<=1;$('ssNext').disabled=cur>=course.holes.length;
  const sug=suggestScore(s,h),val=s.score??sug;
  $('scVal').textContent=val;$('scoreStep').classList.toggle('is-sug',s.score==null);
  $('scName').textContent=s.score==null?(realShots(s).length?'from tracked shots':'starts at par'):(C().scoreName(val,h.par)||'');
  $('scName').className=s.score==null?'':markCls(val,h.par).replace('mk-','sc-');
  $('ptVal').textContent=s.putts??'–';$('ptName').textContent=s.putts==null?'tap + or −':s.putts===1?'putt':'putts';$('puttStep').classList.toggle('is-sug',s.putts==null);
  const tn=teeSetName();$('teeLab').textContent=tn?tn+' tees':'Tees';$('teeMoved').classList.toggle('hide',!h.teeMoved);
  renderShotList();
  const last=cur>=course.holes.length,fromCard=sheetFrom==='card';
  $('ssDone').innerHTML=fromCard?`${ic('check')}${s.score==null?'Save '+val:'Done'}`:last?`Save ${val} · finish`:`Save ${val} · Hole ${cur+1} ${ic('chev-r')}`;
}
function stepScore(d){change(s=>{const h=hole();s.score=Math.max(1,Math.min(15,(s.score??suggestScore(s,h))+d))})}
function stepPutts(d){change(s=>{closeApproach(s);s.putts=s.putts==null?(d>0?2:1):Math.max(0,Math.min(6,s.putts+d))})}
$('scMinus').onclick=()=>stepScore(-1);$('scPlus').onclick=()=>stepScore(1);
$('ptMinus').onclick=()=>stepPutts(-1);$('ptPlus').onclick=()=>stepPutts(1);
$('ssPrev').onclick=()=>go(cur-1);
$('ssNext').onclick=()=>go(cur+1);
let sheetFrom='play';   // 'card' when a hole is opened from the scorecard: the main button just closes
$('ssDone').onclick=()=>{const n=cur,h=hole(n);if(peek(n).score==null)change(x=>{x.score=suggestScore(x,h)});const s=peek(n);closeSheets();if(sheetFrom==='card'){renderAll();return}
  if(n>=course.holes.length){finishRound();return}
  go(n+1);if(s.score!=null)toast(`Saved hole ${n}: ${s.score} · ${esc(C().scoreName(s.score,h.par)||'')}`,{action:'Edit',onAction:()=>{go(n);renderScoreSheet();openSheet('scoreSheet')}})};
$('ssMic').onclick=()=>listen();

/* ---------- 7. CLUB / HOLE SHEETS ---------- */

function renderHoleGrid(){
  const sc=round.scores[ME],holes=course.holes;
  const cell=h=>{const s=sc[h.n]&&sc[h.n].score;return`<button data-h="${h.n}" aria-current="${h.n===cur}" aria-label="Hole ${h.n}"><span class="num">${h.n}</span><small>Par ${h.par??'–'}</small>${s!=null?`<span class="mk hg-badge ${markCls(s,h.par)||'mk-par'}">${s}</span>`:''}</button>`};
  const nine=(lab,arr)=>`<div class="nine"><div class="div">${lab}</div><div class="nine-grid">${arr.map(cell).join('')}</div></div>`;
  $('holeGrid').innerHTML=holes.length>9?nine('Front nine',holes.filter(h=>h.n<=9))+nine('Back nine',holes.filter(h=>h.n>9)):nine('Holes',holes);
}
$('holeGrid').onclick=e=>{const b=e.target.closest('button[data-h]');if(!b)return;closeSheets();go(+b.dataset.h)};

/* ---------- 8. VOICE ---------- */
const SR=window.SpeechRecognition||window.webkitSpeechRecognition;let rec=null,listening=false;
let listenMode='cmd';
function listen(mode='cmd'){
  if(!course)return;listenMode=mode;
  if(!SR){toast('Voice needs Safari on iPhone (or Chrome).');return}
  if(listening){rec&&rec.stop();return}
  rec=new SR();rec.lang='en-US';rec.interimResults=true;rec.continuous=false;rec.maxAlternatives=3;
  const ov=$('voice');
  rec.onstart=()=>{listening=true;$('micBtn').classList.add('on');$('voiceTxt').textContent=listenMode==='note'?'Listening… say what was odd, like “tree in the way” or “deep fescue”':'Listening… say “bogey, two putts” or “7 iron”';ov.classList.remove('hide')};
  rec.onresult=e=>{const r=e.results[e.results.length-1];$('voiceTxt').textContent='“'+r[0].transcript+'”';
    if(r.isFinal){const par=(hole()&&hole().par)||4;let best=r[0].transcript,bk=-1;
      for(let i=0;i<r.length;i++){const k=Object.keys(C().parseCommand(r[i].transcript,par)).length;if(k>bk){bk=k;best=r[i].transcript}}  // the alternative the basic parser understood best
      ov.classList.add('hide');handleTranscript(best,listenMode)}};
  rec.onerror=e=>{ov.classList.add('hide');toast(e.error==='not-allowed'?'Allow the microphone for this site in Safari settings.':e.error==='no-speech'?'Didn’t hear anything':'Voice: '+esc(e.error))};
  rec.onend=()=>{listening=false;$('micBtn').classList.remove('on');ov.classList.add('hide')};
  try{rec.start()}catch(e){}
}
$('micBtn').onclick=()=>listen();
$('voice').onclick=()=>{rec&&rec.stop()};

/* ---------- 9. GPS ---------- */
function startGPS(){
  if(!navigator.geolocation){gpsErr='No GPS on this device';return}
  navigator.geolocation.watchPosition(p=>{me={lat:p.coords.latitude,lon:p.coords.longitude,acc:p.coords.accuracy};
      if(mapOK)try{NBMap.setPlayer(me)}catch(e){}if(view==='play'&&course){renderRF();renderStrip();renderDisp()}},
    e=>{gpsErr=e.code===1?'Location off':'Finding GPS…';if(view==='play'&&course)renderRF()},
    {enableHighAccuracy:true,maximumAge:1500,timeout:20000});
}

/* ---------- 10. SCORECARD + FINISH ---------- */
const FWI={hit:'arrow-u',left:'arrow-l',right:'arrow-r'};
const holeRange=a=>{const o=[];for(let i=0;i<a.length;i++){let j=i;while(j+1<a.length&&a[j+1]===a[j]+1)j++;o.push(i===j?a[i]:a[i]+'–'+a[j]);i=j}return(a.length===1?'hole ':'holes ')+o.join(', ')};
function renderCard(){
  const tbl=$('cardTbl');
  if(!course){$('cardSub').textContent='No course loaded';$('cardKpis').innerHTML='';tbl.innerHTML='<tr><td style="padding:24px;border:0">Load a course in Setup to start a scorecard.</td></tr>';return}
  ensureRound();const sc=round.scores[ME],pp=pars(),sm=C().summary(sc,pp);
  $('cardSub').textContent=`${cname()} · ${fmtDate(round.date)}${course.tee?' · '+course.tee+' tees':''}`;
  $('cardKpis').innerHTML=[[sm.thru?sm.strokes:'–','Score'],[sm.thru?C().fmtToPar(sm.toPar):'–','To par',sm.thru&&sm.toPar<0],[sm.pH?sm.putts:'–','Putts'],[sm.girN?sm.gir+'/'+sm.girN:'–','Greens']]
    .map(([v,l,u])=>`<div class="kpi"><span class="num${u?' under':''}${String(v).length>4?' long':''}">${v}</span><span>${l}</span></div>`).join('');
  const row=h=>{const s=sc[h.n]||{};const fw=h.par>3&&FWI[s.fw]?`<span class="fw ${s.fw}">${ic(FWI[s.fw])}</span>`:'';
    return`<tr data-h="${h.n}" class="${h.n===cur?'cur':''}"><td class="h">${h.n}</td><td>${h.par??''}</td><td>${h.yards?R(h.yards):''}</td><td class="s">${s.score!=null?`<span class="mk ${markCls(s.score,h.par)}">${s.score}</span>`:''}</td><td>${s.putts??''}</td><td>${fw}${s.pen?`<span class="pen">P${s.pen}</span>`:''}</td></tr>`};
  const tot=(lab,arr)=>{const t=C().summary(Object.fromEntries(arr.map(h=>[h.n,sc[h.n]||{}])),pp);const par=arr.reduce((a,h)=>a+(h.par||0),0),yd=arr.reduce((a,h)=>a+(R(h.yards)||0),0);
    return`<tr class="tot"><td class="lab">${lab}</td><td>${par}</td><td>${yd||''}</td><td>${t.thru?t.strokes:''}</td><td>${t.pH?t.putts:''}</td><td>${t.fwN?t.fw+'/'+t.fwN:''}</td></tr>`};
  const eff=course.holes.map(h=>hole(h.n)),f9=eff.filter(h=>h.n<=9),b9=eff.filter(h=>h.n>9);
  tbl.innerHTML='<thead><tr><th>Hole</th><th>Par</th><th>Yds</th><th>Score</th><th>Putts</th><th>FW</th></tr></thead><tbody>'+
    f9.map(row).join('')+tot('Out',f9)+(b9.length?b9.map(row).join('')+tot('In',b9)+tot('Total',eff):'')+'</tbody>';
  const saved=isSaved();$('finishBtn').textContent=saved?'Round saved · summary':'Finish round';$('finishBtn').classList.toggle('btn-ghost',saved);$('finishBtn').classList.toggle('btn-primary',!saved);
}
$('cardTbl').onclick=e=>{const tr=e.target.closest('tr[data-h]');if(!tr)return;cur=+tr.dataset.h;NBStore.setPref('hole',cur);sheetFrom='card';renderCard();renderScoreSheet();openSheet('scoreSheet')};
async function finishRound(){
  if(!course||!round)return;const sm=C().summary(round.scores[ME],pars());
  const played=Object.values(round.scores[ME]||{}).filter(s=>s&&(s.score!=null||(s.shots||[]).length)).length;
  if(!sm.thru&&!played){toast('Nothing to save yet');return}
  const miss=course.holes.filter(h=>peek(h.n).score==null).map(h=>h.n);
  const choice=await ask(sm.thru===course.holes.length?'Finish this round?':`Finish with ${sm.thru} hole${sm.thru===1?'':'s'} scored?`,
    sm.thru<course.holes.length?`No score yet on <b>${holeRange(miss)}</b>. You can fill those in later from the scorecard.`:'Save it to your stats, or throw it away.',
    sm.thru?`Save round`:'Save anyway',{alt:'Discard round'});
  if(choice==='alt'){discardRound(played);return}
  if(choice!==true)return;
  const r=finishedCopy();
  await safe(NBStore.saveFinishedRound(r));rounds=(await safe(NBStore.listRounds()))||rounds.filter(x=>x.id!==r.id).concat(r);
  $('sumSub').textContent=`${cname()} · ${fmtDate(r.date)} · ${sm.thru} holes`;
  $('sumScore').textContent=sm.strokes;$('sumToPar').textContent=C().fmtToPar(sm.toPar);
  const pct=(a,b)=>b?Math.round(100*a/b)+'%':'–';
  $('sumKpis').innerHTML=[[sm.pH?sm.putts:'–','Putts'],[pct(sm.fw,sm.fwN),'Fairways'],[pct(sm.gir,sm.girN),'Greens'],[sm.pen,'Penalties']].map(([v,l])=>`<div class="kpi"><span class="num">${v}</span><span>${l}</span></div>`).join('');
  mixInto($('sumMix'),$('sumLeg'),sm.mix);openSheet('sumSheet');renderAll();
}
$('finishBtn').onclick=()=>finishRound();
/* discard: a second, clearly destructive confirm; deletes the round (and any saved copy); never archived by the safety net */
async function discardRound(played){
  if(!await ask('Discard this round?',`Scores and shots from <b>${intIn(played,0,99)||0} hole${played===1?'':'s'}</b> will be deleted. This can’t be undone.`,'Discard',{danger:true}))return;
  const id=round.id;await safe(NBStore.deleteRound(id));rounds=rounds.filter(r=>r.id!==id);
  round=null;undo=[];newRound();   // round=null first: newRound's archive guard sees nothing to save
  renderAll();show('play');toast('Round discarded · new round at hole 1')}
$('sumNew').onclick=()=>{closeSheets();newRound();show('play');toast('New round started at hole 1')};
$('newRoundBtn').onclick=async()=>{if(!course)return;const sm=C().summary(round.scores[ME],pars());
  if(sm.thru&&!isSaved()){if(!await ask('Start a new round?',`This round (${sm.thru} hole${sm.thru===1?'':'s'}, ${sm.strokes} strokes) is saved to Stats first, so nothing is lost.`,'Save and start new'))return;await archiveRound()}
  newRound();renderAll();toast('New round started at hole 1')};

/* ---------- 11. STATS ---------- */
const MIXC={eagle:['var(--accent)','Eagle+'],birdie:['var(--birdie-mix)','Birdie'],par:['var(--ink-3)','Par'],bogey:['var(--sc-bogey)','Bogey'],double:['var(--bad)','Double+']};
function mixInto(bar,leg,mix){const tot=Object.values(mix).reduce((a,b)=>a+b,0);
  bar.innerHTML=tot?Object.entries(mix).filter(([,v])=>v).map(([k,v])=>`<i style="width:${100*v/tot}%;background:${MIXC[k][0]}"></i>`).join(''):'';
  leg.innerHTML=Object.entries(mix).filter(([,v])=>v).map(([k,v])=>`<span><i style="background:${MIXC[k][0]}"></i>${MIXC[k][1]} <b>${v}</b></span>`).join('')}
async function renderStats(){
  rounds=((await safe(NBStore.listRounds()))||rounds).map(sanitizeRound);
  const pp=pars(),live=round&&course&&C().summary(round.scores[ME],pp).thru&&!rounds.some(r=>r.id===round.id)?[{...round,pars:pp,centers:Object.fromEntries(course.holes.map(h=>[h.n,h.center])),live:true}]:[];
  /* KPIs use SAVED rounds only (the live round would shift them hole by hole); the live round is listed, not averaged */
  const done=rounds.slice().sort((a,b)=>String(a.date).localeCompare(String(b.date))),set=[...done,...live];
  $('vStats').classList.toggle('no-data',!done.length);
  $('statsEmptyTxt').textContent=live.length?`Your round in progress (${C().summary(round.scores[ME],pp).thru} holes) shows up here when you tap Finish round on the Card.`:'Score a round, tap Finish round on the Card, and your scoring average, best round, putts, fairways and greens appear here. The trend line starts with round two.';
  let holes=0,pt=0,pH=0,fw=0,fwN=0,gir=0,girN=0,pen=0;const clubs={},mix={eagle:0,birdie:0,par:0,bogey:0,double:0},full=[];
  for(const r of set){const sc=(r.scores&&r.scores[ME])||{},sm=C().summary(sc,r.pars||{});
    if(r.live)continue;holes+=sm.thru;pt+=sm.putts;pH+=sm.pH;fw+=sm.fw;fwN+=sm.fwN;gir+=sm.gir;girN+=sm.girN;pen+=sm.pen;for(const k in mix)mix[k]+=sm.mix[k];
    if(sm.thru>=18)full.push(sm.strokes)}
  const pct=(a,b)=>b?Math.round(100*a/b)+'%':'–',per18=(a,n)=>n?(a/n*18).toFixed(1):'–';
  $('statsSub').textContent=done.length?`${done.length} saved round${done.length===1?'':'s'} · ${holes} holes`:'';
  const avg=full.length?(full.reduce((a,b)=>a+b,0)/full.length).toFixed(1):'–';
  $('statK').innerHTML=[[avg,'Avg 18'],[full.length?Math.min(...full):'–','Best 18'],[per18(pt,pH),'Putts / 18'],[pct(fw,fwN),'Fairways'],[pct(gir,girN),'Greens'],[per18(pen,holes),'Pen / 18']]
    .map(([v,l])=>`<div class="kpi"><span class="num">${v}</span><span>${l}</span></div>`).join('');
  drawTrend(done.map(r=>({r,sm:C().summary((r.scores&&r.scores[ME])||{},r.pars||{})})).filter(x=>x.sm.thru>=9));
  mixInto($('mix'),$('mixLeg'),mix);
  if(statsTab==='disp')renderDispStats();
  $('roundList').innerHTML=set.slice().reverse().map(r=>{const sm=C().summary((r.scores&&r.scores[ME])||{},r.pars||{});
    return`<button class="row" ${r.live?'data-live="1"':`data-r="${esc(r.id)}"`}><div><b>${fmtDate(r.date)}${r.live?' · in progress':''}</b><div class="sub">${esc(String(r.courseName||'Round').replace(/\s*\(.*\)$/,''))} · ${sm.thru} hole${sm.thru===1?'':'s'}</div></div><span class="num">${sm.strokes}<small>${C().fmtToPar(sm.toPar)}</small></span>${ic('chev-r','ic cell-chev')}</button>`}).join('')||'<p class="empty-note">No rounds yet.</p>';
}
function drawTrend(full){
  /* NB: never use the class name "empty" here: .empty is the full-screen Play empty state and covered the Stats header */
  const svg=$('trend'),note=$('trendNote');full=full.slice(-20);
  svg.classList.toggle('is-empty',full.length<2);
  if(full.length<2){svg.innerHTML='';note.textContent=full.length?'One more round of 9+ holes starts your trend line.':'Finish two rounds of 9+ holes to see your trend.';return}
  const w=svg.clientWidth||340,ht=170;svg.setAttribute('viewBox',`0 0 ${w} ${ht}`);
  const v=full.map(x=>x.sm.toPar/x.sm.thru*18),mn=Math.floor(Math.min(...v)-2),mx=Math.ceil(Math.max(...v)+2);
  const L=34,X=i=>L+i*(w-L-14)/(v.length-1),Y=y=>14+(y-mn)/(mx-mn)*(ht-40);
  const ticks=[mn,Math.round((mn+mx)/2),mx];
  const grid=ticks.map(t=>`<line x1="${L}" x2="${w-6}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--line)"/><text x="${L-8}" y="${Y(t)+4}" text-anchor="end" fill="var(--ink-3)" font-size="11" font-family="var(--font-ui)">${C().fmtToPar(t)}</text>`).join('');
  const pts=v.map((y,i)=>X(i)+','+Y(y)).join(' '),step=Math.ceil(v.length/5);
  svg.innerHTML=`<defs><linearGradient id="tg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".25"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>`+grid+
    `<polygon points="${X(0)},${ht-26} ${pts} ${X(v.length-1)},${ht-26}" fill="url(#tg)"/><polyline points="${pts}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`+
    v.map((y,i)=>`<circle cx="${X(i)}" cy="${Y(y)}" r="4" fill="var(--surface)" stroke="var(--accent)" stroke-width="2.5"/>`).join('')+
    v.map((y,i)=>i===0||i===v.length-1||(i%step===0&&v.length-1-i>=step*.6)?`<text x="${X(i)}" y="${ht-8}" text-anchor="${i===0?'start':i===v.length-1?'end':'middle'}" fill="var(--ink-3)" font-size="10.5" font-family="var(--font-ui)">${fmtDate(full[i].r.date)}</text>`:'').join('');
  const k=Math.min(5,Math.floor(v.length/2)),avg=a=>a.reduce((x,y)=>x+y,0)/a.length,d=avg(v.slice(-k))-avg(v.slice(0,k));
  note.textContent=`Better rounds sit higher. Your last ${k===1?'round':k+' rounds'} ${Math.abs(d)<.5?'match':d<0?'beat':'trail'} your first ${k===1?'one':k}${Math.abs(d)<.5?'':' by '+Math.abs(d).toFixed(1)+' strokes per 18'}.`;
}
$('roundList').onclick=e=>{const b=e.target.closest('.row');if(!b)return;if(b.dataset.live){show('card');return}openRound(b.dataset.r)};
function miniCard(r){const sc=(r.scores&&r.scores[ME])||{},pp=r.pars||{},ns=Object.keys(pp).map(Number).sort((a,b)=>a-b);
  const nine=(arr,lab)=>{if(!arr.length)return'';const t=C().summary(Object.fromEntries(arr.map(n=>[n,sc[n]||{}])),pp);
    return`<div class="mini-wrap"><table class="mini"><tr class="mh"><th>Hole</th>${arr.map(n=>`<td>${n}</td>`).join('')}<td class="t">${lab}</td></tr>`+
      `<tr class="mp"><th>Par</th>${arr.map(n=>`<td>${pp[n]??''}</td>`).join('')}<td class="t">${arr.reduce((a,n)=>a+(pp[n]||0),0)}</td></tr>`+
      `<tr class="ms"><th>Score</th>${arr.map(n=>{const s=sc[n]&&sc[n].score;return`<td>${s!=null?`<span class="mk ${markCls(s,pp[n])}">${s}</span>`:''}</td>`}).join('')}<td class="t">${t.thru?t.strokes:''}</td></tr></table></div>`};
  return nine(ns.filter(n=>n<=9),'Out')+nine(ns.filter(n=>n>9),'In')}
function openRound(id){const r=rounds.find(x=>String(x.id)===String(id));if(!r)return;
  const sm=C().summary((r.scores&&r.scores[ME])||{},r.pars||{}),pct=(a,b)=>b?Math.round(100*a/b)+'%':'–';
  $('rsTitle').textContent=`${sm.strokes} (${C().fmtToPar(sm.toPar)})`;$('rsSub').textContent=`${fmtDate(r.date)} · ${String(r.courseName||'Round').replace(/\s*\(.*\)$/,'')} · ${sm.thru} holes`;
  $('rsCard').innerHTML=miniCard(r);
  $('rsKpis').innerHTML=[[sm.pH?sm.putts:'–','Putts'],[pct(sm.fw,sm.fwN),'Fairways'],[pct(sm.gir,sm.girN),'Greens'],[sm.pen,'Penalties']].map(([v,l])=>`<div class="kpi"><span class="num">${v}</span><span>${l}</span></div>`).join('');
  $('rsDel').onclick=async()=>{if(!await ask('Delete this round?',`${fmtDate(r.date)} · ${sm.strokes} strokes. It leaves your stats and can’t be undone.`,'Delete round',{danger:true}))return;
    await safe(NBStore.deleteRound(r.id));renderStats();toast('Round deleted')};
  openSheet('roundSheet')}

/* ---------- 12. SETUP + COURSE LIBRARY ---------- */
function initSetupFields(){
  const p=prof();$('pName').value=p.name||'';$('pHcp').value=p.hcp||'';
  $('apiKey').value=NBStore.pref('key','')||'';$('apiBase').value=NBStore.pref('base','')||'https://api.golfkit.dev';$('teeIn').value=NBStore.pref('tee','')||'';
  $('sunToggle').checked=NBStore.pref('theme','')==='sun';$('dispToggleSet').checked=NBStore.pref('dispOn',true)!==false;
}
['pName','pHcp'].forEach(id=>$(id).addEventListener('change',()=>{NBStore.setPref('me',{name:$('pName').value.trim(),hcp:$('pHcp').value.trim()});
  if(round&&round.players&&round.players[0]){round.players[0].name=$('pName').value.trim()||'Me';round.players[0].hcp=$('pHcp').value.trim();persist()}}));
$('apiKey').addEventListener('change',()=>NBStore.setPref('key',$('apiKey').value.trim()));
$('apiBase').addEventListener('change',()=>NBStore.setPref('base',$('apiBase').value.trim()));
$('teeIn').addEventListener('change',()=>NBStore.setPref('tee',$('teeIn').value.trim()));
$('sunToggle').addEventListener('change',()=>{const t=$('sunToggle').checked?'sun':'';NBStore.setPref('theme',t);applyTheme(t)});

async function renderSetup(){
  renderBagSub();renderVoiceStatus();
  const list=(await safe(NBStore.listCourses()))||[];
  if(!renderSetup.did){renderSetup.did=1;$('gkAdv').open=!list.some(c=>String(c.id)!=='demo')||!$('apiKey').value}
  const box=$('libList');box.classList.add('lib');
  box.innerHTML=list.length?list.map(c=>{const on=course&&sameId(course.id,c.id),init=String(c.name||'?').replace(/^the\s+/i,'').slice(0,2).toUpperCase();
    return`<div class="cell" data-id="${esc(c.id)}"><span class="lib-mark${on?' on':''}">${on?ic('flag'):esc(init)}</span>
      <div class="cell-main"><button class="lib-open" data-open="${esc(c.id)}"><span class="cell-title">${esc(c.name)}</span>
      <span class="cell-sub">${intIn(c.holes,1,99)||'?'} holes${c.tee?' · '+esc(c.tee)+' tees':''} · saved ${fmtDate(c.savedAt)}</span>${on?`<span class="lib-badge">${ic('check')}Playing now</span>`:''}</button></div>
      <div class="lib-actions">${on?'':`<button class="btn btn-sm btn-tonal" data-open="${esc(c.id)}">${ic('flag')}Play</button>`}
        <button class="btn btn-sm" data-exp="${esc(c.id)}">${ic('down')}Export file</button>
        <button class="btn btn-sm danger" data-rm="${esc(c.id)}" aria-label="Delete ${esc(c.name)}">${ic('trash')}</button>
        ${String(c.id)!=='demo'?`<button class="lib-redl" data-redl="${esc(c.id)}">Course changed? Download again</button>`:''}</div></div>`}).join('')
    :'<div class="cell"><div class="cell-main"><span class="cell-title">No courses yet</span><span class="cell-sub">Search GolfKit below, import a file, or try the demo.</span></div></div>';
  $('offlineGroup').classList.toggle('hide',!course);
  if(course)await offlineStatus();
  const [est,ts]=await Promise.all([safe(NBStore.estimate()),safe(NBStore.tileStats())]);
  const bits=[];if(est&&est.usage!=null)bits.push(`Using ${fmtBytes(est.usage)} on this phone`);if(ts&&ts.count)bits.push(`${ts.count} map tiles saved (${fmtBytes(ts.bytes)})`);
  if(est&&est.persisted)bits.push('protected from cleanup');
  $('storageLine').textContent='Saved courses open instantly, with no download. '+(bits.length?bits.join(' · ')+'.':'');
}
$('libList').onclick=async e=>{
  const b=e.target.closest('[data-open],[data-redl],[data-exp],[data-rm]');if(!b)return;
  if(b.dataset.open){const c=await safe(NBStore.getCourse(b.dataset.open));if(!c){toast('That course could not be read');return}
    const same=course&&sameId(course.id,c.id),kept=same?false:await archiveRound();course=normCourse(c);NBStore.setPref('activeCourse',String(c.id));if(!same){shownKey='';const r=await safe(NBStore.getRound());round=r&&sameId(r.courseId,c.id)?r:null;ensureRound()}
    toast(`${esc(c.name)} opened from this phone · no download${kept?'. Your last round is saved in Stats':''}`);show('play');return}
  if(b.dataset.redl){const c=await safe(NBStore.getCourse(b.dataset.redl));if(!c)return;
    const n=(c.holes&&c.holes.length)||18,calls=n*5+2;
    if(await ask(`Download ${c.name} again?`,`It’s already on this phone and works offline. Downloading again makes about <b>${calls} paid GolfKit calls</b> (roughly $${(calls*.001).toFixed(2)}–$${(calls*.005).toFixed(2)}) and replaces the saved copy. Only worth it if the course layout changed.`,`Download again (${calls} calls)`,{danger:true}))
      loadCourse({courseId:c.id,name:c.name},{fresh:true,tee:c.tee||''});return}
  if(b.dataset.exp){try{const txt=await NBStore.exportCourse(b.dataset.exp);const c=await NBStore.getCourse(b.dataset.exp);
      download(txt,String((c&&c.name)||'course').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')+'.nobogeys.json')}catch(err){toast('Export failed: '+esc(err.message))}return}
  if(b.dataset.rm){const id=b.dataset.rm;if(await ask('Remove this course from your phone?','Your saved rounds stay. Getting the course back means downloading it again (paid calls) unless you exported a file.','Remove course',{danger:true}))(async()=>{await safe(NBStore.deleteCourse(id));
      if(course&&sameId(course.id,id)){course=null;shownKey='';const l=(await safe(NBStore.listCourses()))||[];if(l[0]){course=normCourse(await safe(NBStore.getCourse(l[0].id)));if(course)NBStore.setPref('activeCourse',course.id)}else NBStore.setPref('activeCourse',null)}
      renderSetup()})()}
};
function download(text,name){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:'application/json'}));a.download=name;document.body.appendChild(a);a.click();
  setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},1500);toast('Saved '+esc(name))}
const readFile=f=>new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=()=>rej(r.error);r.readAsText(f)});
$('importBtn').onclick=()=>$('importFile').click();
$('importFile').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
  try{const c=await NBStore.importCourse(await readFile(f));await archiveRound();course=normCourse(c);NBStore.setPref('activeCourse',String(c.id));shownKey='';round=null;ensureRound();toast(`Imported ${esc(c.name)} · ${c.holes.length} holes`);renderSetup()}
  catch(err){toast('That file isn’t a NoBogeys course: '+esc(err.message))}};
$('exportAllBtn').onclick=async()=>{try{download(await NBStore.exportAll(),'nobogeys-backup-'+today()+'.json')}catch(err){toast('Backup failed: '+esc(err.message))}};
$('importAllBtn').onclick=()=>$('importAllFile').click();
$('importAllFile').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
  try{await NBStore.importAll(await readFile(f));course=normCourse(await safe(NBStore.activeCourse()));round=sanitizeRound(await safe(NBStore.getRound()));rounds=((await safe(NBStore.listRounds()))||[]).map(sanitizeRound);shownKey='';toast('Backup restored');renderSetup()}
  catch(err){toast('Restore failed: '+esc(err.message))}};
/* how much of this course's imagery is already on the phone (Cache API 'nb-tiles-v1'; ideally an NBStore.tilesCached(urls) helper) */
async function offlineStatus(){
  const urls=mapOK&&NBMap.tileURLsForCourse?(NBMap.tileURLsForCourse(course)||[]):[],nm=cname();let have=0;
  try{if(window.caches&&urls.length){const c=await caches.open('nb-tiles-v1');have=(await Promise.all(urls.map(u=>c.match(u)))).filter(Boolean).length}}catch(e){}
  const left=urls.length-have,mb=Math.max(1,Math.round(left*0.025)),btn=$('offlineBtn');   // ~25 KB per Esri JPEG tile
  $('offlineSub').textContent=!urls.length?`Save every hole of ${nm} for no-signal play`:!left?`All 18 holes of ${nm} are saved. Works with no signal.`:
    have?`${Math.round(100*have/urls.length)}% saved · about ${mb} MB left · free, best on Wi-Fi`:`About ${mb} MB of satellite imagery · free (no GolfKit calls) · best on Wi-Fi`;
  btn.textContent=urls.length&&!left?'Saved':have?'Finish':'Save';btn.classList.toggle('is-done',!!urls.length&&!left)}
$('offlineBtn').onclick=async()=>{
  if(!course||!mapOK||!NBMap.tileURLsForCourse){toast('Maps can’t be saved right now');return}
  const urls=NBMap.tileURLsForCourse(course)||[],btn=$('offlineBtn'),bar=$('offlineBar');btn.disabled=true;$('offlineProg').classList.remove('hide');
  const res=await safe(NBStore.prefetchTiles(urls,(d,t)=>{bar.style.width=(100*d/Math.max(1,t))+'%';$('offlineSub').textContent=`Saving ${d} of ${t} tiles…`}));
  btn.disabled=false;btn.textContent='Update';
  $('offlineSub').textContent=res?`Saved ${res.ok} tiles${res.failed?` · ${res.failed} failed, tap Update to retry`:' · ready for no-signal play'}`:'Saving failed. Try again on Wi-Fi.';const msg=$('offlineSub').textContent;await renderSetup();if(!res||res.failed)$('offlineSub').textContent=msg;
};

/* ---------- 13. GOLFKIT LOADER (every call through NBStore.gk: nothing downloaded twice) ---------- */
let netCalls=0;
async function rawGk(tool,body){
  const key=$('apiKey').value.trim(),base=($('apiBase').value.trim()||'https://api.golfkit.dev').replace(/\/$/,'');
  if(!key&&base.includes('golfkit.dev'))throw new Error('Add your GolfKit key in the GolfKit section below first.');
  netCalls++;let res;
  try{res=await fetch(base+'/v1/tools/'+tool,{method:'POST',headers:{'Content-Type':'application/json',...(key?{Authorization:'Bearer '+key}:{})},body:JSON.stringify(body)})}
  catch(e){throw new Error(navigator.onLine===false?'You’re offline. Courses already on this phone still work.':'Couldn’t reach GolfKit. If you have signal, it is probably blocking calls from a browser: put your proxy address under GolfKit › Address.')}
  const j=await res.json().catch(()=>({}));
  if(res.status===429){await sleep(((j.error&&j.error.retryAfterSeconds)||30)*1000);return rawGk(tool,body)}
  if(res.status===404)return null;
  const em=(j.error&&j.error.message)||'';
  if(res.status===401||res.status===403)throw new Error('GolfKit didn’t accept your key. Check it under GolfKit › Key (it starts with gk_live_).');
  if(res.status===402||/balance|credit|quota|insufficient/i.test(em))throw new Error('Your GolfKit balance has run out. Top up at golfkit.dev; courses already on this phone keep working.');
  if(!res.ok)throw new Error(em||('GolfKit error '+res.status+'. Try again in a minute.'));
  await sleep(1100);  // pace real network calls only; cached answers return instantly
  return j.data;
}
/* Every call goes through the cache; "Download again" passes {fresh:true}, which refetches and overwrites it. */
const gk=(tool,body,opts)=>NBStore.gk(tool,body,()=>rawGk(tool,body),opts&&opts.fresh?{fresh:true}:undefined);
$('searchBtn').onclick=()=>search();
$('cq').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();search()}});
async function search(){
  const out=$('results');out.innerHTML='<div class="result"><span class="cell-sub">Searching…</span></div>';
  try{const d=await gk('search_courses',{query:$('cq').value.trim(),limit:5});const list=(d&&d.results)||[];
    if(!list.length){out.innerHTML='<div class="result"><span class="cell-sub">No courses found. Try the course name plus its city.</span></div>';return}
    const have=new Set(((await safe(NBStore.listCourses()))||[]).map(x=>String(x.id)));const saved=c=>have.has(String(c.courseId??c.id));
    out.innerHTML=list.map((c,i)=>`<div class="result"><div class="cell-main"><b>${esc(c.name)}</b><span class="cell-sub">${saved(c)?'<span class="on-phone">On this phone · opens free</span>':esc([c.city,c.state||c.region].filter(Boolean).join(', '))+(c.geometry===false?' · no hole maps':'')}</span></div><button class="btn btn-sm ${saved(c)?'btn-ghost':'btn-tonal'}" data-i="${i}">${saved(c)?'Open':'Load'}</button></div>`).join('');
    out.querySelectorAll('button[data-i]').forEach(b=>b.onclick=()=>{const c=list[+b.dataset.i];saved(c)?$('libList').querySelector(`[data-open="${CSS.escape(String(c.courseId??c.id))}"]`)?.click():loadCourse(c)});
  }catch(e){out.innerHTML=`<div class="result result-err" role="alert"><span class="cell-sub">${esc(e.message)}</span></div>`}
}
async function loadCourse(c,o={}){
  const id=c.courseId??c.id,tee=o.tee!=null?o.tee:$('teeIn').value.trim(),opt=o.fresh?{fresh:true}:undefined;
  const box=$('loadBox'),bar=$('loadBar'),msg=$('loadMsg');box.classList.remove('hide');$('loadTitle').textContent=(o.fresh?'Downloading again: ':'Loading ')+c.name;
  if(view!=='setup')show('setup');box.scrollIntoView({block:'center'});
  const t0=netCalls;const set=(f,m)=>{bar.style.width=Math.round(100*f)+'%';$('loadPct').textContent=Math.round(100*f)+'%';msg.textContent=m};
  try{
    set(.02,'Listing holes…');
    const lh=await gk('list_holes',{courseId:id,...(tee?{tee}:{})},opt);const hl=(lh&&(lh.holes||lh.results))||[];
    let card=null;if(tee)card=await gk('get_tee_scorecard',{courseId:id,tee},opt).catch(()=>null);
    const nums=hl.length?hl.map(h=>h.number??h.hole).filter(Boolean):[...Array(18)].map((_,i)=>i+1);const holes=[];
    for(let k=0;k<nums.length;k++){const n=nums[k];
      set((k+.05)/nums.length,`Hole ${n} of ${nums.length} · ${netCalls-t0} downloaded so far. Keep this screen open; if it stops, tap Load again and it resumes free.`);
      const base=hl.find(h=>(h.number??h.hole)===n)||{};
      const raw=await gk('get_hole',{courseId:id,hole:n,...(tee?{tee}:{})},opt);const h=C().normHole(raw);
      const shape=async t=>{const r=await gk(t,{courseId:id,hole:n},opt).catch(()=>null);return r?C().rings(r).map(rg=>rg.map(C().asPt)):[]};
      const ch=card&&(C().findKey(card,['holes'])||[]).find?.(x=>(x.number??x.hole)===n);
      const pick=(...v)=>{for(let x of v){if(x&&typeof x==='object'&&!Array.isArray(x))x=(tee&&(x[tee]??x[tee.toLowerCase()]))??Object.values(x).find(y=>numOr(y)!=null);const q=numOr(x);if(q!=null)return q}return null};
      holes.push({n:+n,par:pick(h.par,base.par,ch?.par),yards:pick(ch?.yards,h.yards,base.length,base.yards),si:pick(ch?.strokeIndex,ch?.handicap,h.si),
        tee:h.tee,front:h.front,center:h.center,back:h.back,line:h.line,
        green:await shape('get_green_shape'),fairway:await shape('get_fairway'),bunkers:await shape('get_bunkers'),water:await shape('get_water')});
    }
    if(!course||!sameId(course.id,id))await archiveRound();
    course=normCourse({id,name:c.name,tee,loaded:Date.now(),holes});await NBStore.saveCourse(course);shownKey='';
    const used=netCalls-t0;$('loadTitle').textContent=c.name+' saved';set(1,`${holes.length} holes saved on this phone. ${used?used+' calls downloaded':'Everything came from your saved copy, no calls used'}.`);
    if(!round||round.courseId!==course.id)newRound();
    toast(`${esc(c.name)} is ready`,{ms:3000});renderSetup();
  }catch(e){set(parseFloat(bar.style.width)/100||0,'Stopped: '+e.message+'. Tap Load again: finished holes come from the saved copy for free.')}
}

/* ---------- 14. DEMO COURSE ---------- */
async function loadDemo(){
  const toRad=C().toRad,o={lat:38.5605,lon:-121.6935},holes=[],ps=[4,4,3,5,4,4,3,4,5,4,3,4,5,4,4,3,5,4];let p={...o},bear=20;
  const mv=(a,yd,b)=>{const m=yd*.9144,r=toRad(b);return{lat:a.lat+m*Math.cos(r)/110540,lon:a.lon+m*Math.sin(r)/(111320*Math.cos(toRad(a.lat)))}};
  const circ=(c,ry,n=14)=>[...Array(n)].map((_,i)=>mv(c,ry*(1+.12*Math.sin(i*1.7)),i*360/n));
  ps.forEach((par,i)=>{const len=par===3?165:par===4?375+(i%3)*20:520;bear=(bear+(i%2?110:-70)+360)%360;
    const tee=p,center=mv(tee,len,bear),front=mv(center,14,bear+180),back=mv(center,14,bear),dog=mv(tee,len*.6,bear+(i%2?8:-8));
    const fw=par===3?[]:[[mv(tee,len*.25,bear-6),mv(dog,24,bear-90),mv(center,40,bear+180-12),mv(center,40,bear+180+12),mv(dog,24,bear+90),mv(tee,len*.25,bear+6)]];
    const bunk=[circ(mv(center,20,bear-80),7),circ(mv(par===3?center:dog,par===3?22:30,bear+(par===3?95:80)),9)];
    const water=i%4===1?[circ(mv(tee,len*.45,bear-40),22,16)]:[];
    holes.push({n:i+1,par,yards:len,si:((i*7)%18)+1,tee,front,center,back,line:par===3?[tee,center]:[tee,dog,center],green:[circ(center,15,18)],fairway:fw,bunkers:bunk,water});
    p=mv(center,45,bear+90)});
  await archiveRound();
  course={id:'demo',name:'Demo Links',demo:true,tee:'',loaded:Date.now(),holes};await safe(NBStore.saveCourse(course));shownKey='';newRound();
  if(!me||C().yards(me,holes[0].center)>3000){const b=Math.atan2((holes[0].center.lon-holes[0].tee.lon)*Math.cos(toRad(o.lat)),holes[0].center.lat-holes[0].tee.lat)*180/Math.PI;
    me={...mv(holes[0].tee,140,b+4),acc:4,demo:true};if(mapOK)try{NBMap.setPlayer(me)}catch(e){}}
  show('play');toast('Demo course loaded. Drag on the map to measure.');
}
$('demoBtn').onclick=()=>loadDemo();

/* ---------- 16. SHOTS, NOTES, DISPERSION (v4) ----------
   Fastest path: one tap on a club chip = "hitting this club from here". pos/end only when the map says you are on the hole.
   Data shape per SPEC v4 (shot.ctx holds every context field, even ones the math doesn't use yet). */
const D=()=>window.NBDisp;
const SHORT_CLUB={Driver:'Dr','3 wood':'3W','5 wood':'5W','7 wood':'7W',Hybrid:'Hy','3 hybrid':'3H','4 hybrid':'4H','3 iron':'3i','4 iron':'4i','5 iron':'5i','6 iron':'6i','7 iron':'7i','8 iron':'8i','9 iron':'9i',PW:'PW',GW:'GW',SW:'SW',LW:'LW',Putter:'Putt',Wedge:'Wdg'};
const shortClub=c=>SHORT_CLUB[c]||String(c||'?').replace(/ iron$/,'i');
const allClubs=()=>(D()&&D().CLUBS)||CLUBS;
let pickFor=null,pickMode='log',dispClub=null,relocate=null,selClub=null,teeTap=null,statsTab='scoring',modelsCache=null,lastShot=null,sbTimer=null;
const hcpNum=()=>{const v=parseFloat(prof().hcp);return isFinite(v)?v:null};
function bag(){const b=NBStore.pref('bag',null);if(Array.isArray(b)&&b.length)return b;return D()?D().defaultBag(hcpNum()):[]}
const bagDist=c=>{const x=bag().find(b=>b.club===c);return x?x.dist:null};
function models(){if(modelsCache)return modelsCache;if(!D())return[];
  const all=[...rounds.filter(r=>!round||r.id!==round.id),...(round?[round]:[])];
  try{const m=D().models(all,bag(),hcpNum())||[];modelsCache=Array.isArray(m)?m:Object.values(m)}catch(e){console.warn('models',e);modelsCache=[]}return modelsCache}  // NBDisp.models returns {club: model}
const invalidateModels=()=>{modelsCache=null};
const modelFor=c=>models().find(m=>m.club===c)||(bagDist(c)?{club:c,meanDist:bagDist(c),sdLong:bagDist(c)*.07,sdLat:bagDist(c)*.05,n:0,source:'prior'}:null);
const P2=p=>p?{lat:p.lat,lon:p.lon}:null;
function bearing(a,b){const r=C().toRad,y=Math.sin(r(b.lon-a.lon))*Math.cos(r(b.lat)),x=Math.cos(r(a.lat))*Math.sin(r(b.lat))-Math.sin(r(a.lat))*Math.cos(r(b.lat))*Math.cos(r(b.lon-a.lon));return(Math.atan2(y,x)*180/Math.PI+360)%360}
function moveYd(a,yd,b){const m=yd*.9144,r=C().toRad(b);return{lat:a.lat+m*Math.cos(r)/110540,lon:a.lon+m*Math.sin(r)/(111320*Math.cos(C().toRad(a.lat)))}}
/* point on the hole line `d` yards from `from` (walks the tee->green polyline; falls back to the pin direction) */
function linePoint(from,d){const h=hole(),Y=C().yards;const line=(h.line&&h.line.length>1?h.line:[h.tee,h.center]).filter(Boolean);
  if(line.length>1){let prev=null;for(let i=0;i<line.length-1;i++){const a=line[i],b=line[i+1];for(let k=0;k<=20;k++){const p={lat:a.lat+(b.lat-a.lat)*k/20,lon:a.lon+(b.lon-a.lon)*k/20};
      if(Y(from,p)>=d&&(!prev||Y(from,prev)<d)&&Y(p,h.center)<Y(from,h.center))return p;prev=p}}}
  return h.center?moveYd(from,d,bearing(from,h.center)):null}
function inferAim(club,pos){const h=hole();if(!pos||!h)return{aim:null,aimKind:null};
  if(measure&&measure.mode==='target'&&measure.target)return{aim:P2(measure.target),aimKind:'target'};
  const m=modelFor(club),d=m?m.meanDist:null;
  if(h.center&&(!d||C().yards(pos,h.center)<=d*1.15))return{aim:P2(h.center),aimKind:'pin'};
  const lp=linePoint(pos,d);return lp?{aim:lp,aimKind:'line'}:{aim:P2(h.center),aimKind:'pin'}}
const openShot=s=>{const sh=(s&&s.shots)||[];for(let i=sh.length-1;i>=0;i--){const x=sh[i];if(x.type==='penalty')return null;if(x.club!=='Putter')return x.end||(x.ctx&&x.ctx.penalty)?null:x}return null};  // a penalty/drop closes the chain
/* "ball here" / putts on the green: the last full shot ended where you stand */
function closeApproach(s){const o=openShot(s);if(!o||!o.pos)return;const h=hole();
  /* GPS counts as the ball's end only when you are ON the green of this hole and haven't putted yet (else e.g. the next tee would become the end) */
  const putted=(s.shots||[]).some(x=>x.club==='Putter');
  if(!putted&&me&&playerOn()&&(onGreen(me,h)||(h.center&&C().yards(me,h.center)<=40))){o.end={lat:me.lat,lon:me.lon};return}
  if(h.center){o.end=P2(h.center);o.ctx=Object.assign({},o.ctx,{endApprox:true})}}  // no usable GPS: green centre, flagged approximate
/* core shot logger (no snapshot: callers snapshot once so one Undo reverts everything) */
function addShot(club,transcript,at){
  const s=S();s.shots=s.shots||[];const on=playerOn()&&me,pos=at?{lat:at.lat,lon:at.lon,acc:null}:on?{lat:me.lat,lon:me.lon,acc:me.acc||null}:null;
  const prev=s.shots[s.shots.length-1];if(prev&&prev.type!=='penalty'&&!prev.end&&!(prev.ctx&&prev.ctx.penalty)&&prev.pos&&pos&&prev.club!=='Putter')prev.end={lat:pos.lat,lon:pos.lon};  // never across a drop
  const {aim,aimKind}=pos?inferAim(club,pos):{aim:null,aimKind:null};
  const shot={id:'s'+Date.now()+Math.random().toString(36).slice(2,5),club,t:Date.now(),pos,end:null,aim,aimKind,ctx:transcript?{transcript}:{}};
  s.shots.push(shot);lastShot={hole:cur,id:shot.id};invalidateModels();return shot}
function logShot(club,at){if(!course)return;snap();const sh=addShot(club,null,at);if(at)sh.posSource='map';persist();renderAll();
  const d=sh.pos&&hole().center?R(C().yards(sh.pos,hole().center)):null;
  showShotBar(sh,`${esc(club)}${sh.pos?d?` · ${d} to pin`:'':me?' · not on this hole, no position':' · no GPS yet'}`)}
const findShot=(ref=lastShot)=>{if(!ref||!round)return null;const s=round.scores[ME][ref.hole];return s&&(s.shots||[]).find(x=>x.id===ref.id)||null};
function lastShotOnHole(){const sh=(peek().shots||[]).filter(x=>x.type!=='penalty');return sh[sh.length-1]||null}
/* local fallback for notes when smart voice is offline: keep the words, catch the two common cases */
function localNote(t){const s=String(t).toLowerCase(),c={note:String(t).slice(0,300)};
  if(/don.?t count|do not count|ignore|doesn.?t count|throw (that|it) out|blocked/.test(s)){c.exclude=true;c.weight=0}
  if(/tree|blocked|branch/.test(s))c.obstruction=true;
  const lie=/fescue/.test(s)?'fescue':/deep rough|thick rough/.test(s)?'deep-rough':/rough/.test(s)?'rough':/bunker|sand/.test(s)?'sand':/divot/.test(s)?'divot':/hardpan|bare/.test(s)?'hardpan':/pine/.test(s)?'pine-straw':null;
  if(lie)c.lie=lie;if(/uphill/.test(s))c.slope='uphill';else if(/downhill/.test(s))c.slope='downhill';else if(/above my feet|ball above/.test(s))c.slope='ball-above';else if(/below my feet|ball below/.test(s))c.slope='ball-below';
  if(/punch/.test(s))c.shotType='punch';else if(/lay ?up/.test(s))c.shotType='layup';else if(/chip/.test(s))c.shotType='chip';
  if(/slice|sliced/.test(s))c.shape='slice';else if(/hook|hooked/.test(s))c.shape='hook';else if(/push(ed)?\b/.test(s))c.shape='push';else if(/pull(ed)?\b/.test(s))c.shape='pull';
  if(/thin/.test(s))c.mishit='thin';else if(/\bfat\b|chunk/.test(s))c.mishit='fat';else if(/shank/.test(s))c.mishit='shank';else if(/top(ped)?\b/.test(s))c.mishit='top';
  return c}
function ctxSummary(c){if(!c)return'';const b=[];if(c.exclude)b.push('not counted'+(c.reason?': '+c.reason:''));else if(c.weight!=null&&c.weight<1)b.push('counts '+Math.round(c.weight*100)+'%');
  if(c.lie&&!['tee','fairway'].includes(c.lie))b.push(c.lie.replace('-',' ')+' lie');if(c.slope&&c.slope!=='flat')b.push(c.slope.replace('-',' '));if(c.obstruction&&!c.exclude)b.push('obstructed');
  if(c.penalty)b.push(c.penalty==='ob'?'OB':c.penalty);if(c.shape&&c.shape!=='straight')b.push(c.shape);if(c.shotType&&c.shotType!=='full')b.push(c.shotType);if(c.mishit)b.push(c.mishit);if(!c.exclude&&c.reason&&!b.length)b.push(c.reason);if(!b.length&&c.note)b.push('note saved');return b.join(' · ')}
function mergeCtx(shot,ctx,transcript){const prevT=shot.ctx&&shot.ctx.transcript;ctx=Object.assign({},ctx||{});transcript=transcript||ctx.transcript;delete ctx.transcript;
  shot.ctx=Object.assign({},shot.ctx||{},ctx);if(prevT)shot.ctx.transcript=prevT;else delete shot.ctx.transcript;if(shot.ctx.exclude)shot.ctx.weight=0;
  if(transcript)shot.ctx.transcript=shot.ctx.transcript&&!shot.ctx.transcript.includes(transcript)?shot.ctx.transcript+' | '+transcript:transcript;invalidateModels()}
function aimAt(shot,where){const h=hole();if(!shot||!h||!h.center)return;const pos=shot.pos||me;let p=P2(h.center);
  if(pos&&/left|right/.test(where)){const b=bearing(pos,h.center);p=moveYd(h.center,/edge/.test(where)?12:8,b+(/left/.test(where)?-90:90))}
  else if(/front/.test(where)&&h.front)p=P2(h.front);else if(/back/.test(where)&&h.back)p=P2(h.back);
  shot.aim=p;shot.aimKind='voice';invalidateModels()}
/* smart voice: NBVoice.interpret -> whitelisted actions; basic parser as the fallback */
async function handleTranscript(t,mode){
  if(!course)return;const h=hole(),last=findShot()||lastShotOnHole(),par=(h&&h.par)||4;
  const ctx={hole:cur,par,club:last&&last.club,lastShot:last?{club:last.club,ctx:last.ctx||{}}:null,clubs:allClubs(),deviceId:NBStore.pref('deviceId',null),mode};
  let actions=null,res=null;
  if(window.NBVoice&&NBVoice.interpret){try{res=await NBVoice.interpret(t,ctx);actions=Array.isArray(res)?res:res&&res.actions}catch(e){console.warn('voice',e)}}
  if(!Array.isArray(actions))actions=cmdToActions(C().parseCommand(t,par));
  const ai=res&&res.source==='ai',bare=a=>a&&a.type==='note'&&Object.keys(a.ctx||{}).every(k=>k==='transcript');
  /* offline note: the basic parser can't read context, so a small local reader fills the common fields (words always kept) */
  if(mode==='note'&&last&&!ai)actions=[...actions.filter(a=>a&&a.type!=='unknown'&&!bare(a)),{type:'note',target:'last',ctx:Object.assign(localNote(t),{transcript:t})}];
  else if(mode==='note'&&last&&!actions.some(a=>a&&a.type==='note'))actions=[...actions.filter(a=>a&&a.type!=='unknown'),{type:'note',target:'last',ctx:localNote(t)}];
  applyActions(actions,t);renderVoiceStatus();
}
function applyActions(actions,src){
  if(!hole())return;const did=[];let nav=null,undid=false,changed=false;actions=sanitizeActions(actions);
  if(actions.some(a=>a.type==='undo')){undid=doUndo();toast(undid?'Undone':'Nothing to undo');return}
  snap();const s=S();if(!s.shots)s.shots=[];
  for(const a of actions){
    if(a.type==='shot'){const club=a.club,e=gpsEnd();const sh=trackShot(club,e,str(src,400),e?'gps':null);const d=sh.pos&&sh.end?R(C().yards(sh.pos,sh.end)):null;did.push(esc(club)+(d!=null?` · ${d} yds`:sh.end?'':' (no end position)'));changed=true}
    else if(a.type==='score'){s.score=+a.score;did.push(a.score+' · '+esc(C().scoreName(+a.score,hole().par)));changed=true}
    else if(a.type==='putts'){closeApproach(s);s.putts=+a.n;did.push(a.n+' putt'+(+a.n===1?'':'s'));changed=true}
    else if(a.type==='penalty'){addPenalty(a.kind,a.n);did.push(`penalty +${a.n} (${a.kind==='ob'?'OB':a.kind})`);changed=true}
    else if(a.type==='fairway'){s.fw=a.value;did.push(a.value==='hit'?'fairway hit':'missed '+a.value);changed=true}
    else if(a.type==='note'){const t=a.target==='current'?lastShotOnHole():(findShot()||lastShotOnHole());
      if(t&&Object.keys(a.ctx||{}).every(k=>k==='transcript')){mergeCtx(t,{},a.ctx&&a.ctx.transcript||src);continue}   // just the raw words: keep them, say nothing
      if(t){mergeCtx(t,a.ctx,src);did.push(esc((did.length?'':shortClubName(t)+' · ')+(ctxSummary(t.ctx)||'note saved')));changed=true}else did.push('no shot to attach that note to')}
    else if(a.type==='aim'){const t=findShot()||lastShotOnHole();if(t){aimAt(t,String(a.where||'pin'));if(src)mergeCtx(t,{},src);did.push('aim: '+esc(String(a.where||'pin').replace('-',' ')));changed=true}}
    else if(a.type==='nav'){nav=a}
    else if(a.type==='unknown'&&a.say)did.push(esc(a.say))}
  if(!changed)undo.pop();else persist();
  if(nav){if(nav.hole)go(nav.hole);else if(nav.delta)go(cur+nav.delta)}
  src=str(src,200);const msg=did.length?did.join(', '):nav?'Hole '+cur:'Didn’t catch that';
  const last=findShot();
  if(changed&&last&&actions.some(a=>a.type==='shot'))showShotBar(last,(src?`“${esc(src)}” · `:'')+msg);
  else toast((src?`“${esc(src)}” · `:'')+msg,changed?{action:'Undo',icon:'undo',onAction:()=>doUndo()}:{});
  renderAll();
}
const shortClubName=s=>s&&s.club?s.club:'Shot';
/* the shot bar: confirmation + the two quick toggles + Add note; docked above the club strip (never over prev/next), 5s, tap its text to dismiss */
function showShotBar(shot,html){$('toast').classList.add('hide');const b=$('shotBar');$('sbTxt').innerHTML=html;b.dataset.id=shot.id;b.dataset.hole=cur;
  syncShotBar();b.classList.remove('hide');b.style.animation='none';void b.offsetWidth;b.style.animation='';armShotBar()}
function armShotBar(ms=5000){clearTimeout(sbTimer);sbTimer=setTimeout(()=>$('shotBar').classList.add('hide'),ms)}
function sbShot(){const b=$('shotBar');return findShot({hole:+b.dataset.hole,id:b.dataset.id})}
function syncShotBar(){const sh=sbShot(),c=(sh&&sh.ctx)||{};$('sbEx').setAttribute('aria-pressed',String(!!c.exclude));
  $('sbLie').setAttribute('aria-pressed',String(!!(c.lie&&!['tee','fairway','first-cut'].includes(c.lie))))}
function toggleCtx(sh,key){if(!sh)return;snap();const c=sh.ctx=sh.ctx||{};
  if(key==='exclude'){c.exclude=!c.exclude;if(c.exclude){c.weight=0;c.reason=c.reason||'marked don’t count'}else{delete c.weight;if(c.reason==='marked don’t count')delete c.reason}}
  else if(key==='lie'){const bad=c.lie&&!['tee','fairway','first-cut'].includes(c.lie);if(bad){delete c.lie;if(c.weight===.5)delete c.weight}else{c.lie='rough';if(!c.exclude)c.weight=.5}}
  invalidateModels();persist();renderAll()}
$('sbEx').onclick=()=>{toggleCtx(sbShot(),'exclude');syncShotBar();armShotBar()};
$('sbLie').onclick=()=>{toggleCtx(sbShot(),'lie');syncShotBar();armShotBar()};
$('sbNote').onclick=()=>{const sh=sbShot();if(sh)lastShot={hole:+$('shotBar').dataset.hole,id:sh.id};$('shotBar').classList.add('hide');listen('note')};
$('shotBar').addEventListener('click',e=>{if(!e.target.closest('button'))$('shotBar').classList.add('hide')});
$('sbUndo').onclick=()=>{$('shotBar').classList.add('hide');doUndo()};

/* club strip: Ball here (when your last shot is still open) · suggested · recent · More */
function stripTarget(){const h=hole(),o=origin();if(!h||!o)return null;const t=measure&&measure.mode==='target'&&measure.target?measure.target:h.center;return t?{from:o,to:t,yds:C().yards(o,t)}:null}
/* on the green (inside the mapped green, or within 12 yds of its centre when it isn't mapped) the club is the putter */
function onGreen(p,h){if(!p||!h)return false;const inPoly=(pt,poly)=>{let c=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if(!a||!b)continue;if(((a.lat>pt.lat)!==(b.lat>pt.lat))&&(pt.lon<(b.lon-a.lon)*(pt.lat-a.lat)/(b.lat-a.lat)+a.lon))c=!c}return c};
  if(Array.isArray(h.green)&&h.green.some(g=>Array.isArray(g)&&g.length>2&&inPoly(p,g)))return true;return !(h.green&&h.green.length)&&h.center&&C().yards(p,h.center)<12}
function suggested(){const st=stripTarget();if(!st||!D())return null;if(onGreen(st.from,hole()))return 'Putter';const h0=hole(),first=!(peek().shots||[]).some(x=>x.club!=='Putter'),teeBox=h0&&h0.tee&&C().yards(st.from,h0.tee)<45,driverOk=first&&teeBox&&(h0.par||4)>=4;
  const ms=models().filter(m=>(bagDist(m.club)!=null||m.n>0)&&(driverOk||m.club!=='Driver'));try{const pool=ms.length?ms:models(),r=D().suggestClub(st.yds,Object.fromEntries(pool.map(m=>[m.club,m])));return r&&typeof r==='object'?r.club:r||null}catch(e){return null}}
function recentClubs(){const out=[];const rs=[round,...rounds.slice().reverse()].filter(Boolean);
  for(const r of rs){const sc=(r.scores&&r.scores[ME])||{};const ss=Object.keys(sc).sort((a,b)=>b-a).flatMap(n=>(sc[n].shots||[]).slice().reverse());
    for(const x of ss)if(x.club&&!out.includes(x.club))out.push(x.club);if(out.length>=6)break}return out}
/* Track your last shot (v7 model): you walk to your ball, then record the shot you just hit.
   start = automatic (hole tee incl. a moved tee -> previous shot's end -> a penalty drop spot); end = you (GPS) or a map tap. */
function renderStrip(){}
function trackStart(n=cur){const s=(round&&round.scores[ME][n])||{},sh=s.shots||[],h=hole(n);const last=sh[sh.length-1];
  if(!last)return h&&h.tee?{p:P2(h.tee),from:'tee'}:{p:null,from:'tee'};
  if(last.type==='penalty')return{p:last.pos?P2(last.pos):null,from:'drop'};
  if(last.end)return{p:P2(last.end),from:'last',club:last.club};
  return{p:null,from:'last',club:last.club}}            // older data: the previous shot has no end recorded
/* the shot you just hit: start from trackStart(), end at `end`; aim inferred from the start */
function trackShot(club,end,transcript,endSource){const s=S();s.shots=s.shots||[];const st=trackStart();
  const pos=st.p?{lat:st.p.lat,lon:st.p.lon,acc:null}:null,e=end?{lat:end.lat,lon:end.lon}:null;
  const {aim,aimKind}=pos?inferAim(club,pos):{aim:null,aimKind:null};
  const shot={id:'s'+Date.now()+Math.random().toString(36).slice(2,5),club,t:Date.now(),pos,end:e,aim,aimKind,ctx:transcript?{transcript}:{}};
  if(endSource)shot.endSource=endSource;if(st.from==='tee'&&pos)shot.startSource='tee';
  s.shots.push(shot);lastShot={hole:cur,id:shot.id};invalidateModels();return shot}
function gpsEnd(){return me&&playerOn()?{lat:me.lat,lon:me.lon}:null}
function logTracked(club,end,src){if(!course)return;snap();const sh=trackShot(club,end,null,src);persist();renderAll();
  const d=sh.pos&&sh.end?R(C().yards(sh.pos,sh.end)):null;
  showShotBar(sh,`${esc(club)}${d!=null?` · ${d} yds`:sh.end?'':' · no end position'}`)}
let trWhere='gps',dispFrom=null;
function trackOrder(){const st=trackStart(),e=gpsEnd();let sug=null;
  if(st.p&&e&&D()){try{const ms=models().filter(m=>bagDist(m.club)!=null||m.n>0),r=D().suggestClub(C().yards(st.p,e),Object.fromEntries(ms.map(m=>[m.club,m])));sug=r&&typeof r==='object'?r.club:r}catch(x){}}
  if(!sug)sug=suggested();const order=[];if(sug)order.push(sug);for(const c of recentClubs())if(!order.includes(c))order.push(c);
  for(const b of bag())if(!order.includes(b.club))order.push(b.club);for(const c of allClubs())if(!order.includes(c))order.push(c);return{order,sug}}
function openTrack(){if(!course)return;selClub=null;trWhere=gpsEnd()?'gps':'map';const st=trackStart();dispFrom=st.p;renderTrack();openSheet('trackSheet')}
function renderTrack(){const {order,sug}=trackOrder(),gpsOk=!!gpsEnd(),st=trackStart();
  $('trSub').textContent=st.from==='tee'?'From the tee':st.from==='drop'?'From your drop':st.p?`From your last shot (${st.club||'shot'})`:'Start unknown: your last shot has no end';
  $('trGrid').innerHTML=order.map(c=>{const m=modelFor(c);return`<button data-c="${esc(c)}" class="${c===sug?'is-sug':''}${c===selClub?' is-on':''}">${esc(shortClub(c))}${m&&c!=='Putter'?`<small class="num">${R(m.meanDist)}</small>`:''}</button>`}).join('');
  qa('#trWhere button').forEach(b=>{b.setAttribute('aria-checked',String(b.dataset.w===trWhere));if(b.dataset.w==='gps')b.disabled=!gpsOk});
  const d=gpsOk&&st.p?R(C().yards(st.p,gpsEnd())):null;
  $('trNote').textContent=gpsOk?(trWhere==='map'?'You’ll tap where it ended up next.':d!=null?`That’s ${d} yds from where you hit it.`:''):me?'GPS says you’re not on this hole, so tap where it ended up.':'No GPS fix yet, so tap where it ended up.';
  const sb=$('trSave');sb.disabled=!selClub;sb.textContent=!selClub?'Pick a club':trWhere==='map'?`Tap where it ended · save ${selClub}`:`Save ${selClub}`}
$('trackBtn').onclick=openTrack;
$('trGrid').onclick=e=>{const b=e.target.closest('button[data-c]');if(!b)return;selClub=b.dataset.c;dispClub=selClub;renderTrack();renderDisp()};
$('trWhere').onclick=e=>{const b=e.target.closest('button[data-w]');if(!b||b.disabled)return;trWhere=b.dataset.w;renderTrack()};
$('trSave').onclick=async()=>{const c=selClub;if(!c)return;
  if(trWhere==='map'){const p=await pickOnMap(`Tap where your ${c} ended up`);if(!p){selClub=c;dispClub=c;renderTrack();openSheet('trackSheet');renderDisp();return}selClub=null;dispClub=null;dispFrom=null;logTracked(c,p,'map')}
  else{closeSheets();selClub=null;dispClub=null;dispFrom=null;logTracked(c,gpsEnd(),'gps')}renderDisp()};
/* choose a point on the map: NBMap.pickPoint when available, else the next tap (measure target) */
let pickRes=null;
function pickOnMap(prompt){return new Promise(res=>{let done=false;const finish=p=>{if(done)return;done=true;hideBanner();pickRes=null;res(p?{lat:p.lat,lon:p.lon}:null)};
  closeSheets();if(mapOK)try{NBMap.resetMeasure()}catch(e){}
  showBanner(prompt,()=>{if(mapOK&&NBMap.cancelPick)try{NBMap.cancelPick()}catch(e){}finish(null)});
  if(mapOK&&NBMap.pickPoint){Promise.resolve(NBMap.pickPoint({prompt})).then(finish,()=>finish(null))}else pickRes=finish})}

/* dispersion on the map */
function renderDisp(){
  if(!mapOK||!NBMap.setDispersion||!course)return;const on=NBStore.pref('dispOn',true)!==false,st=stripTarget();
  const club=dispClub,m=club&&modelFor(club);
  if(!m||!st||!D()){try{NBMap.setDispersion(null)}catch(e){}return}
  const from=dispFrom||st.from,tgt=measure&&measure.mode==='target'&&measure.target;
  const aim=tgt?P2(tgt):(C().yards(from,hole().center)<=m.meanDist*1.15?P2(hole().center):linePoint(from,m.meanDist)||P2(hole().center));
  let e95=null,e68=null;try{e95=D().ellipse(m,from,aim,.95);e68=D().ellipse(m,from,aim,.68)}catch(e){}
  const ax=e=>e?{lg:e.long95??e.long??e.semiLong??e.a??0,lt:e.lat95??e.lat??e.semiLat??e.b??0}:{lg:0,lt:0};const a95=ax(e95),a68=ax(e68);
  /* headline = the 68% pattern ("2 of 3 shots"), width x depth; the 95% ring stays faint on the map */
  if(!on||!e95){try{NBMap.setDispersion(null)}catch(e){}return}
  let d=null;if(D().mapDispersion){try{d=D().mapDispersion(m,P2(from),aim)}catch(e){}}
  if(!d)d={from:P2(from),aim,center:e95.center,long95:a95.lg,lat95:a95.lt,long68:a68.lg,lat68:a68.lt,bearing:e95.bearing??bearing(from,aim),source:m.source};
  d.label=`${shortClub(club)} · ${R(m.meanDist)} · ${R(2*a68.lt)}×${R(2*a68.lg)}`;
  try{NBMap.setDispersion(d)}catch(e){console.warn(e)}
}
function renderShotDots(){if(!mapOK||!NBMap.setShotDots)return;const sh=realShots(peek());
  try{NBMap.setShotDots(sh.filter(x=>x.end).map(x=>({lat:x.end.lat,lon:x.end.lon,club:x.club})))}catch(e){}}
$('dispToggleSet').addEventListener('change',()=>{NBStore.setPref('dispOn',$('dispToggleSet').checked);renderDisp()});

/* shots sheet: list (change club / don't count / bad lie / move / delete) + full club grid */
function shotDist(x){return x.pos&&x.end?R(C().yards(x.pos,x.end)):null}
function renderShotList(){
  const h=hole();if(!h)return;const sh=peek().shots||[];let k=0;
  $('ssShotHint').textContent=sh.length?'':(me&&playerOn()?'pick a club on the map screen to track':'optional');
  $('shotList').innerHTML=sh.length?sh.map(x=>{
    if(x.type==='penalty')return`<div class="shot-row is-pen" data-id="${esc(x.id)}"><span class="shot-n pen">+${intIn(x.strokes,0,4)||1}</span><span class="shot-club static">Penalty</span>
      <span class="shot-d"><span>${esc({hazard:'Hazard',ob:'OB / lost',unplayable:'Unplayable',lost:'Lost ball'}[x.kind]||'Drop')}</span><small>${x.pos?'next shot starts at the drop':'no drop position'}</small></span>
      <span class="shot-acts"><button class="mini-tog danger" data-act="del" aria-label="Delete penalty">${ic('trash')}</button></span></div>`;
    k++;const d=shotDist(x),c=x.ctx||{},bad=c.lie&&!['tee','fairway','first-cut'].includes(c.lie),sum=ctxSummary(c);
    return`<div class="shot-row${c.exclude?' is-ex':''}${pickFor===x.id?' is-pick':''}" data-id="${esc(x.id)}">
      <span class="shot-n">${k}</span>
      <button class="shot-club" data-act="club">${esc(shortClub(x.club||'?'))}${ic('chev-d')}</button>
      <span class="shot-d">${d!=null?`<b class="num">${d}</b> yds`:c.penalty?'<i>into trouble</i>':x.pos?(x.club==='Putter'?'':'<i>in play</i>'):'<i>no position</i>'}${sum?`<small>${esc(sum)}</small>`:''}</span>
      <span class="shot-acts">
        <button class="mini-tog" data-act="ex" aria-pressed="${!!c.exclude}" aria-label="Don’t count">${ic('ban')}</button>
        <button class="mini-tog" data-act="lie" aria-pressed="${!!bad}" aria-label="Bad lie">${ic('grass')}</button>
        <button class="mini-tog" data-act="move" aria-label="Move where it ended up">${ic('loc')}</button>${k===1&&x.pos?`<button class="mini-tog" data-act="movestart" aria-label="Move where it was hit from">${ic('target')}</button>`:''}
        <button class="mini-tog danger" data-act="del" aria-label="Delete shot">${ic('trash')}</button></span></div>`}).join('')
    :'<p class="empty-note">No shots tracked. That’s fine: just set the score.</p>';
}
function renderClubSheet(){const sh=peek().shots||[],sug=suggested();
  $('clubTitle').textContent=pickFor?'Change club':'All clubs';
  $('clubSub').textContent=pickFor?`For shot ${realShots(peek()).findIndex(x=>x.id===pickFor)+1}`:'Pick a club, then confirm on the map screen';
  $('clubGrid').innerHTML=allClubs().map(c=>{const m=modelFor(c);return`<button data-c="${esc(c)}" class="${c===sug?'is-sug':''}">${esc(shortClub(c))}${m&&c!=='Putter'?`<small class="num">${R(m.meanDist)}</small>`:''}</button>`}).join('')}
const renderShotSheet=()=>{if(!$('clubSheet').classList.contains('hide'))renderClubSheet();if(!$('scoreSheet').classList.contains('hide'))renderShotList()};
$('clubGrid').onclick=e=>{const b=e.target.closest('button[data-c]');if(!b)return;const c=b.dataset.c;
  if(pickFor){const sh=(S().shots||[]).find(x=>x.id===pickFor);if(sh){snap();sh.club=c;invalidateModels();persist()}pickFor=null;renderScoreSheet();openSheet('scoreSheet');renderAll();return}
  closeSheets()};
$('shotList').onclick=e=>{const b=e.target.closest('button[data-act]');if(!b)return;const id=b.closest('.shot-row').dataset.id,s=S(),i=(s.shots||[]).findIndex(x=>x.id===id),sh=s.shots[i];if(!sh)return;
  const act=b.dataset.act;
  if(act==='club'){pickFor=id;renderClubSheet();openSheet('clubSheet');return}
  if(act==='ex')toggleCtx(sh,'exclude');else if(act==='lie')toggleCtx(sh,'lie');
  else if(act==='del'){snap();s.shots.splice(i,1);
    if(sh.type==='penalty'){const p=s.shots.slice(0,i).reverse().find(x=>x.type!=='penalty');if(p&&p.ctx)delete p.ctx.penalty;s.pen=penStrokes(s)}
    else{const p=s.shots[i-1];if(p&&p.end&&sh.pos&&p.end.lat===sh.pos.lat&&p.end.lon===sh.pos.lon){const nx=s.shots[i];p.end=nx&&nx.pos&&nx.type!=='penalty'?{lat:nx.pos.lat,lon:nx.pos.lon}:null}}
    invalidateModels();persist();renderAll();toast(sh.type==='penalty'?'Penalty removed':'Shot deleted',{action:'Undo',icon:'undo',onAction:()=>doUndo()})}
  else if(act==='move'){const ref={hole:cur,id,field:'end'};pickOnMap(`Tap where shot ${realShots(s).indexOf(sh)+1} ended up`).then(p=>{if(p)finishRelocate(p,ref)})}
  else if(act==='movestart'){const ref={hole:cur,id};pickOnMap('Tap where you hit it from').then(p=>{if(p)finishRelocate(p,ref)})}
  renderShotList()};

/* penalty / drop: the shot that went in keeps no end (unless you tap where it went in); the next shot starts at the drop */
function addPenalty(kind,strokes){const s=S();s.shots=s.shots||[];const prev=realShots(s).slice(-1)[0];
  if(prev&&!(prev.ctx&&prev.ctx.penalty)){prev.ctx=Object.assign({},prev.ctx,{penalty:kind==='drop'?'hazard':kind})}
  const on=playerOn()&&me;s.shots.push({id:'p'+Date.now(),type:'penalty',strokes,kind,pos:on?{lat:me.lat,lon:me.lon}:null,t:Date.now()});
  s.pen=penStrokes(s);invalidateModels();return prev}
$('penBtn').onclick=()=>$('penChoices').classList.toggle('hide');
$('penChoices').onclick=e=>{const b=e.target.closest('button[data-k]');if(!b)return;snap();const prev=addPenalty(b.dataset.k,+b.dataset.n);persist();$('penChoices').classList.add('hide');renderAll();renderScoreSheet();
  toast(`Penalty +${b.dataset.n}${prev?` · ${esc(prev.club||'last shot')} won’t count as ending at the drop`:''}`,prev&&prev.pos?{action:'Mark where it went',onAction:()=>{const ref={hole:cur,id:prev.id,field:'end'};pickOnMap('Tap where the ball went in or out').then(p=>{if(p)finishRelocate(p,ref)})},ms:6000}:{action:'Undo',icon:'undo',onAction:()=>doUndo()})};
/* banner for one-tap map modes (move a shot, mark where it went, move the tee) */
function showBanner(text,onCancel){$('bannerTxt').textContent=text;$('banner').classList.remove('hide');$('bannerX').onclick=()=>{hideBanner();onCancel&&onCancel()}}
function hideBanner(){$('banner').classList.add('hide')}
/* fairway hit/miss comes from the tracked tee shot's end (NBDisp.fairwayResult); otherwise left as entered (null) */
function deriveFw(n){const s=round&&round.scores[ME][n],h=hole(n);if(!s||!h||(h.par||4)<4||!D()||!D().fairwayResult)return;const tee=realShots(s)[0];if(!tee||!tee.end)return;
  try{const r=D().fairwayResult(tee,h);if(r)s.fw=r}catch(e){}}
function finishRelocate(p,ref){const sh=findShot(ref);if(!sh)return;
  snap();const s=round.scores[ME][ref.hole];
  if(ref.field==='end'){const old=sh.end,i=s.shots.indexOf(sh),nx=s.shots[i+1];sh.end={lat:p.lat,lon:p.lon};sh.ctx=Object.assign({},sh.ctx,{endMarked:true});
    if(nx&&nx.type!=='penalty'&&nx.pos&&old&&C().yards(nx.pos,old)<1)nx.pos={lat:p.lat,lon:p.lon,acc:null}}
  else{const i=s.shots.indexOf(sh),prev=s.shots[i-1];sh.pos={lat:p.lat,lon:p.lon,acc:null};if(prev&&prev.type!=='penalty'&&prev.club!=='Putter'&&!(prev.ctx&&prev.ctx.penalty))prev.end={lat:p.lat,lon:p.lon}}
  invalidateModels();persist();$('toast').classList.add('hide');
  setTimeout(()=>{try{NBMap.resetMeasure()}catch(e){}},0);renderAll();toast(ref.field==='end'?'Moved where it ended':'Moved where it was hit from',{action:'Undo',icon:'undo',onAction:()=>doUndo()})}

/* tees: pick a set (GolfKit, cached forever) and move the tee by hand */
async function teeData(name,onProg){const id=course.id,out={holes:{}};const hs=course.holes.map(h=>h.n);let steps=1+hs.length,done=0;const tick=()=>onProg&&onProg(++done,steps);
  let card=null;try{card=await gk('get_tee_scorecard',{courseId:id,tee:name})}catch(e){}tick();
  const ch=card&&(C().findKey(card,['holes'])||[]);
  if(Array.isArray(ch))for(const x of ch){const n=numOr(x.number??x.hole??x.n);if(n==null)continue;out.holes[n]={par:numOr(x.par),yards:numOr(x.yards??x.length??x.distance),si:numOr(x.strokeIndex??x.handicap??x.si)}}
  let offline=false;
  for(const n of hs){let bx=null;try{bx=await gk('get_tee_boxes',{courseId:id,hole:n})}catch(e){offline=true}tick();
    const list=bx&&(Array.isArray(bx)?bx:C().findKey(bx,['boxes','teeBoxes','tee_boxes','results','tees']));
    if(Array.isArray(list)){const want=String(name).toLowerCase();
      const box=list.find(b=>{const ts=C().findKey(b,['teeSets','tees','sets','matches','matchedTees'])||[];return(Array.isArray(ts)?ts:[ts]).some(t=>String(typeof t==='object'?(t&&(t.name??t.tee)):t).toLowerCase()===want)});
      if(box){const rg=C().rings(box).map(r=>r.map(C().asPt).filter(Boolean)).filter(r=>r.length>2);let p=null;
        if(rg.length){const pts=rg[0];p={lat:pts.reduce((a,q)=>a+q.lat,0)/pts.length,lon:pts.reduce((a,q)=>a+q.lon,0)/pts.length}}else p=C().asPt(C().findKey(box,['center','centroid','location','point'])||box);
        if(p){out.holes[n]=Object.assign(out.holes[n]||{},{tee:p})}}}}
  return{data:out,offline,hasCard:Array.isArray(ch)&&ch.length>0}}
async function openTees(){if(!course)return;const list=$('teeList'),cur0=teeSetName();openSheet('teeSheet');$('teeLoad').classList.add('hide');
  if(course.demo||String(course.id)==='demo'){list.innerHTML='<div class="cell"><span class="cell-sub">Tee sets come with courses loaded from GolfKit.</span></div>';return}
  list.innerHTML='<div class="cell"><span class="cell-sub">Loading tee sets…</span></div>';let names=[];
  try{const lt=await gk('list_tees',{courseId:course.id});const arr=Array.isArray(lt)?lt:C().findKey(lt,['tees','teeSets','results'])||[];
    names=(Array.isArray(arr)?arr:[]).map(t=>typeof t==='string'?t:t&&(t.name??t.tee??t.color)).filter(x=>typeof x==='string'&&x).map(x=>x.slice(0,30))}
  catch(e){names=Object.keys(course.teeSets||{});if(!names.length){list.innerHTML=`<div class="cell"><span class="cell-sub">Can’t load tee sets right now (${esc(e.message)}). Your yardages and tees from the map still work.</span></div>`;return}}
  if(!names.length){list.innerHTML='<div class="cell"><span class="cell-sub">GolfKit has no tee sets for this course.</span></div>';return}
  list.innerHTML=names.map(nm=>`<button class="cell cell-btn" data-tee="${esc(nm)}"><span class="cell-main"><span class="cell-title">${esc(nm)}</span><span class="cell-sub">${course.teeSets&&course.teeSets[nm]?'saved on this phone':'downloads once, then free'}</span></span>${nm===cur0?ic('check','ic tee-check'):''}</button>`).join('')}
$('teeList').onclick=async e=>{const b=e.target.closest('[data-tee]');if(!b)return;const nm=b.dataset.tee;
  $('teeLoad').classList.remove('hide');$('teeBar').style.width='0';$('teeMsg').textContent='Getting yardages and tee spots…';
  let r=null;if(!(course.teeSets&&course.teeSets[nm]))r=await teeData(nm,(d,t)=>{$('teeBar').style.width=Math.round(100*d/t)+'%';$('teeMsg').textContent=`Hole ${Math.min(d,course.holes.length)} of ${course.holes.length}…`});
  if(r){if(!r.hasCard&&!Object.keys(r.data.holes).length){$('teeMsg').textContent=r.offline?'You’re offline and this tee set isn’t saved yet. Try again with signal.':'GolfKit had no data for that tee set.';return}
    course.teeSets=Object.assign({},course.teeSets,{[nm]:r.data});await safe(NBStore.saveCourse(course))}
  round.tee=nm;NBStore.setPref('tee:'+course.id,nm);invalidateModels();persist();shownKey='';closeSheets();renderAll();
  toast(`${esc(nm)} tees${r&&r.offline?' · some tee spots unavailable offline':''}`)};
$('teePickBtn').onclick=openTees;
$('teeMoveBtn').onclick=()=>{const b=baseHole(),h=hole();const near=me&&b&&b.tee&&C().yards(me,b.tee)<60;
  $('mtHere').disabled=!(near||playerOn());$('mtHereSub').textContent=near||playerOn()?'Stand on the tee you’re playing':'Get within 60 yds of the tee to use this';
  $('mtReset').classList.toggle('hide',!h.teeMoved);$('mtKeep').checked=false;openSheet('moveTeeSheet')};
function setTee(p,keep){const n=cur;if(keep){course.teeOverrides=Object.assign({},course.teeOverrides,{[n]:{lat:p.lat,lon:p.lon}});safe(NBStore.saveCourse(course))}
  else{round.teeOverrides=Object.assign({},round.teeOverrides,{[n]:{lat:p.lat,lon:p.lon}})}
  persist();shownKey='';renderAll();toast(`Tee moved${keep?' for this course':' for today'}`,{action:'Undo',onAction:()=>resetTee()})}
function resetTee(){const n=cur;if(round.teeOverrides)delete round.teeOverrides[n];if(course.teeOverrides&&course.teeOverrides[n]){delete course.teeOverrides[n];safe(NBStore.saveCourse(course))}persist();shownKey='';renderAll()}
$('mtHere').onclick=()=>{if(!me)return;const keep=$('mtKeep').checked;closeSheets();setTee(me,keep)};
$('mtTap').onclick=()=>{const keep=$('mtKeep').checked,n=cur;pickOnMap('Tap the map where the tee is').then(p=>{if(p&&n===cur)setTee(p,keep)})};
$('mtReset').onclick=()=>{closeSheets();resetTee();toast('Tee reset to the map')};


/* my bag */
function renderBagSub(){const b=NBStore.pref('bag',null);$('bagSub').textContent=Array.isArray(b)&&b.length?`${b.length} clubs · ${b.map(x=>shortClub(x.club)+' '+x.dist).slice(0,4).join(', ')}…`:'Typical distances for your handicap · tap to set your own'}
function renderBag(){$('bagHcp').value=prof().hcp||'';const cur=bag();
  $('bagList').innerHTML=allClubs().filter(c=>c!=='Putter').map(c=>{const x=cur.find(b=>b.club===c);return`<div class="cell cell-input bag-row"><label class="cell-label" for="bag_${esc(c).replace(/\W/g,'')}">${esc(c)}</label><input id="bag_${esc(c).replace(/\W/g,'')}" data-c="${esc(c)}" inputmode="numeric" placeholder="not in bag" value="${x?x.dist:''}"><span class="bag-unit">yds</span></div>`}).join('')}
function saveBag(){const out=qa('#bagList input').map(i=>({club:i.dataset.c,dist:parseInt(i.value,10)})).filter(x=>x.dist>0&&x.dist<400);NBStore.setPref('bag',out);invalidateModels();renderBagSub();if(view==='play')renderAll()}
$('bagList').addEventListener('change',saveBag);
$('bagHcp').addEventListener('change',()=>{const p=prof();p.hcp=$('bagHcp').value.trim();NBStore.setPref('me',p);$('pHcp').value=p.hcp;invalidateModels()});
$('bagReset').onclick=()=>{if(!D())return;NBStore.setPref('bag',D().defaultBag(hcpNum()));invalidateModels();renderBag();renderBagSub();toast('Bag reset to typical distances for your handicap')};
const openBag=()=>{renderBag();openSheet('bagSheet')};
$('bagBtn').onclick=openBag;$('bagBtn2').onclick=openBag;

/* stats: dispersion cards */
$('statsTabs').onclick=e=>{const b=e.target.closest('button[data-t]');if(!b)return;statsTab=b.dataset.t;
  qa('#statsTabs button').forEach(x=>x.setAttribute('aria-checked',String(x===b)));$('dispView').classList.toggle('hide',statsTab!=='disp');$('scoringView').classList.toggle('hide',statsTab==='disp');
  if(statsTab==='disp')renderDispStats()};
function renderDispStats(){
  if(!D()){$('dispGrid').innerHTML='<p class="empty-note">Dispersion isn’t available right now.</p>';return}
  invalidateModels();const all=[...rounds.filter(r=>!round||r.id!==round.id),...(round?[round]:[])];let shots=[];try{shots=D().extractShots(all,course,bag(),hcpNum())||[]}catch(e){}
  const ms=models(),inBag=new Set(bag().map(b=>b.club));
  const list=ms.filter(m=>m.club!=='Putter'&&(inBag.has(m.club)||m.n>0));
  const used=shots.filter(s=>s.weight>0&&!s.excluded).length;
  $('dispNote').textContent=shots.length?`${used} tracked shot${used===1?'':'s'} counted${shots.length>used?` · ${shots.length-used} set aside`:''}. Clubs start from typical numbers for your handicap and shift toward your own as you track.`:'Estimates for your handicap. Log shots on the map screen (tap a club chip) and each club learns your real spread.';
  const BADGE={prior:['Estimate','b-est'],blend:['Learning','b-learn'],learned:['Your data','b-mine']};
  $('dispGrid').innerHTML=list.map(m=>{const e=axes(m),mine=shots.filter(s=>s.club===m.club),bd=BADGE[m.source]||BADGE.prior;
    return`<div class="disp-card"><div class="dc-top"><b>${esc(m.club)}</b><span class="dc-badge ${bd[1]}">${bd[0]}</span></div>
      <div class="dc-dist"><span class="num">${R(m.meanDist)}</span><small>yds</small></div>
      ${dispPlot(m,e,mine)}
      <div class="dc-head68"><span class="dc-k">2 of 3 shots</span><span><b class="num">${R(e.w68)}</b> wide × <b class="num">${R(e.d68)}</b> deep</span></div>
      <div class="dc-meta"><span>95% within ${R(e.w)} × ${R(e.d)}</span><span><b class="num">${mine.length}</b> shot${mine.length===1?'':'s'}</span></div></div>`}).join('')||'<p class="empty-note">Add clubs in My bag to see estimates.</p>';
}
/* 95% width x depth (full axes, yards) from NBDisp.ellipse; falls back to sd*2.45 */
function axes(m){let e=null,e6=null;try{e=D().ellipse(m,{lat:38.56,lon:-121.69},{lat:38.5615,lon:-121.69},.95);e6=D().ellipse(m,{lat:38.56,lon:-121.69},{lat:38.5615,lon:-121.69},.68)}catch(x){}
  const lg=e?(e.long95??e.long??e.semiLong??e.a):null,lt=e?(e.lat95??e.lat??e.semiLat??e.b):null;
  const lg6=m.long68??(e&&e.long68)??(e6?(e6.long??e6.a):null),lt6=m.lat68??(e&&e.lat68)??(e6?(e6.lat??e6.b):null);
  /* secondary "most shots within": 1-D 95% marginals (±1.96σ) when NBDisp provides them, else the joint ellipse */
  const lr95=m.lr95??(e&&e.lr95),dp95=m.depth95??(e&&e.depth95);
  return{lg:lg??m.sdLong*2.45,lt:lt??m.sdLat*2.45,w:2*(lr95??lt??m.sdLat*1.96),d:2*(dp95??lg??m.sdLong*1.96),w68:2*(lt6??m.sdLat*1.52),d68:2*(lg6??m.sdLong*1.52)}}
function dispPlot(m,e,shots){const W=140,H=110,sc=Math.min((W/2-8)/Math.max(e.lt,10,...shots.map(s=>Math.abs(s.lateral||0))),(H/2-8)/Math.max(e.lg,10,...shots.map(s=>Math.abs((s.dist||0)-m.meanDist)))),cx=W/2,cy=H/2;
  const bx=(m.biasLat||0)*sc;
  const dots=shots.map(s=>{const x=cx+(s.lateral||0)*sc,y=cy-((s.dist||m.meanDist)-m.meanDist)*sc,ex=s.weight===0||s.excluded;return`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.2" class="${ex?'dot-ex':'dot-in'}"/>`}).join('');
  return`<svg class="dc-plot" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(m.club)} dispersion"><line x1="${cx}" y1="4" x2="${cx}" y2="${H-4}" class="dc-axis"/><line x1="4" y1="${cy}" x2="${W-4}" y2="${cy}" class="dc-axis"/>
    <ellipse cx="${cx+bx}" cy="${cy}" rx="${(e.lt*sc).toFixed(1)}" ry="${(e.lg*sc).toFixed(1)}" class="dc-e95"/><ellipse cx="${cx+bx}" cy="${cy}" rx="${(e.lt*sc*.62).toFixed(1)}" ry="${(e.lg*sc*.62).toFixed(1)}" class="dc-e68"/>${dots}</svg>`}

/* smart voice status (Setup) */
async function renderVoiceStatus(){const el=$('voiceStatus'),dot=$('voiceDot');if(!el)return;let st=null;
  if(window.NBVoice&&NBVoice.status){try{if(NBVoice.available)NBVoice.available();st=await NBVoice.status()}catch(e){}}
  const online=navigator.onLine!==false&&!!window.NBVoice&&!!st&&(st.available===true||st.online===true);
  const rem=st&&st.remaining!=null?st.remaining:null;
  if(st&&st.limitedUntil&&st.limitedUntil>Date.now()){el.textContent='Daily limit reached · using basic phrases until tomorrow';dot.className='dot warn';return}
  el.textContent=online?`On · talk normally${rem!=null?` · ${rem} left today`:''}`:'Offline · using basic phrases';dot.className='dot'+(online?' ok':' warn')}

/* ---------- 15. SHEETS + TOAST ---------- */
function openSheet(id){$('shotBar').classList.add('hide');qa('.sheet').forEach(s=>s.classList.add('hide'));$('scrim').classList.remove('hide');$(id).classList.remove('hide');$(id).scrollTop=0}
function closeSheets(){if(!$('trackSheet').classList.contains('hide')){dispClub=null;selClub=null;dispFrom=null;setTimeout(renderDisp,0)}qa('.sheet').forEach(s=>s.classList.add('hide'));$('scrim').classList.add('hide');if(askRes){const r=askRes;askRes=null;r(false)}}
/* ask(): bottom-sheet confirm (HIG action sheet). Resolves true/false. Use for anything that spends money or removes data. */
let askRes=null;
/* o.alt adds a second choice (resolves 'alt'); body is trusted markup built from numbers/esc() only */
function ask(title,body,ok,o={}){return new Promise(res=>{
  if(askRes)askRes(false);$('askTitle').textContent=title;$('askBody').innerHTML=body;const b=$('askOk');b.textContent=ok;b.classList.toggle('btn-destructive',!!o.danger);
  const alt=$('askAlt');alt.classList.toggle('hide',!o.alt);alt.textContent=o.alt||'';
  openSheet('askSheet');askRes=res;
  b.onclick=()=>{askRes=null;closeSheets();res(true)};alt.onclick=()=>{askRes=null;closeSheets();res('alt')};$('askCancel').onclick=()=>closeSheets()})}
$('scrim').onclick=closeSheets;
qa('[data-close]').forEach(b=>b.addEventListener('click',closeSheets));
/* drag a sheet's grip down to dismiss */
qa('.sheet').forEach(sh=>{let y0=null;const g=sh.querySelector('.sheet-grip');
  sh.addEventListener('pointerdown',e=>{if(e.target===g||(sh.scrollTop<=0&&e.clientY-sh.getBoundingClientRect().top<40))y0=e.clientY});
  sh.addEventListener('pointermove',e=>{if(y0!=null&&e.clientY-y0>0)sh.style.transform=`translateY(${e.clientY-y0}px)`});
  const end=e=>{if(y0==null)return;const dy=(e.clientY||y0)-y0;y0=null;sh.style.transform='';if(dy>70)closeSheets()};
  sh.addEventListener('pointerup',end);sh.addEventListener('pointercancel',end)});
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeSheets()});
let toastT=null;
function toast(html,o={}){
  const t=$('toast'),a=$('toastAct');$('toastTxt').innerHTML=html;$('shotBar').classList.add('hide');clearTimeout(toastT);
  if(o.action){a.innerHTML=(o.icon?ic(o.icon):'')+esc(o.action);a.classList.remove('hide');a.onclick=()=>{t.classList.add('hide');o.onAction&&o.onAction()}}else a.classList.add('hide');
  t.onclick=e=>{if(!e.target.closest('.toast-act'))t.classList.add('hide')};  // it sits on the hole bar: one tap clears it
  t.classList.remove('hide');t.style.animation='none';void t.offsetWidth;t.style.animation='';
  toastT=setTimeout(()=>t.classList.add('hide'),o.ms||(o.action?4500:2600));
}

/* test hook (harmless in production) */
window.NBApp={get state(){return{course,round,cur,me,measure,view}},go,show,openSheet,closeSheets,loadDemo,apply,toast,voice:(t,m)=>handleTranscript(t,m||'cmd'),models:()=>models()};

if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);else boot();
})();
