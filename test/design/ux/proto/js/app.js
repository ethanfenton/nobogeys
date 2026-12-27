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
const fmtDate=s=>{if(!s)return'';const d=new Date(typeof s==='number'?s:String(s).length<=10?s+'T12:00':s);return isNaN(d)?String(s):d.toLocaleDateString(undefined,{month:'short',day:'numeric',year:d.getFullYear()===new Date().getFullYear()?undefined:'numeric'})};
const fmtBytes=b=>b==null?'':b<1e6?Math.max(1,Math.round(b/1e3))+' KB':(b/1e6).toFixed(b<1e7?1:0)+' MB';
const C=()=>window.NBCore;
const safe=p=>Promise.resolve(p).catch(e=>{console.warn(e);return null});

/* ---------- 1. STATE + BOOT ---------- */
const ME='me';
const CLUBS=['Driver','3 wood','5 wood','Hybrid','4 iron','5 iron','6 iron','7 iron','8 iron','9 iron','PW','GW','SW','LW','Putter'];
let course=null,round=null,cur=1,rounds=[],me=null,measure=null,view='play',undo=[],gpsErr='Finding GPS…',dismissed={},mapView='hole',mapOK=false,shownKey='';

async function boot(){
  if(!window.NBCore||!window.NBStore){document.body.insertAdjacentHTML('beforeend','<p style="position:fixed;inset:auto 20px 50% 20px;text-align:center;color:#fff">NoBogeys could not start: a script failed to load. Reload the page.</p>');return}
  try{await NBStore.ready}catch(e){console.warn('store ready failed',e)}
  applyTheme(NBStore.pref('theme',''));
  course=await safe(NBStore.activeCourse());
  round=await safe(NBStore.getRound());
  rounds=(await safe(NBStore.listRounds()))||[];
  cur=+NBStore.pref('hole',1)||1;
  if(course)cur=Math.min(Math.max(1,cur),course.holes.length);
  initSetupFields();
  mountMap();
  startGPS();
  show('play');
  const mr=NBStore.migrationReport;
  if(mr&&mr.migrated)toast(`Welcome to NoBogeys. ${course?esc(course.name.replace(/\s*\(.*\)$/,''))+' and your round came along':'Your data came along'}, nothing re-downloaded.`,{ms:5000});
}

/* ---------- 2. THEME / PREFS ---------- */
function applyTheme(t){document.documentElement.dataset.theme=t==='sun'?'sun':'';
  document.querySelector('meta[name=theme-color]').content=t==='sun'?'#EEEDE6':'#0A0E0C';
  if($('sunToggle'))$('sunToggle').checked=t==='sun';if(mapOK)NBMap.redraw()}
const prof=()=>NBStore.pref('me',{name:'',hcp:''})||{name:'',hcp:''};

/* ---------- 3. TABS ---------- */
function show(v){
  if(view!==v)$('toast').classList.add('hide');view=v;$('app').dataset.view=v;
  for(const s of['play','card','stats','setup'])$('v'+s[0].toUpperCase()+s.slice(1)).classList.toggle('hide',s!==v);
  qa('#tabs button').forEach(b=>b.dataset.v===v?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current'));
  if(v==='play'){renderPlay();if(mapOK)requestAnimationFrame(()=>NBMap.redraw())}
  if(v==='card')renderCard();
  if(v==='stats')renderStats();
  if(v==='setup')renderSetup();
}
qa('#tabs button').forEach(b=>b.onclick=()=>show(b.dataset.v));

/* ---------- 4. ROUND MODEL ---------- */
const hole=(n=cur)=>course&&course.holes.find(h=>h.n===n);
const pars=()=>Object.fromEntries((course?course.holes:[]).map(h=>[h.n,h.par]));
function newRound(){const p=prof();
  round={id:'r'+Date.now(),date:today(),courseId:course.id,courseName:course.name,tee:course.tee||'',players:[{id:ME,name:p.name||'Me',hcp:p.hcp||''}],scores:{[ME]:{}}};
  cur=1;undo=[];persist()}
function ensureRound(){if(course&&(!round||round.courseId!==course.id||!round.scores||!round.scores[ME]))newRound()}
function S(n=cur){const sc=round.scores[ME];return sc[n]||(sc[n]={score:null,putts:null,fw:null,pen:0,shots:[]})}
const peek=(n=cur)=>(round&&round.scores[ME][n])||{};
function persist(){if(round)safe(NBStore.saveRound(round));NBStore.setPref('hole',cur)}
function snap(){undo.push(JSON.stringify(round));if(undo.length>60)undo.shift()}
function change(fn,n=cur){snap();const s=S(n);if(!s.shots)s.shots=[];fn(s);persist();renderAll()}
function doUndo(){const s=undo.pop();if(!s){toast('Nothing to undo');return false}round=JSON.parse(s);persist();renderAll();return true}
function renderAll(){if(view==='play')renderPlay();if(view==='card')renderCard();if(!$('scoreSheet').classList.contains('hide'))renderScoreSheet();if(!$('clubSheet').classList.contains('hide'))renderClubShots()}

/* commands from voice / pickers */
function apply(cmd,src){
  if(!hole())return;const did=[];let nav=false;
  if(cmd.undo){if(doUndo())did.push('undone')}
  else{snap();const s=S();if(!s.shots)s.shots=[];
    if(cmd.club){s.shots.push({club:cmd.club,pos:me&&!me.demo?{lat:me.lat,lon:me.lon}:me?{lat:me.lat,lon:me.lon}:null,t:Date.now()});const d=me&&hole().center?R(C().yards(me,hole().center)):null;did.push(cmd.club+(me?' tagged'+(d?` · ${d} to pin`:''):' (no GPS fix)'))}
    if(cmd.putts!=null){s.putts=cmd.putts;did.push(cmd.putts+' putt'+(cmd.putts===1?'':'s'))}
    if(cmd.pen!=null){s.pen=cmd.pen;did.push(cmd.pen+' penalty')}
    if(cmd.fw){s.fw=cmd.fw;did.push(cmd.fw==='hit'?'fairway hit':'missed '+cmd.fw)}
    if(cmd.score!=null){s.score=cmd.score;did.push(cmd.score+' · '+C().scoreName(cmd.score,hole().par))}
    if(!did.length)undo.pop();persist();
    if(cmd.nav){go(cur+cmd.nav);nav=true}if(cmd.goto){go(cmd.goto);nav=true}}
  const msg=did.length?did.join(', '):nav?'Hole '+cur:'Didn’t catch that';
  toast((src?`“${esc(src)}” · `:'')+esc(msg),did.length&&!cmd.undo?{action:'Undo',icon:'undo',onAction:()=>doUndo()}:{});
  renderAll();
}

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
  const padTop=Math.round((hb.bottom||74)+34),padBottom=Math.round(H-(ab.top||H-150)+16);
  try{NBMap.mount($('map'),{tileURL:u=>NBStore.tileURL(u),cacheTile:u=>NBStore.cacheTile(u),padTop,padBottom,padSide:18,onMeasure:m=>{
      const ko=o=>o?o.kind+o.lat.toFixed(6)+o.lon.toFixed(6):'',moved=ko(m.origin)!==ko(measure&&measure.origin);
      measure=m;renderMeasure();if(moved&&view==='play'&&course)renderRF()}});mapOK=true}
  catch(e){console.warn('map mount failed',e);$('mapFallback').textContent='Map failed to start.';$('mapFallback').classList.remove('hide')}
}
function syncMap(){
  if(!mapOK||!course)return;const h=hole();if(!h)return;const key=course.id+':'+cur;
  if(key!==shownKey){shownKey=key;measure=null;try{NBMap.showHole(h)}catch(e){console.warn(e)}$('viewBtn').setAttribute('aria-pressed','false');renderMeasure()}
  try{NBMap.setShots(peek().shots||[])}catch(e){}
}
/* the map decides where measuring starts (you, the tee, or a dragged marker); the rangefinder and hazards
   use the same origin so the big number always matches the line on the map */
const mOrigin=()=>measure&&measure.origin;
const onHole=()=>{const o=mOrigin();if(o)return o.kind==='me';const h=hole();return !!(!mapOK&&me&&h&&h.center&&C().yards(me,h.center)<650)};
const origin=()=>mOrigin()||(onHole()?me:(hole()||{}).tee);

function renderPlay(){
  const has=!!(course&&course.holes&&course.holes.length);
  $('vPlay').classList.toggle('no-course',!has);$('emptyPlay').classList.toggle('hide',has);
  if(!has)return;
  ensureRound();const h=hole()||course.holes[0];
  /* header */
  $('hNum').textContent=cur;
  $('hPar').textContent='Par '+(h.par??'–');
  $('hSub').textContent=[h.yards?R(h.yards)+' yds':null,h.si?'HCP '+h.si:null].filter(Boolean).join(' · ')||course.name;
  $('prevHole').disabled=cur<=1;$('nextHole').disabled=cur>=course.holes.length;
  const sm=C().summary(round.scores[ME],pars());
  $('tpVal').textContent=sm.thru?C().fmtToPar(sm.toPar):'E';$('tpVal').classList.toggle('under',sm.thru>0&&sm.toPar<0);
  $('tpThru').textContent=sm.thru?(sm.thru===course.holes.length?'Final':'Thru '+sm.thru):'Thru 0';
  syncMap();renderRF();renderScoreBtn();
}
function renderRF(){
  const h=hole();if(!h)return;const o=origin(),ok=onHole(),kind=(mOrigin()||{}).kind||(ok?'me':'tee');
  const d=p=>o&&p?R(C().yards(o,p)):null,noMap=!(h.center||h.front||h.back);
  const c=noMap?R(h.yards):d(h.center);
  $('rf').classList.toggle('nomap',noMap);
  $('rfC').textContent=dash(c);$('rfF').textContent=dash(d(h.front));$('rfB').textContent=dash(d(h.back));
  const dot=$('gpsDot');dot.className='dot'+(ok?' ok':me?'':' warn');
  $('rfNoteTxt').textContent=noMap?'Card length · no map':kind==='me'?(me&&me.demo?'Demo position':`From you · ±${Math.max(1,R(((me&&me.acc)||4)*1.094))}`):
    kind==='custom'?'From your marker':!me?(gpsErr==='Location off'?'From tee · GPS off':'From tee · no GPS yet'):'From tee · off hole';
  $('viewBtn').classList.toggle('hide',noMap);
  renderHazards();checkHole();
}
function hazList(){const h=hole(),o=origin();if(!h||!o)return[];
  return[...C().hazards(o,h.center,h.bunkers||[],'Bunker'),...C().hazards(o,h.center,h.water||[],'Water')].sort((a,b)=>a.reach-b.reach)}
const SIDE={left:'Left',right:'Right',center:'Middle'};
function renderHazards(){
  const list=hazList();$('hazBtn').classList.toggle('hide',!list.length);$('hazCount').textContent=list.length||'';
}
$('hazBtn').onclick=()=>{const list=hazList();
  $('hazSub').textContent=(onHole()?'From where you stand':'From the tee')+' · hole '+cur;
  $('hazList').innerHTML=list.length?`<div class="hl-row hl-head"><span></span><span>Hazard</span><span style="text-align:right">Reach</span><span style="text-align:right">Carry</span></div>`+
    list.map(z=>`<div class="hl-row"><i class="i-${z.kind.toLowerCase()}"></i><span class="k"><b>${z.kind}</b><span>${z.side==='center'?'In line':z.side==='left'?'Left side':'Right side'}</span></span><span class="num">${z.reach}</span><span class="num">${z.carry}</span></div>`).join('')
    :'<p class="haz-empty">No mapped hazards between here and the green.</p>';
  openSheet('hazSheet')};
function renderMeasure(){
  const m=measure,on=!!(m&&(m.mode==='target'||(m.origin&&m.origin.kind==='custom')));
  $('vPlay').classList.toggle('measuring',on);$('resetBtn').classList.toggle('hide',!on);
  if(on&&!NBStore.pref('hintMeasure',false))NBStore.setPref('hintMeasure',true);
  $('hint').classList.toggle('hide',on||!!NBStore.pref('hintMeasure',false)||!course||!(m&&m.d0!=null));
}
$('resetBtn').onclick=()=>{if(mapOK)NBMap.resetMeasure()};
$('viewBtn').onclick=()=>{if(!mapOK)return;mapView=mapView==='green'?'hole':'green';NBMap.view(mapView);$('viewBtn').setAttribute('aria-pressed',String(mapView==='green'));
  $('viewBtn').querySelector('span').textContent=mapView==='green'?'Hole':'Green';$('viewBtn').querySelector('use').setAttribute('href',mapView==='green'?'#i-hole':'#i-green')};
function renderScoreBtn(){
  const h=hole(),s=peek(),b=$('scoreBtn'),badge=$('sbVal');
  if(s.score==null){b.classList.remove('done');badge.className='sb-badge num';badge.innerHTML=ic('plus');
    const miss=cur>1&&peek(cur-1).score==null&&Object.keys(round.scores[ME]).length>0;
    $('sbTitle').textContent='Enter score';$('sbSub').textContent=miss?`Hole ${cur-1} has no score yet`:`Hole ${cur} · Par ${h.par??'–'}`;return}
  b.classList.add('done');badge.className='sb-badge num mk '+markCls(s.score,h.par);badge.textContent=s.score;
  $('sbTitle').textContent=C().scoreName(s.score,h.par)||'Score';
  $('sbSub').textContent=[s.putts!=null?s.putts+' putt'+(s.putts===1?'':'s'):null,h.par>3&&s.fw?(s.fw==='hit'?'Fairway':'Missed '+s.fw):null,s.pen?s.pen+' pen':null].filter(Boolean).join(' · ')||'Tap to add putts';
}
$('scoreBtn').onclick=()=>{if(!course)return;renderScoreSheet();openSheet('scoreSheet')};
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
  const h=hole();if(!h)return;const s=peek(),p=h.par||4;
  $('ssTitle').textContent='Hole '+cur;$('ssSub').textContent=[`Par ${h.par??'–'}`,h.yards?R(h.yards)+' yds':null,h.si?'HCP '+h.si:null].filter(Boolean).join(' · ');
  $('ssPrev').disabled=cur<=1;$('ssNext').disabled=cur>=course.holes.length;
  $('ssName').textContent=s.score!=null?C().scoreName(s.score,h.par):'';
  const lo=Math.max(1,p-2),vals=[...Array(7)].map((_,i)=>lo+i);const top=vals[6];
  if(s.score!=null&&s.score>top)vals[6]=s.score;
  $('ssScore').innerHTML=vals.map((v,i)=>{const lab=v===1?'Ace':i===6&&v>=top?(SHORT[v-p]||'+'+(v-p)):(SHORT[v-p]||'+'+(v-p));
    return`<button class="chip${v===p?' is-par':''}" role="radio" aria-checked="${s.score===v}" data-v="${v}" data-last="${i===6}"><span class="num">${v}</span><small>${lab}</small></button>`}).join('');
  const pv=[0,1,2,3,4];if(s.putts!=null&&s.putts>4)pv[4]=s.putts;
  $('ssPutts').innerHTML=pv.map((v,i)=>`<button class="chip" role="radio" aria-checked="${s.putts===v}" data-v="${v}" data-last="${i===4}"><span class="num">${v}</span></button>`).join('');
  const p3=h.par===3;$('ssFwBlock').classList.toggle('hide',p3);$('ssFwBlock').parentElement.classList.toggle('one',p3);
  qa('#ssFw button').forEach(b=>b.setAttribute('aria-checked',String(s.fw===b.dataset.fw)));
  $('penVal').textContent=s.pen||0;$('ssPen').classList.toggle('has-val',!!s.pen);
  const sh=s.shots||[],dd=C().shotDistances(sh,h.center);
  $('ssShots').innerHTML=sh.map((x,i)=>`<span class="shot-pill"><i>${i+1}</i>${esc(x.club)}${dd[i]?` <span class="num">${dd[i]}</span>`:''}</span>`).join('');
  const last=cur>=course.holes.length,none=s.score==null;
  $('ssDone').classList.toggle('btn-primary',!none);$('ssDone').classList.toggle('btn-ghost',none);
  $('ssDone').innerHTML=last?(none?'Close':'Finish round'):`${none?'Skip to':'Save · Hole'} ${none?'hole ':''}${cur+1} ${ic('chev-r')}`;
}
$('ssScore').onclick=e=>{const b=e.target.closest('.chip');if(!b)return;const v=+b.dataset.v;
  change(s=>{s.score=s.score===v&&b.dataset.last==='true'?v+1:v})};
$('ssPutts').onclick=e=>{const b=e.target.closest('.chip');if(!b)return;const v=+b.dataset.v;
  change(s=>{s.putts=s.putts===v&&b.dataset.last==='true'?v+1:s.putts===v&&b.dataset.last!=='true'?null:v})};
$('ssFw').onclick=e=>{const b=e.target.closest('button');if(!b)return;change(s=>{s.fw=s.fw===b.dataset.fw?null:b.dataset.fw})};
$('penMinus').onclick=()=>change(s=>{s.pen=Math.max(0,(s.pen||0)-1)});
$('penPlus').onclick=()=>change(s=>{s.pen=Math.min(9,(s.pen||0)+1)});
$('ssPrev').onclick=()=>go(cur-1);
$('ssNext').onclick=()=>go(cur+1);
$('ssDone').onclick=()=>{const n=cur,s=peek(n),h=hole(n);closeSheets();
  if(n>=course.holes.length){if(s.score!=null)finishRound();return}
  go(n+1);if(s.score!=null)toast(`Saved hole ${n}: ${s.score} · ${esc(C().scoreName(s.score,h.par)||'')}`,{action:'Edit',onAction:()=>{go(n);renderScoreSheet();openSheet('scoreSheet')}})};
$('ssMic').onclick=()=>listen();

/* ---------- 7. CLUB / HOLE SHEETS ---------- */
$('tagBtn').onclick=()=>{if(!course)return;
  $('clubSub').textContent=me?(onHole()?`Marks where you're standing · ${dash(R(C().yards(me,hole().center)))} to pin`:'You are not on this hole; the shot is saved without a map position'):'No GPS fix yet; the club is saved without a position';
  $('clubGrid').innerHTML=CLUBS.map(c=>`<button data-c="${esc(c)}">${esc(c)}</button>`).join('');renderClubShots();openSheet('clubSheet')};
$('clubGrid').onclick=e=>{const b=e.target.closest('button');if(!b)return;closeSheets();apply({club:b.dataset.c})};
function renderClubShots(){const h=hole();if(!h)return;const sh=peek().shots||[],dd=C().shotDistances(sh,h.center);
  $('clubShots').innerHTML=sh.map((x,i)=>`<span class="shot-pill"><i>${i+1}</i>${esc(x.club)}${dd[i]?` <span class="num">${dd[i]}</span>`:''}</span>`).join('')}
function renderHoleGrid(){
  const sc=round.scores[ME],holes=course.holes;
  const cell=h=>{const s=sc[h.n]&&sc[h.n].score;return`<button data-h="${h.n}" aria-current="${h.n===cur}" aria-label="Hole ${h.n}"><span class="num">${h.n}</span>${s!=null?`<span class="mk ${markCls(s,h.par)}">${s}</span>`:`<small>Par ${h.par??'–'}</small>`}</button>`};
  const nine=(lab,arr)=>`<div class="nine"><div class="div">${lab}</div><div class="nine-grid">${arr.map(cell).join('')}</div></div>`;
  $('holeGrid').innerHTML=holes.length>9?nine('Front nine',holes.filter(h=>h.n<=9))+nine('Back nine',holes.filter(h=>h.n>9)):nine('Holes',holes);
}
$('holeGrid').onclick=e=>{const b=e.target.closest('button[data-h]');if(!b)return;closeSheets();go(+b.dataset.h)};

/* ---------- 8. VOICE ---------- */
const SR=window.SpeechRecognition||window.webkitSpeechRecognition;let rec=null,listening=false;
function listen(){
  if(!course)return;
  if(!SR){toast('Voice needs Safari on iPhone (or Chrome).');return}
  if(listening){rec&&rec.stop();return}
  rec=new SR();rec.lang='en-US';rec.interimResults=true;rec.continuous=false;rec.maxAlternatives=3;
  const ov=$('voice');
  rec.onstart=()=>{listening=true;$('micBtn').classList.add('on');$('voiceTxt').textContent='Listening… say “bogey, two putts”';ov.classList.remove('hide')};
  rec.onresult=e=>{const r=e.results[e.results.length-1];$('voiceTxt').textContent='“'+r[0].transcript+'”';
    if(r.isFinal){const par=(hole()&&hole().par)||4;let hit=null;for(let i=0;i<r.length;i++){const c=C().parseCommand(r[i].transcript,par);if(Object.keys(c).length){hit=[c,r[i].transcript];break}}
      ov.classList.add('hide');hit?apply(hit[0],hit[1]):toast(`“${esc(r[0].transcript)}” · didn’t catch that`)}};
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
      if(mapOK)try{NBMap.setPlayer(me)}catch(e){}if(view==='play'&&course)renderRF()},
    e=>{gpsErr=e.code===1?'Location off':'Finding GPS…';if(view==='play'&&course)renderRF()},
    {enableHighAccuracy:true,maximumAge:1500,timeout:20000});
}

/* ---------- 10. SCORECARD + FINISH ---------- */
const FWI={hit:'arrow-u',left:'arrow-l',right:'arrow-r'};
function renderCard(){
  const tbl=$('cardTbl');
  if(!course){$('cardSub').textContent='No course loaded';$('cardKpis').innerHTML='';tbl.innerHTML='<tr><td style="padding:24px;border:0">Load a course in Setup to start a scorecard.</td></tr>';return}
  ensureRound();const sc=round.scores[ME],pp=pars(),sm=C().summary(sc,pp);
  $('cardSub').textContent=`${course.name} · ${fmtDate(round.date)}${course.tee?' · '+course.tee+' tees':''}`;
  $('cardKpis').innerHTML=[[sm.thru?sm.strokes:'–','Score'],[sm.thru?C().fmtToPar(sm.toPar):'–','To par',sm.thru&&sm.toPar<0],[sm.pH?sm.putts:'–','Putts'],[sm.girN?sm.gir+'/'+sm.girN:'–','Greens']]
    .map(([v,l,u])=>`<div class="kpi"><span class="num${u?' under':''}">${v}</span><span>${l}</span></div>`).join('');
  const row=h=>{const s=sc[h.n]||{};const fw=h.par>3&&s.fw?`<span class="fw ${s.fw}">${ic(FWI[s.fw])}</span>`:'';
    return`<tr data-h="${h.n}" class="${h.n===cur?'cur':''}"><td class="h">${h.n}</td><td>${h.par??''}</td><td>${h.yards?R(h.yards):''}</td><td class="s">${s.score!=null?`<span class="mk ${markCls(s.score,h.par)}">${s.score}</span>`:''}</td><td>${s.putts??''}</td><td>${fw}${s.pen?`<span class="pen">P${s.pen}</span>`:''}</td></tr>`};
  const tot=(lab,arr)=>{const t=C().summary(Object.fromEntries(arr.map(h=>[h.n,sc[h.n]||{}])),pp);const par=arr.reduce((a,h)=>a+(h.par||0),0),yd=arr.reduce((a,h)=>a+(R(h.yards)||0),0);
    return`<tr class="tot"><td class="lab">${lab}</td><td>${par}</td><td>${yd||''}</td><td>${t.thru?t.strokes:''}</td><td>${t.pH?t.putts:''}</td><td>${t.fwN?t.fw+'/'+t.fwN:''}</td></tr>`};
  const f9=course.holes.filter(h=>h.n<=9),b9=course.holes.filter(h=>h.n>9);
  tbl.innerHTML='<thead><tr><th>Hole</th><th>Par</th><th>Yds</th><th>Score</th><th>Putts</th><th>FW</th></tr></thead><tbody>'+
    f9.map(row).join('')+tot('Out',f9)+(b9.length?b9.map(row).join('')+tot('In',b9)+tot('Total',course.holes):'')+'</tbody>';
  const saved=rounds.some(r=>r.id===round.id);$('finishBtn').textContent=saved?'Update saved round':'Finish round';
}
$('cardTbl').onclick=e=>{const tr=e.target.closest('tr[data-h]');if(!tr)return;cur=+tr.dataset.h;NBStore.setPref('hole',cur);renderCard();renderScoreSheet();openSheet('scoreSheet')};
async function finishRound(){
  if(!course||!round)return;const sm=C().summary(round.scores[ME],pars());
  if(!sm.thru){toast('Enter at least one score first');return}
  const r=JSON.parse(JSON.stringify(round));r.pars=pars();r.centers=Object.fromEntries(course.holes.map(h=>[h.n,h.center]));
  await safe(NBStore.saveFinishedRound(r));rounds=(await safe(NBStore.listRounds()))||rounds.filter(x=>x.id!==r.id).concat(r);
  $('sumSub').textContent=`${course.name} · ${fmtDate(r.date)} · ${sm.thru} holes`;
  $('sumScore').textContent=sm.strokes;$('sumToPar').textContent=C().fmtToPar(sm.toPar);
  const pct=(a,b)=>b?Math.round(100*a/b)+'%':'–';
  $('sumKpis').innerHTML=[[sm.pH?sm.putts:'–','Putts'],[pct(sm.fw,sm.fwN),'Fairways'],[pct(sm.gir,sm.girN),'Greens'],[sm.pen,'Penalties']].map(([v,l])=>`<div class="kpi"><span class="num">${v}</span><span>${l}</span></div>`).join('');
  mixInto($('sumMix'),$('sumLeg'),sm.mix);openSheet('sumSheet');renderAll();
}
$('finishBtn').onclick=()=>finishRound();
$('sumNew').onclick=()=>{closeSheets();newRound();show('play');toast('New round started at hole 1')};
$('newRoundBtn').onclick=()=>{if(!course)return;const sm=C().summary(round.scores[ME],pars()),saved=rounds.some(r=>r.id===round.id);
  const go1=()=>{newRound();renderAll();toast('New round started at hole 1')};
  if(sm.thru&&!saved)toast('This round isn’t saved yet. Start over anyway?',{action:'Start new',onAction:go1,ms:6000});else go1()};

/* ---------- 11. STATS ---------- */
const MIXC={eagle:['var(--accent)','Eagle+'],birdie:['color-mix(in srgb,var(--accent) 60%,var(--surface))','Birdie'],par:['var(--ink-3)','Par'],bogey:['var(--info)','Bogey'],double:['var(--bad)','Double+']};
function mixInto(bar,leg,mix){const tot=Object.values(mix).reduce((a,b)=>a+b,0);
  bar.innerHTML=tot?Object.entries(mix).filter(([,v])=>v).map(([k,v])=>`<i style="width:${100*v/tot}%;background:${MIXC[k][0]}"></i>`).join(''):'';
  leg.innerHTML=Object.entries(mix).map(([k,v])=>`<span><i style="background:${MIXC[k][0]}"></i>${MIXC[k][1]} <b>${v}</b></span>`).join('')}
async function renderStats(){
  rounds=(await safe(NBStore.listRounds()))||rounds;
  const pp=pars(),live=round&&course&&C().summary(round.scores[ME],pp).thru&&!rounds.some(r=>r.id===round.id)?[{...round,pars:pp,centers:Object.fromEntries(course.holes.map(h=>[h.n,h.center])),live:true}]:[];
  const set=[...rounds,...live].sort((a,b)=>String(a.date).localeCompare(String(b.date)));
  let holes=0,tp=0,pt=0,pH=0,fw=0,fwN=0,gir=0,girN=0;const clubs={},mix={eagle:0,birdie:0,par:0,bogey:0,double:0};
  for(const r of set){const sc=(r.scores&&r.scores[ME])||{},sm=C().summary(sc,r.pars||{});holes+=sm.thru;tp+=sm.toPar;pt+=sm.putts;pH+=sm.pH;fw+=sm.fw;fwN+=sm.fwN;gir+=sm.gir;girN+=sm.girN;
    for(const k in mix)mix[k]+=sm.mix[k];
    for(const[n,s]of Object.entries(sc)){const d=C().shotDistances(s.shots||[],r.centers&&r.centers[n]);(s.shots||[]).forEach((x,i)=>{if(d[i]&&x.club!=='Putter'&&d[i]<380)(clubs[x.club]=clubs[x.club]||[]).push(d[i])})}}
  const pct=(a,b)=>b?Math.round(100*a/b)+'%':'–';
  $('statsSub').textContent=set.length?`${set.length} round${set.length===1?'':'s'} · ${holes} holes`:'Finish a round to see stats';
  const avg=holes?Math.round(tp/holes*18*10)/10:null;
  $('statK').innerHTML=[[avg!=null?C().fmtToPar(avg):'–','Avg to par / 18',avg!=null&&avg<0],[pH?(pt/pH*18).toFixed(1):'–','Putts / 18'],[pct(fw,fwN),'Fairways hit'],[pct(gir,girN),'Greens in reg']]
    .map(([v,l,u])=>`<div class="kpi"><span class="num${u?' under':''}">${v}</span><span>${l}</span></div>`).join('');
  drawTrend(set.map(r=>({r,sm:C().summary((r.scores&&r.scores[ME])||{},r.pars||{})})).filter(x=>x.sm.thru>=9));
  mixInto($('mix'),$('mixLeg'),mix);
  const ca=Object.entries(clubs).map(([c,a])=>[c,Math.round(a.reduce((x,y)=>x+y,0)/a.length),a.length]).sort((a,b)=>b[1]-a[1]),topv=ca.length?ca[0][1]:1;
  $('clubBars').innerHTML=ca.map(([c,v,n])=>`<div class="bar"><span>${esc(c)}</span><span class="track"><b style="width:${Math.max(4,100*v/topv)}%"></b></span><span class="num">${v}<small>×${n}</small></span></div>`).join('')||'<p class="empty-note">Tag shots with the Shot button or say a club as you hit.</p>';
  $('roundList').innerHTML=set.slice().reverse().map(r=>{const sm=C().summary((r.scores&&r.scores[ME])||{},r.pars||{});
    return`<div class="row"><div><b>${esc(String(r.courseName||'Round').replace(/\s*\(.*\)$/,''))}</b><div class="sub">${fmtDate(r.date)}${r.live?' · in progress':''} · ${sm.thru} holes</div></div><div style="display:flex;align-items:center;gap:6px"><span class="num">${sm.strokes}<small>${C().fmtToPar(sm.toPar)}</small></span>${r.live?'':`<button class="icon-btn" data-del="${esc(r.id)}" aria-label="Delete round">${ic('trash')}</button>`}</div></div>`}).join('')||'<p class="empty-note">No rounds yet.</p>';
}
function drawTrend(full){
  const svg=$('trend'),w=svg.clientWidth||340,ht=170;svg.setAttribute('viewBox',`0 0 ${w} ${ht}`);
  svg.classList.toggle('empty',full.length<2);if(full.length<2){svg.setAttribute('viewBox',`0 0 ${w} 56`);svg.innerHTML=`<text x="${w/2}" y="${ht/2}" text-anchor="middle" fill="var(--ink-3)" font-size="14" font-family="var(--font-ui)" dy="-56">Two rounds of 9+ holes make a trend</text>`;$('trendNote').textContent='';return}
  const v=full.map(x=>x.sm.toPar/x.sm.thru*18),mn=Math.floor(Math.min(...v)-2),mx=Math.ceil(Math.max(...v)+2);
  const L=34,X=i=>L+i*(w-L-14)/(v.length-1),Y=y=>14+(y-mn)/(mx-mn)*(ht-40);
  const ticks=[mn,Math.round((mn+mx)/2),mx];
  const grid=ticks.map(t=>`<line x1="${L}" x2="${w-6}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--line)"/><text x="${L-8}" y="${Y(t)+4}" text-anchor="end" fill="var(--ink-3)" font-size="11" font-family="var(--font-ui)">${C().fmtToPar(t)}</text>`).join('');
  const pts=v.map((y,i)=>X(i)+','+Y(y)).join(' ');
  svg.innerHTML=`<defs><linearGradient id="tg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".25"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>`+grid+
    `<polygon points="${X(0)},${ht-26} ${pts} ${X(v.length-1)},${ht-26}" fill="url(#tg)"/><polyline points="${pts}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`+
    v.map((y,i)=>`<circle cx="${X(i)}" cy="${Y(y)}" r="4" fill="var(--surface)" stroke="var(--accent)" stroke-width="2.5"/><text x="${X(i)}" y="${ht-8}" text-anchor="middle" fill="var(--ink-3)" font-size="10.5" font-family="var(--font-ui)">${fmtDate(full[i].r.date)}</text>`).join('');
  const d=v[v.length-1]-v[0];$('trendNote').textContent=`Lower is better. ${d<0?'Down '+Math.abs(d).toFixed(1)+' strokes':'Up '+d.toFixed(1)+' strokes'} since your first round.`;
}
$('roundList').onclick=e=>{const b=e.target.closest('[data-del]');if(!b)return;const id=b.dataset.del;
  toast('Delete this saved round?',{action:'Delete',ms:5000,onAction:async()=>{await safe(NBStore.deleteRound(id));renderStats()}})};

/* ---------- 12. SETUP + COURSE LIBRARY ---------- */
function initSetupFields(){
  const p=prof();$('pName').value=p.name||'';$('pHcp').value=p.hcp||'';
  $('apiKey').value=NBStore.pref('key','')||'';$('apiBase').value=NBStore.pref('base','')||'https://api.golfkit.dev';$('teeIn').value=NBStore.pref('tee','')||'';
  $('sunToggle').checked=NBStore.pref('theme','')==='sun';
}
['pName','pHcp'].forEach(id=>$(id).addEventListener('change',()=>{NBStore.setPref('me',{name:$('pName').value.trim(),hcp:$('pHcp').value.trim()});
  if(round&&round.players&&round.players[0]){round.players[0].name=$('pName').value.trim()||'Me';round.players[0].hcp=$('pHcp').value.trim();persist()}}));
$('apiKey').addEventListener('change',()=>NBStore.setPref('key',$('apiKey').value.trim()));
$('apiBase').addEventListener('change',()=>NBStore.setPref('base',$('apiBase').value.trim()));
$('teeIn').addEventListener('change',()=>NBStore.setPref('tee',$('teeIn').value.trim()));
$('sunToggle').addEventListener('change',()=>{const t=$('sunToggle').checked?'sun':'';NBStore.setPref('theme',t);applyTheme(t)});

async function renderSetup(){
  const list=(await safe(NBStore.listCourses()))||[];
  const box=$('libList');box.classList.add('lib');
  box.innerHTML=list.length?list.map(c=>{const on=course&&course.id===c.id,init=String(c.name||'?').replace(/^the\s+/i,'').slice(0,2).toUpperCase();
    return`<div class="cell" data-id="${esc(c.id)}"><span class="lib-mark${on?' on':''}">${on?ic('flag'):esc(init)}</span>
      <div class="cell-main"><button class="lib-open" data-open="${esc(c.id)}"><span class="cell-title">${esc(c.name)}</span>
      <span class="cell-sub">${c.holes||'?'} holes${c.tee?' · '+esc(c.tee)+' tees':''} · saved ${fmtDate(c.savedAt)}</span>${on?`<span class="lib-badge">${ic('check')}Playing now</span>`:''}</button></div>
      <div class="lib-actions">${on?'':`<button class="btn btn-sm" data-open="${esc(c.id)}">${ic('flag')}Play</button>`}
        ${String(c.id)!=='demo'?`<button class="btn btn-sm" data-redl="${esc(c.id)}">${ic('refresh')}Download again</button>`:''}
        <button class="btn btn-sm" data-exp="${esc(c.id)}">${ic('down')}Export</button>
        <button class="btn btn-sm danger" data-rm="${esc(c.id)}" aria-label="Delete ${esc(c.name)}">${ic('trash')}</button></div></div>`}).join('')
    :'<div class="cell"><div class="cell-main"><span class="cell-title">No courses yet</span><span class="cell-sub">Search GolfKit below, import a file, or try the demo.</span></div></div>';
  $('offlineGroup').classList.toggle('hide',!course);
  if(course)$('offlineSub').textContent=`Save every hole of ${course.name.replace(/\s*\(.*\)$/,'')} for no-signal play`;
  const [est,ts]=await Promise.all([safe(NBStore.estimate()),safe(NBStore.tileStats())]);
  const bits=[];if(est&&est.usage!=null)bits.push(`Using ${fmtBytes(est.usage)} on this phone`);if(ts&&ts.count)bits.push(`${ts.count} map tiles saved (${fmtBytes(ts.bytes)})`);
  if(est&&est.persisted)bits.push('protected from cleanup');
  $('storageLine').textContent='Saved courses open instantly, with no download. '+(bits.length?bits.join(' · ')+'.':'');
}
$('libList').onclick=async e=>{
  const b=e.target.closest('[data-open],[data-redl],[data-exp],[data-rm]');if(!b)return;
  if(b.dataset.open){const c=await safe(NBStore.getCourse(b.dataset.open));if(!c){toast('That course could not be read');return}
    const same=course&&course.id===c.id;course=c;NBStore.setPref('activeCourse',c.id);if(!same){shownKey='';const r=await safe(NBStore.getRound());round=r&&r.courseId===c.id?r:null;ensureRound()}
    toast(`${esc(c.name)} opened from this phone · no download`);show('play');return}
  if(b.dataset.redl){const c=await safe(NBStore.getCourse(b.dataset.redl));if(!c)return;
    toast(`Download ${esc(c.name)} again from GolfKit? This uses paid calls.`,{action:'Download',ms:6000,onAction:()=>loadCourse({courseId:c.id,name:c.name},{fresh:true,tee:c.tee||''})});return}
  if(b.dataset.exp){try{const txt=await NBStore.exportCourse(b.dataset.exp);const c=await NBStore.getCourse(b.dataset.exp);
      download(txt,String((c&&c.name)||'course').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')+'.nobogeys.json')}catch(err){toast('Export failed: '+esc(err.message))}return}
  if(b.dataset.rm){const id=b.dataset.rm;toast('Delete this course from your phone?',{action:'Delete',ms:5000,onAction:async()=>{await safe(NBStore.deleteCourse(id));
      if(course&&course.id===id){course=null;shownKey='';const l=(await safe(NBStore.listCourses()))||[];if(l[0]){course=await safe(NBStore.getCourse(l[0].id));if(course)NBStore.setPref('activeCourse',course.id)}else NBStore.setPref('activeCourse',null)}
      renderSetup()}})}
};
function download(text,name){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:'application/json'}));a.download=name;document.body.appendChild(a);a.click();
  setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},1500);toast('Saved '+esc(name))}
const readFile=f=>new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=()=>rej(r.error);r.readAsText(f)});
$('importBtn').onclick=()=>$('importFile').click();
$('importFile').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
  try{const c=await NBStore.importCourse(await readFile(f));course=c;NBStore.setPref('activeCourse',c.id);shownKey='';round=null;ensureRound();toast(`Imported ${esc(c.name)} · ${c.holes.length} holes`);renderSetup()}
  catch(err){toast('That file isn’t a NoBogeys course: '+esc(err.message))}};
$('exportAllBtn').onclick=async()=>{try{download(await NBStore.exportAll(),'nobogeys-backup-'+today()+'.json')}catch(err){toast('Backup failed: '+esc(err.message))}};
$('importAllBtn').onclick=()=>$('importAllFile').click();
$('importAllFile').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
  try{await NBStore.importAll(await readFile(f));course=await safe(NBStore.activeCourse());round=await safe(NBStore.getRound());rounds=(await safe(NBStore.listRounds()))||[];shownKey='';toast('Backup restored');renderSetup()}
  catch(err){toast('Restore failed: '+esc(err.message))}};
$('offlineBtn').onclick=async()=>{
  if(!course||!mapOK||!NBMap.tileURLsForCourse){toast('Maps can’t be saved right now');return}
  const urls=NBMap.tileURLsForCourse(course)||[],btn=$('offlineBtn'),bar=$('offlineBar');btn.disabled=true;$('offlineProg').classList.remove('hide');
  const res=await safe(NBStore.prefetchTiles(urls,(d,t)=>{bar.style.width=(100*d/Math.max(1,t))+'%';$('offlineSub').textContent=`Saving ${d} of ${t} tiles…`}));
  btn.disabled=false;btn.textContent='Update';
  $('offlineSub').textContent=res?`Saved ${res.ok} tiles${res.failed?` · ${res.failed} failed, tap Update to retry`:' · ready for no-signal play'}`:'Saving failed. Try again on Wi-Fi.';renderSetup();
};

/* ---------- 13. GOLFKIT LOADER (every call through NBStore.gk: nothing downloaded twice) ---------- */
let netCalls=0;
async function rawGk(tool,body){
  const key=$('apiKey').value.trim(),base=($('apiBase').value.trim()||'https://api.golfkit.dev').replace(/\/$/,'');
  if(!key&&base.includes('golfkit.dev'))throw new Error('Add your GolfKit key first');
  netCalls++;let res;
  try{res=await fetch(base+'/v1/tools/'+tool,{method:'POST',headers:{'Content-Type':'application/json',...(key?{Authorization:'Bearer '+key}:{})},body:JSON.stringify(body)})}
  catch(e){throw new Error('Network error. GolfKit may block browser calls: set up the proxy')}
  const j=await res.json().catch(()=>({}));
  if(res.status===429){await sleep(((j.error&&j.error.retryAfterSeconds)||30)*1000);return rawGk(tool,body)}
  if(res.status===404)return null;
  if(!res.ok)throw new Error((j.error&&j.error.message)||('HTTP '+res.status));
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
    if(!list.length){out.innerHTML='<div class="result"><span class="cell-sub">No courses found.</span></div>';return}
    out.innerHTML=list.map((c,i)=>`<div class="result"><div class="cell-main"><b>${esc(c.name)}</b><span class="cell-sub">${esc([c.city,c.state||c.region].filter(Boolean).join(', '))}${c.geometry===false?' · no hole maps':''}</span></div><button class="btn btn-sm btn-tonal" data-i="${i}">Load</button></div>`).join('');
    out.querySelectorAll('button[data-i]').forEach(b=>b.onclick=()=>loadCourse(list[+b.dataset.i]));
  }catch(e){out.innerHTML=`<div class="result"><span class="cell-sub">${esc(e.message)}</span></div>`}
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
      holes.push({n,par:h.par??base.par??ch?.par,yards:ch?.yards??h.yards??base.length??base.yards,si:ch?.strokeIndex??ch?.handicap??h.si,
        tee:h.tee,front:h.front,center:h.center,back:h.back,line:h.line,
        green:await shape('get_green_shape'),fairway:await shape('get_fairway'),bunkers:await shape('get_bunkers'),water:await shape('get_water')});
    }
    course={id,name:c.name,tee,loaded:Date.now(),holes};await NBStore.saveCourse(course);shownKey='';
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
  course={id:'demo',name:'Demo Links',demo:true,tee:'',loaded:Date.now(),holes};await safe(NBStore.saveCourse(course));shownKey='';newRound();
  if(!me||C().yards(me,holes[0].center)>3000){const b=Math.atan2((holes[0].center.lon-holes[0].tee.lon)*Math.cos(toRad(o.lat)),holes[0].center.lat-holes[0].tee.lat)*180/Math.PI;
    me={...mv(holes[0].tee,140,b+4),acc:4,demo:true};if(mapOK)try{NBMap.setPlayer(me)}catch(e){}}
  show('play');toast('Demo course loaded. Drag on the map to measure.');
}
$('demoBtn').onclick=()=>loadDemo();

/* ---------- 15. SHEETS + TOAST ---------- */
function openSheet(id){qa('.sheet').forEach(s=>s.classList.add('hide'));$('scrim').classList.remove('hide');$(id).classList.remove('hide');$(id).scrollTop=0}
function closeSheets(){qa('.sheet').forEach(s=>s.classList.add('hide'));$('scrim').classList.add('hide')}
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
  const t=$('toast'),a=$('toastAct');$('toastTxt').innerHTML=html;clearTimeout(toastT);
  if(o.action){a.innerHTML=(o.icon?ic(o.icon):'')+esc(o.action);a.classList.remove('hide');a.onclick=()=>{t.classList.add('hide');o.onAction&&o.onAction()}}else a.classList.add('hide');
  t.onclick=e=>{if(!e.target.closest('.toast-act'))t.classList.add('hide')};  // it sits on the hole bar: one tap clears it
  t.classList.remove('hide');t.style.animation='none';void t.offsetWidth;t.style.animation='';
  toastT=setTimeout(()=>t.classList.add('hide'),o.ms||(o.action?4500:2600));
}

/* test hook (harmless in production) */
window.NBApp={get state(){return{course,round,cur,me,measure,view}},go,show,openSheet,closeSheets,loadDemo,apply,toast};

if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);else boot();
})();
