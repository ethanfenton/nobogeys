"""Screens-designer patches. Each entry: (id, file, old, new). Applied to copies in proto/ by apply.py.
The lead can apply them to the real files with the same old->new replacements (each old string occurs once)."""
P = []
def add(id, f, old, new): P.append((id, f, old, new))

# ---------------- S1 (P1) Stats header hidden by `.empty` class collision + better trend ----------------
add('S1', 'js/app.js',
r"""function drawTrend(full){
  const svg=$('trend'),w=svg.clientWidth||340,ht=170;svg.setAttribute('viewBox',`0 0 ${w} ${ht}`);
  svg.classList.toggle('empty',full.length<2);if(full.length<2){svg.setAttribute('viewBox',`0 0 ${w} 56`);svg.innerHTML=`<text x="${w/2}" y="${ht/2}" text-anchor="middle" fill="var(--ink-3)" font-size="14" font-family="var(--font-ui)" dy="-56">Two rounds of 9+ holes make a trend</text>`;$('trendNote').textContent='';return}
  const v=full.map(x=>x.sm.toPar/x.sm.thru*18),mn=Math.floor(Math.min(...v)-2),mx=Math.ceil(Math.max(...v)+2);""",
r"""function drawTrend(full){
  /* NB: never use the class name "empty" here: .empty is the full-screen Play empty state and covered the Stats header */
  const svg=$('trend'),note=$('trendNote');full=full.slice(-20);
  svg.classList.toggle('is-empty',full.length<2);
  if(full.length<2){svg.innerHTML='';note.textContent=full.length?'One more round of 9+ holes starts your trend line.':'Finish two rounds of 9+ holes to see your trend.';return}
  const w=svg.clientWidth||340,ht=170;svg.setAttribute('viewBox',`0 0 ${w} ${ht}`);
  const v=full.map(x=>x.sm.toPar/x.sm.thru*18),mn=Math.floor(Math.min(...v)-2),mx=Math.ceil(Math.max(...v)+2);""")
add('S1', 'js/app.js',
r"""    v.map((y,i)=>`<circle cx="${X(i)}" cy="${Y(y)}" r="4" fill="var(--surface)" stroke="var(--accent)" stroke-width="2.5"/><text x="${X(i)}" y="${ht-8}" text-anchor="middle" fill="var(--ink-3)" font-size="10.5" font-family="var(--font-ui)">${fmtDate(full[i].r.date)}</text>`).join('');
  const d=v[v.length-1]-v[0];$('trendNote').textContent=`Lower is better. ${d<0?'Down '+Math.abs(d).toFixed(1)+' strokes':'Up '+d.toFixed(1)+' strokes'} since your first round.`;
}""",
r"""    v.map((y,i)=>`<circle cx="${X(i)}" cy="${Y(y)}" r="4" fill="var(--surface)" stroke="var(--accent)" stroke-width="2.5"/>`).join('')+
    v.map((y,i)=>i===0||i===v.length-1||(i%step===0&&v.length-1-i>=step*.6)?`<text x="${X(i)}" y="${ht-8}" text-anchor="${i===0?'start':i===v.length-1?'end':'middle'}" fill="var(--ink-3)" font-size="10.5" font-family="var(--font-ui)">${fmtDate(full[i].r.date)}</text>`:'').join('');
  const k=Math.min(5,Math.floor(v.length/2)),avg=a=>a.reduce((x,y)=>x+y,0)/a.length,d=avg(v.slice(-k))-avg(v.slice(0,k));
  note.textContent=`Better rounds sit higher. Your last ${k===1?'round':k+' rounds'} ${Math.abs(d)<.5?'match':d<0?'beat':'trail'} your first ${k===1?'one':k}${Math.abs(d)<.5?'':' by '+Math.abs(d).toFixed(1)+' strokes per 18'}.`;
}""")
add('S1', 'js/app.js',
r"""  const pts=v.map((y,i)=>X(i)+','+Y(y)).join(' ');""",
r"""  const pts=v.map((y,i)=>X(i)+','+Y(y)).join(' '),step=Math.ceil(v.length/5);""")
add('S1', 'css/app.css', r""".trend.empty{height:56px}""", r""".trend.is-empty{display:none}""")

# ---------------- S2 (P1) One confirm component instead of toast-confirms ----------------
add('S2', 'index.html',
r"""<div id="voice" class="voice hide" aria-live="assertive">""",
r"""<div id="askSheet" class="sheet sheet-ask hide" role="alertdialog" aria-modal="true" aria-labelledby="askTitle" aria-describedby="askBody">
  <div class="sheet-grip" aria-hidden="true"></div>
  <h2 class="sheet-title" id="askTitle"></h2>
  <p class="ask-body" id="askBody"></p>
  <div class="ask-btns"><button class="btn btn-primary btn-block" id="askOk"></button><button class="btn btn-ghost btn-block" id="askCancel">Cancel</button></div>
</div>

<div id="voice" class="voice hide" aria-live="assertive">""")
add('S2', 'js/app.js',
r"""function closeSheets(){qa('.sheet').forEach(s=>s.classList.add('hide'));$('scrim').classList.add('hide')}""",
r"""function closeSheets(){qa('.sheet').forEach(s=>s.classList.add('hide'));$('scrim').classList.add('hide');if(askRes){const r=askRes;askRes=null;r(false)}}
/* ask(): bottom-sheet confirm (HIG action sheet). Resolves true/false. Use for anything that spends money or removes data. */
let askRes=null;
function ask(title,body,ok,o={}){return new Promise(res=>{
  if(askRes)askRes(false);$('askTitle').textContent=title;$('askBody').innerHTML=body;const b=$('askOk');b.textContent=ok;b.classList.toggle('btn-destructive',!!o.danger);
  openSheet('askSheet');askRes=res;
  b.onclick=()=>{askRes=null;closeSheets();res(true)};$('askCancel').onclick=()=>closeSheets()})}""")
add('S2', 'css/app.css',
r"""/* ---------- 6. PAGES ---------- */""",
r""".ask-body{color:var(--ink-2);margin:6px 0 18px;font-size:15.5px;line-height:1.45}
.ask-body b{color:var(--ink);font-weight:650}
.ask-btns{display:grid;gap:8px}
.btn-destructive{background:var(--bad);color:#fff}

/* ---------- 6. PAGES ---------- */""")

# ---------------- S3 (P1) Never lose a round: archive before replacing, sync edits after Finish, new day = new round ----------------
add('S3', 'js/app.js',
r"""function persist(){if(round)safe(NBStore.saveRound(round));NBStore.setPref('hole',cur)}""",
r"""const isSaved=()=>!!(round&&rounds.some(r=>r.id===round.id));
function finishedCopy(c=course){const r=JSON.parse(JSON.stringify(round));
  r.pars=Object.fromEntries(c.holes.map(h=>[h.n,h.par]));r.centers=Object.fromEntries(c.holes.map(h=>[h.n,h.center]));
  r.sis=Object.fromEntries(c.holes.map(h=>[h.n,h.si??null]));   // stroke index per hole: needed later for handicap strokes / skins
  return r}
/* edits to a round that is already saved (fixing hole 3 after Finish) update the saved copy too */
function persist(){if(round){safe(NBStore.saveRound(round));if(isSaved()&&course&&round.courseId===course.id)safe(NBStore.saveFinishedRound(finishedCopy()))}NBStore.setPref('hole',cur)}
/* before anything replaces the current round (new round, other course, demo, import, new day), file it under Stats */
async function archiveRound(){
  if(!round||!round.scores||isSaved())return false;
  const c=course&&round.courseId===course.id?course:await safe(NBStore.getCourse(round.courseId));if(!c)return false;
  const pp=Object.fromEntries(c.holes.map(h=>[h.n,h.par]));if(!C().summary(round.scores[ME]||{},pp).thru)return false;
  await safe(NBStore.saveFinishedRound(finishedCopy(c)));rounds=(await safe(NBStore.listRounds()))||rounds;return true}""")
add('S3', 'js/app.js',
r"""  if(course)cur=Math.min(Math.max(1,cur),course.holes.length);
  initSetupFields();""",
r"""  if(course)cur=Math.min(Math.max(1,cur),course.holes.length);
  let bootMsg='';
  if(course&&round&&(round.date!==today()||round.courseId!==course.id)){   // a new day: yesterday's round goes to Stats, today starts clean
    const od=round.date,had=round.scores&&Object.values(round.scores[ME]||{}).some(s=>s&&s.score!=null),kept=await archiveRound();
    newRound();if(had)bootMsg=(kept?`Your ${fmtDate(od)} round is saved in Stats. `:'')+'New round ready at hole 1.'}
  initSetupFields();""")
add('S3', 'js/app.js',
r"""  if(mr&&mr.migrated)toast(`Welcome to NoBogeys. ${course?esc(course.name.replace(/\s*\(.*\)$/,''))+' and your round came along':'Your data came along'}, nothing re-downloaded.`,{ms:5000});""",
r"""  if(mr&&mr.migrated)toast(`Welcome to NoBogeys. ${course?esc(course.name.replace(/\s*\(.*\)$/,''))+' and your rounds came along':'Your data came along'}, nothing re-downloaded.${bootMsg?' '+esc(bootMsg):''}`,{ms:6000});
  else if(bootMsg)toast(esc(bootMsg),{ms:4500});""")
# course switch / demo / import / fresh load: archive first
add('S3', 'js/app.js',
r"""    const same=course&&course.id===c.id;course=c;NBStore.setPref('activeCourse',c.id);if(!same){shownKey='';const r=await safe(NBStore.getRound());round=r&&r.courseId===c.id?r:null;ensureRound()}
    toast(`${esc(c.name)} opened from this phone · no download`);show('play');return}""",
r"""    const same=course&&course.id===c.id,kept=same?false:await archiveRound();course=c;NBStore.setPref('activeCourse',c.id);if(!same){shownKey='';const r=await safe(NBStore.getRound());round=r&&r.courseId===c.id?r:null;ensureRound()}
    toast(`${esc(c.name)} opened from this phone · no download${kept?'. Your last round is saved in Stats':''}`);show('play');return}""")
add('S3', 'js/app.js',
r"""  try{const c=await NBStore.importCourse(await readFile(f));course=c;""",
r"""  try{const c=await NBStore.importCourse(await readFile(f));await archiveRound();course=c;""")
add('S3', 'js/app.js',
r"""    course={id,name:c.name,tee,loaded:Date.now(),holes};await NBStore.saveCourse(course);shownKey='';""",
r"""    if(!course||course.id!==id)await archiveRound();
    course={id,name:c.name,tee,loaded:Date.now(),holes};await NBStore.saveCourse(course);shownKey='';""")
add('S3', 'js/app.js',
r"""  course={id:'demo',name:'Demo Links',demo:true,tee:'',loaded:Date.now(),holes};await safe(NBStore.saveCourse(course));shownKey='';newRound();""",
r"""  await archiveRound();
  course={id:'demo',name:'Demo Links',demo:true,tee:'',loaded:Date.now(),holes};await safe(NBStore.saveCourse(course));shownKey='';newRound();""")

# ---------------- S4 (P1) Finish flow: confirm partial rounds, New round never discards ----------------
add('S4', 'js/app.js',
r"""  if(!sm.thru){toast('Enter at least one score first');return}
  const r=JSON.parse(JSON.stringify(round));r.pars=pars();r.centers=Object.fromEntries(course.holes.map(h=>[h.n,h.center]));""",
r"""  if(!sm.thru){toast('Enter at least one score first');return}
  if(sm.thru<course.holes.length&&!isSaved()){const miss=course.holes.filter(h=>peek(h.n).score==null).map(h=>h.n);
    if(!await ask(`Save a ${sm.thru}-hole round?`,`No score yet on <b>${holeRange(miss)}</b>. You can fill those in later from the scorecard and the saved round updates.`,`Save ${sm.thru} holes`))return}
  const r=finishedCopy();""")
add('S4', 'js/app.js',
r"""const FWI={hit:'arrow-u',left:'arrow-l',right:'arrow-r'};""",
r"""const FWI={hit:'arrow-u',left:'arrow-l',right:'arrow-r'};
const holeRange=a=>{const o=[];for(let i=0;i<a.length;i++){let j=i;while(j+1<a.length&&a[j+1]===a[j]+1)j++;o.push(i===j?a[i]:a[i]+'–'+a[j]);i=j}return(a.length===1?'hole ':'holes ')+o.join(', ')};""")
add('S4', 'js/app.js',
r"""$('newRoundBtn').onclick=()=>{if(!course)return;const sm=C().summary(round.scores[ME],pars()),saved=rounds.some(r=>r.id===round.id);
  const go1=()=>{newRound();renderAll();toast('New round started at hole 1')};
  if(sm.thru&&!saved)toast('This round isn’t saved yet. Start over anyway?',{action:'Start new',onAction:go1,ms:6000});else go1()};""",
r"""$('newRoundBtn').onclick=async()=>{if(!course)return;const sm=C().summary(round.scores[ME],pars());
  if(sm.thru&&!isSaved()){if(!await ask('Start a new round?',`This round (${sm.thru} hole${sm.thru===1?'':'s'}, ${sm.strokes} strokes) is saved to Stats first, so nothing is lost.`,'Save and start new'))return;await archiveRound()}
  newRound();renderAll();toast('New round started at hole 1')};""")
add('S4', 'js/app.js',
r"""  const saved=rounds.some(r=>r.id===round.id);$('finishBtn').textContent=saved?'Update saved round':'Finish round';""",
r"""  const saved=isSaved();$('finishBtn').textContent=saved?'Round saved · summary':'Finish round';$('finishBtn').classList.toggle('btn-ghost',saved);$('finishBtn').classList.toggle('btn-primary',!saved);""")

# ---------------- S5 (P1) Rounds list opens a round (mini scorecard); delete lives inside, behind a confirm ----------------
add('S5', 'index.html',
r"""<div id="voice" class="voice hide" aria-live="assertive">""",
r"""<div id="roundSheet" class="sheet hide" role="dialog" aria-modal="true" aria-labelledby="rsTitle">
  <div class="sheet-grip" aria-hidden="true"></div>
  <div class="sheet-head"><div><h2 class="sheet-title" id="rsTitle"></h2><p class="sheet-sub" id="rsSub"></p></div><button class="icon-btn" data-close aria-label="Close"><svg class="ic"><use href="#i-x"/></svg></button></div>
  <div id="rsCard"></div>
  <div class="kpis" id="rsKpis"></div>
  <button class="btn btn-danger btn-block" id="rsDel"><svg class="ic"><use href="#i-trash"/></svg>Delete round</button>
</div>

<div id="voice" class="voice hide" aria-live="assertive">""")
add('S5', 'js/app.js',
r"""    return`<div class="row"><div><b>${esc(String(r.courseName||'Round').replace(/\s*\(.*\)$/,''))}</b><div class="sub">${fmtDate(r.date)}${r.live?' · in progress':''} · ${sm.thru} holes</div></div><div style="display:flex;align-items:center;gap:6px"><span class="num">${sm.strokes}<small>${C().fmtToPar(sm.toPar)}</small></span>${r.live?'':`<button class="icon-btn" data-del="${esc(r.id)}" aria-label="Delete round">${ic('trash')}</button>`}</div></div>`}).join('')||'<p class="empty-note">No rounds yet.</p>';""",
r"""    return`<button class="row" ${r.live?'data-live="1"':`data-r="${esc(r.id)}"`}><div><b>${fmtDate(r.date)}${r.live?' · in progress':''}</b><div class="sub">${esc(String(r.courseName||'Round').replace(/\s*\(.*\)$/,''))} · ${sm.thru} holes</div></div><span class="num">${sm.strokes}<small>${C().fmtToPar(sm.toPar)}</small></span>${ic('chev-r','ic cell-chev')}</button>`}).join('')||'<p class="empty-note">No rounds yet.</p>';""")
add('S5', 'js/app.js',
r"""$('roundList').onclick=e=>{const b=e.target.closest('[data-del]');if(!b)return;const id=b.dataset.del;
  toast('Delete this saved round?',{action:'Delete',ms:5000,onAction:async()=>{await safe(NBStore.deleteRound(id));renderStats()}})};""",
r"""$('roundList').onclick=e=>{const b=e.target.closest('.row');if(!b)return;if(b.dataset.live){show('card');return}openRound(b.dataset.r)};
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
  openSheet('roundSheet')}""")
add('S5', 'css/app.css',
r""".list .row{display:flex;justify-content:space-between;align-items:center;gap:12px;min-height:60px;border-top:1px solid var(--line)}""",
r""".list .row{display:flex;justify-content:space-between;align-items:center;gap:12px;min-height:60px;border-top:1px solid var(--line);width:100%;text-align:left;color:var(--ink)}
.list .row > div{flex:1}
.list .row:active{background:var(--surface-2)}
.mini-wrap{background:var(--surface-2);border-radius:var(--r-md);overflow:hidden;margin-bottom:8px}
.mini{width:100%;border-collapse:collapse;table-layout:fixed}
.mini th{width:50px;text-align:left;padding-left:10px;font-size:10px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--ink-3)}
.mini td{text-align:center;height:28px;font-family:var(--font-num);font-weight:600;font-size:15px;color:var(--ink-2);font-variant-numeric:tabular-nums}
.mini .mh td{color:var(--ink-3);font-size:13px}
.mini .ms td{height:38px;color:var(--ink);font-size:17px}
.mini .ms .mk{width:26px;height:26px;font-size:17px}
.mini .ms .mk-birdie,.mini .ms .mk-eagle{color:var(--accent)}.mini .ms .mk-double{color:var(--bad)}
.mini td.t{width:40px;color:var(--ink);font-weight:700;background:var(--surface-3)}
#roundSheet .kpis{margin-top:6px}""")

# ---------------- S6 (P2) Stats: honest KPIs, real empty state ----------------
add('S6', 'index.html',
r"""  <header class="page-head"><div><h1 class="page-title">Stats</h1><p class="page-sub" id="statsSub"></p></div></header>
  <div class="kpis kpis-2" id="statK"></div>""",
r"""  <header class="page-head"><div><h1 class="page-title">Stats</h1><p class="page-sub" id="statsSub"></p></div></header>
  <div class="panel stats-empty" id="statsEmpty"><svg class="ic stats-empty-ic"><use href="#i-stats"/></svg><h2 class="panel-title">Your stats start after round one</h2><p class="panel-note" id="statsEmptyTxt"></p></div>
  <div class="kpis kpis-3" id="statK"></div>""")
add('S6', 'js/app.js',
r"""  const set=[...rounds,...live].sort((a,b)=>String(a.date).localeCompare(String(b.date)));
  let holes=0,tp=0,pt=0,pH=0,fw=0,fwN=0,gir=0,girN=0;const clubs={},mix={eagle:0,birdie:0,par:0,bogey:0,double:0};
  for(const r of set){const sc=(r.scores&&r.scores[ME])||{},sm=C().summary(sc,r.pars||{});holes+=sm.thru;tp+=sm.toPar;pt+=sm.putts;pH+=sm.pH;fw+=sm.fw;fwN+=sm.fwN;gir+=sm.gir;girN+=sm.girN;
    for(const k in mix)mix[k]+=sm.mix[k];
    for(const[n,s]of Object.entries(sc)){const d=C().shotDistances(s.shots||[],r.centers&&r.centers[n]);(s.shots||[]).forEach((x,i)=>{if(d[i]&&x.club!=='Putter'&&d[i]<380)(clubs[x.club]=clubs[x.club]||[]).push(d[i])})}}
  const pct=(a,b)=>b?Math.round(100*a/b)+'%':'–';
  $('statsSub').textContent=set.length?`${set.length} round${set.length===1?'':'s'} · ${holes} holes`:'Finish a round to see stats';
  const avg=holes?Math.round(tp/holes*18*10)/10:null;
  $('statK').innerHTML=[[avg!=null?C().fmtToPar(avg):'–','Avg to par / 18',avg!=null&&avg<0],[pH?(pt/pH*18).toFixed(1):'–','Putts / 18'],[pct(fw,fwN),'Fairways hit'],[pct(gir,girN),'Greens in reg']]
    .map(([v,l,u])=>`<div class="kpi"><span class="num${u?' under':''}">${v}</span><span>${l}</span></div>`).join('');
  drawTrend(set.map(r=>({r,sm:C().summary((r.scores&&r.scores[ME])||{},r.pars||{})})).filter(x=>x.sm.thru>=9));""",
r"""  /* KPIs use SAVED rounds only (the live round would shift them hole by hole); the live round is listed, not averaged */
  const done=rounds.slice().sort((a,b)=>String(a.date).localeCompare(String(b.date))),set=[...done,...live];
  $('vStats').classList.toggle('no-data',!done.length);
  $('statsEmptyTxt').textContent=live.length?`Your round in progress (${C().summary(round.scores[ME],pp).thru} holes) shows up here when you tap Finish round on the Card.`:'Score a round, tap Finish round on the Card, and your scoring average, best round, putts, fairways and greens appear here. The trend line starts with round two.';
  let holes=0,pt=0,pH=0,fw=0,fwN=0,gir=0,girN=0,pen=0;const clubs={},mix={eagle:0,birdie:0,par:0,bogey:0,double:0},full=[];
  for(const r of set){const sc=(r.scores&&r.scores[ME])||{},sm=C().summary(sc,r.pars||{});
    for(const[n,s]of Object.entries(sc)){const d=C().shotDistances(s.shots||[],r.centers&&r.centers[n]);(s.shots||[]).forEach((x,i)=>{if(d[i]&&x.club!=='Putter'&&d[i]<380)(clubs[x.club]=clubs[x.club]||[]).push(d[i])})}
    if(r.live)continue;holes+=sm.thru;pt+=sm.putts;pH+=sm.pH;fw+=sm.fw;fwN+=sm.fwN;gir+=sm.gir;girN+=sm.girN;pen+=sm.pen;for(const k in mix)mix[k]+=sm.mix[k];
    if(sm.thru>=18)full.push(sm.strokes)}
  const pct=(a,b)=>b?Math.round(100*a/b)+'%':'–',per18=(a,n)=>n?(a/n*18).toFixed(1):'–';
  $('statsSub').textContent=done.length?`${done.length} saved round${done.length===1?'':'s'} · ${holes} holes`:'';
  const avg=full.length?(full.reduce((a,b)=>a+b,0)/full.length).toFixed(1):'–';
  $('statK').innerHTML=[[avg,full.length?'Avg score':'Avg (18 holes)'],[full.length?Math.min(...full):'–','Best 18'],[per18(pt,pH),'Putts / 18'],[pct(fw,fwN),'Fairways'],[pct(gir,girN),'Greens'],[per18(pen,holes),'Pen / 18']]
    .map(([v,l])=>`<div class="kpi"><span class="num">${v}</span><span>${l}</span></div>`).join('');
  drawTrend(done.map(r=>({r,sm:C().summary((r.scores&&r.scores[ME])||{},r.pars||{})})).filter(x=>x.sm.thru>=9));""")
add('S6', 'css/app.css',
r""".kpis-2{grid-template-columns:repeat(2,minmax(0,1fr))}""",
r""".kpis-2{grid-template-columns:repeat(2,minmax(0,1fr))}
.kpis-3{grid-template-columns:repeat(3,minmax(0,1fr))}
.kpis-3 .kpi{text-align:left;padding:14px 14px 12px}
.kpis-3 .kpi .num{font-size:34px}
.stats-empty{display:none;text-align:center;padding:28px 20px 24px}
.stats-empty-ic{width:40px;height:40px;margin:0 auto 10px;color:var(--accent)}
.stats-empty .panel-note{margin:6px 0 0;font-size:14.5px;line-height:1.45;color:var(--ink-2)}
.no-data .stats-empty{display:block}
.no-data > .kpis,.no-data > .panel:not(.stats-empty){display:none}""")

# ---------------- S7 (P2) Card: "Done" when editing from the card, sticky actions, KPI overflow ----------------
add('S7', 'js/app.js',
r"""  const last=cur>=course.holes.length;$('ssDone').textContent=last?'Finish round':`Hole ${cur+1}`;
  $('ssDone').innerHTML=last?'Finish round':`Next · Hole ${cur+1} ${ic('chev-r')}`;""",
r"""  const last=cur>=course.holes.length;
  $('ssDone').innerHTML=sheetFrom==='card'?`${ic('check')}Done`:last?'Finish round':`Next · Hole ${cur+1} ${ic('chev-r')}`;""")
add('S7', 'js/app.js',
r"""$('ssDone').onclick=()=>{if(cur>=course.holes.length){closeSheets();finishRound();return}go(cur+1)};""",
r"""let sheetFrom='play';   // 'card' when a past hole is opened from the scorecard: the main button closes instead of advancing
$('ssDone').onclick=()=>{if(sheetFrom==='card'){closeSheets();renderAll();return}if(cur>=course.holes.length){closeSheets();finishRound();return}go(cur+1)};""")
add('S7', 'js/app.js',
r"""$('scoreBtn').onclick=()=>{if(!course)return;renderScoreSheet();openSheet('scoreSheet')};""",
r"""$('scoreBtn').onclick=()=>{if(!course)return;sheetFrom='play';renderScoreSheet();openSheet('scoreSheet')};""")
add('S7', 'js/app.js',
r"""$('cardTbl').onclick=e=>{const tr=e.target.closest('tr[data-h]');if(!tr)return;cur=+tr.dataset.h;NBStore.setPref('hole',cur);renderCard();renderScoreSheet();openSheet('scoreSheet')};""",
r"""$('cardTbl').onclick=e=>{const tr=e.target.closest('tr[data-h]');if(!tr)return;cur=+tr.dataset.h;NBStore.setPref('hole',cur);sheetFrom='card';renderCard();renderScoreSheet();openSheet('scoreSheet')};""")
add('S7', 'js/app.js',
r"""    .map(([v,l,u])=>`<div class="kpi"><span class="num${u?' under':''}">${v}</span><span>${l}</span></div>`).join('');
  const row=h=>""",
r"""    .map(([v,l,u])=>`<div class="kpi"><span class="num${u?' under':''}${String(v).length>4?' long':''}">${v}</span><span>${l}</span></div>`).join('');
  const row=h=>""")
add('S7', 'index.html',
r"""  <div class="btn-row">
    <button class="btn btn-primary" id="finishBtn">Finish round</button>""",
r"""  <div class="btn-row card-actions">
    <button class="btn btn-primary" id="finishBtn">Finish round</button>""")
add('S7', 'css/app.css',
r""".sheet .kpi{background:var(--surface-2)}""",
r""".sheet .kpi{background:var(--surface-2)}
.kpi .num.long{font-size:24px;line-height:1.25}
/* Finish / New round always reachable: pinned above the tab bar (fixed, not sticky: sticky offsets differ with the page padding) */
.card-actions{position:fixed;z-index:6;left:calc(var(--sal) + 8px);right:calc(var(--sar) + 8px);bottom:calc(var(--tab-h) + var(--sab) + 8px);margin:0;padding:8px;border-radius:var(--r-lg);
  background:color-mix(in srgb,var(--bg) 80%,transparent);-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px)}
#vCard{padding-bottom:calc(var(--tab-h) + var(--sab) + 96px)}""")

# ---------------- S8 (P1) Setup: Download again costs money -> demoted + priced confirm; search knows what's saved ----------------
add('S8', 'js/app.js',
r"""      <div class="lib-actions">${on?'':`<button class="btn btn-sm" data-open="${esc(c.id)}">${ic('flag')}Play</button>`}
        ${String(c.id)!=='demo'?`<button class="btn btn-sm" data-redl="${esc(c.id)}">${ic('refresh')}Download again</button>`:''}
        <button class="btn btn-sm" data-exp="${esc(c.id)}">${ic('down')}Export</button>
        <button class="btn btn-sm danger" data-rm="${esc(c.id)}" aria-label="Delete ${esc(c.name)}">${ic('trash')}</button></div></div>`}).join('')""",
r"""      <div class="lib-actions">${on?'':`<button class="btn btn-sm btn-tonal" data-open="${esc(c.id)}">${ic('flag')}Play</button>`}
        <button class="btn btn-sm" data-exp="${esc(c.id)}">${ic('down')}Export file</button>
        <button class="btn btn-sm danger" data-rm="${esc(c.id)}" aria-label="Delete ${esc(c.name)}">${ic('trash')}</button>
        ${String(c.id)!=='demo'?`<button class="lib-redl" data-redl="${esc(c.id)}">Course changed? Download again</button>`:''}</div></div>`}).join('')""")
add('S8', 'js/app.js',
r"""    toast(`Download ${esc(c.name)} again from GolfKit? This uses paid calls.`,{action:'Download',ms:6000,onAction:()=>loadCourse({courseId:c.id,name:c.name},{fresh:true,tee:c.tee||''})});return}""",
r"""    const n=(c.holes&&c.holes.length)||18,calls=n*5+2;
    if(await ask(`Download ${c.name} again?`,`It’s already on this phone and works offline. Downloading again makes about <b>${calls} paid GolfKit calls</b> (roughly $${(calls*.001).toFixed(2)}–$${(calls*.005).toFixed(2)}) and replaces the saved copy. Only worth it if the course layout changed.`,`Download again (${calls} calls)`,{danger:true}))
      loadCourse({courseId:c.id,name:c.name},{fresh:true,tee:c.tee||''});return}""")
add('S8', 'js/app.js',
r"""  if(b.dataset.rm){const id=b.dataset.rm;toast('Delete this course from your phone?',{action:'Delete',ms:5000,onAction:async()=>{await safe(NBStore.deleteCourse(id));""",
r"""  if(b.dataset.rm){const id=b.dataset.rm;if(await ask('Remove this course from your phone?','Your saved rounds stay. Getting the course back means downloading it again (paid calls) unless you exported a file.','Remove course',{danger:true}))(async()=>{await safe(NBStore.deleteCourse(id));""")
add('S8', 'js/app.js',
r"""      renderSetup()}})}
};""",
r"""      renderSetup()})()}
};""")
add('S8', 'css/app.css',
r""".lib-actions .btn-sm.danger{color:var(--bad)}""",
r""".lib-actions .btn-sm.danger{color:var(--bad)}
.lib-actions .btn-sm.btn-tonal{background:var(--accent-soft);color:var(--accent)}
.lib-redl{flex-basis:100%;text-align:left;font-size:13px;font-weight:600;color:var(--ink-3);padding:10px 2px 0;min-height:32px;text-decoration:underline;text-underline-offset:3px;text-decoration-color:var(--line-2)}""")
add('S8', 'js/app.js',
r"""  try{const d=await gk('search_courses',{query:$('cq').value.trim(),limit:5});const list=(d&&d.results)||[];
    if(!list.length){out.innerHTML='<div class="result"><span class="cell-sub">No courses found.</span></div>';return}
    out.innerHTML=list.map((c,i)=>`<div class="result"><div class="cell-main"><b>${esc(c.name)}</b><span class="cell-sub">${esc([c.city,c.state||c.region].filter(Boolean).join(', '))}${c.geometry===false?' · no hole maps':''}</span></div><button class="btn btn-sm btn-tonal" data-i="${i}">Load</button></div>`).join('');
    out.querySelectorAll('button[data-i]').forEach(b=>b.onclick=()=>loadCourse(list[+b.dataset.i]));""",
r"""  try{const d=await gk('search_courses',{query:$('cq').value.trim(),limit:5});const list=(d&&d.results)||[];
    if(!list.length){out.innerHTML='<div class="result"><span class="cell-sub">No courses found. Try the course name plus its city.</span></div>';return}
    const have=new Set(((await safe(NBStore.listCourses()))||[]).map(x=>String(x.id)));const saved=c=>have.has(String(c.courseId??c.id));
    out.innerHTML=list.map((c,i)=>`<div class="result"><div class="cell-main"><b>${esc(c.name)}</b><span class="cell-sub">${saved(c)?'<span class="on-phone">On this phone · opens free</span>':esc([c.city,c.state||c.region].filter(Boolean).join(', '))+(c.geometry===false?' · no hole maps':'')}</span></div><button class="btn btn-sm ${saved(c)?'btn-ghost':'btn-tonal'}" data-i="${i}">${saved(c)?'Open':'Load'}</button></div>`).join('');
    out.querySelectorAll('button[data-i]').forEach(b=>b.onclick=()=>{const c=list[+b.dataset.i];saved(c)?$('libList').querySelector(`[data-open="${CSS.escape(String(c.courseId??c.id))}"]`)?.click():loadCourse(c)});""")
add('S8', 'css/app.css',
r""".result .cell-main b{font-weight:650}""",
r""".result .cell-main b{font-weight:650}
.on-phone{color:var(--accent);font-weight:650}
.result-err .cell-sub{color:var(--bad);font-weight:550}""")
add('S8', 'index.html',
r"""<input id="cq" value="Wildhorse Golf Club Davis CA" aria-label="Search courses" enterkeyhint="search">""",
r"""<input id="cq" placeholder="Course name and city" aria-label="Search courses" enterkeyhint="search" autocomplete="off">""")

# ---------------- S9 (P2) Errors in plain language ----------------
add('S9', 'js/app.js',
r"""  if(!key&&base.includes('golfkit.dev'))throw new Error('Add your GolfKit key first');""",
r"""  if(!key&&base.includes('golfkit.dev'))throw new Error('Add your GolfKit key in the GolfKit section below first.');""")
add('S9', 'js/app.js',
r"""  catch(e){throw new Error('Network error. GolfKit may block browser calls: set up the proxy')}""",
r"""  catch(e){throw new Error(navigator.onLine===false?'You’re offline. Courses already on this phone still work.':'Couldn’t reach GolfKit. If you have signal, it is probably blocking calls from a browser: put your proxy address under GolfKit › Address.')}""")
add('S9', 'js/app.js',
r"""  if(!res.ok)throw new Error((j.error&&j.error.message)||('HTTP '+res.status));""",
r"""  const em=(j.error&&j.error.message)||'';
  if(res.status===401||res.status===403)throw new Error('GolfKit didn’t accept your key. Check it under GolfKit › Key (it starts with gk_live_).');
  if(res.status===402||/balance|credit|quota|insufficient/i.test(em))throw new Error('Your GolfKit balance has run out. Top up at golfkit.dev; courses already on this phone keep working.');
  if(!res.ok)throw new Error(em||('GolfKit error '+res.status+'. Try again in a minute.'));""")
add('S9', 'js/app.js',
r"""  }catch(e){out.innerHTML=`<div class="result"><span class="cell-sub">${esc(e.message)}</span></div>`}""",
r"""  }catch(e){out.innerHTML=`<div class="result result-err" role="alert"><span class="cell-sub">${esc(e.message)}</span></div>`}""")

# ---------------- S10 (P2) Offline maps: say size, cost (free) and whether it's already done ----------------
add('S10', 'js/app.js',
r"""  if(course)$('offlineSub').textContent=`Save every hole of ${course.name.replace(/\s*\(.*\)$/,'')} for no-signal play`;""",
r"""  if(course)offlineStatus();""")
add('S10', 'js/app.js',
r"""$('offlineBtn').onclick=async()=>{""",
r"""/* how much of this course's imagery is already on the phone (Cache API 'nb-tiles-v1'; ideally an NBStore.tilesCached(urls) helper) */
async function offlineStatus(){
  const urls=mapOK&&NBMap.tileURLsForCourse?(NBMap.tileURLsForCourse(course)||[]):[],nm=course.name.replace(/\s*\(.*\)$/,'');let have=0;
  try{if(window.caches&&urls.length){const c=await caches.open('nb-tiles-v1');have=(await Promise.all(urls.map(u=>c.match(u)))).filter(Boolean).length}}catch(e){}
  const left=urls.length-have,mb=Math.max(1,Math.round(left*0.025)),btn=$('offlineBtn');   // ~25 KB per Esri JPEG tile
  $('offlineSub').textContent=!urls.length?`Save every hole of ${nm} for no-signal play`:!left?`All 18 holes of ${nm} are saved. Works with no signal.`:
    have?`${Math.round(100*have/urls.length)}% saved · about ${mb} MB left · free, best on Wi-Fi`:`About ${mb} MB of satellite imagery · free (no GolfKit calls) · best on Wi-Fi`;
  btn.textContent=urls.length&&!left?'Saved':have?'Finish':'Save';btn.classList.toggle('is-done',!!urls.length&&!left)}
$('offlineBtn').onclick=async()=>{""")
add('S10', 'css/app.css',
r""".loadbox{padding:12px 14px 14px;border-top:1px solid var(--line)}""",
r""".loadbox{padding:12px 14px 14px;border-top:1px solid var(--line)}
#offlineBtn.is-done{background:transparent;color:var(--ink-3)}""")

# ---------------- S11 (P2) Voice help renders one phrase per line with orphan commas ----------------
add('S11', 'css/app.css',
r""".voice-help b{color:var(--ink);font-weight:600}""",
r""".voice-help{display:block;line-height:1.6}
.voice-help b{color:var(--ink);font-weight:600}""")

# ---------------- S12 (P3) Summary: hide zero rows in the scoring legend ----------------
add('S12', 'js/app.js',
r"""  leg.innerHTML=Object.entries(mix).map(([k,v])=>`<span><i style="background:${MIXC[k][0]}"></i>${MIXC[k][1]} <b>${v}</b></span>`).join('')}""",
r"""  leg.innerHTML=Object.entries(mix).filter(([,v])=>v).map(([k,v])=>`<span><i style="background:${MIXC[k][0]}"></i>${MIXC[k][1]} <b>${v}</b></span>`).join('')}""")

# ---------------- S13 (P3) Setup for a friend: GolfKit is "advanced", collapsed once a course exists ----------------
add('S13', 'index.html',
r"""  <h2 class="group-title">GolfKit</h2>
  <div class="group">""",
r"""  <details class="adv" id="gkAdv">
  <summary class="group-title">Course data (GolfKit) <svg class="ic"><use href="#i-chev-d"/></svg></summary>
  <div class="group">""")
add('S13', 'index.html',
r"""  <p class="group-foot">Your key stays on this phone. If loading fails with a network error, run the proxy (worker.js), paste its address here and leave the key empty. Anything already downloaded is never fetched again.</p>""",
r"""  <p class="group-foot">Only needed to add a new course. Your key stays on this phone. If loading fails with a network error, run the proxy (worker.js), paste its address here and leave the key empty. Anything already downloaded is never fetched again.</p>
  </details>""")
add('S13', 'js/app.js',
r"""async function renderSetup(){
  const list=(await safe(NBStore.listCourses()))||[];""",
r"""async function renderSetup(){
  const list=(await safe(NBStore.listCourses()))||[];
  if(!renderSetup.did){renderSetup.did=1;$('gkAdv').open=!list.some(c=>String(c.id)!=='demo')||!$('apiKey').value}""")
add('S13', 'css/app.css',
r"""/* settings groups (iOS inset grouped) */""",
r"""/* settings groups (iOS inset grouped) */
.adv > summary{list-style:none;display:flex;align-items:center;justify-content:space-between;cursor:pointer;min-height:44px;margin-bottom:0}
.adv > summary::-webkit-details-marker{display:none}
.adv > summary .ic{width:18px;height:18px;transition:transform .2s var(--ease)}
.adv[open] > summary .ic{transform:rotate(180deg)}""")
