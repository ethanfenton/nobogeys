/* ===== pure helpers (node-tested) ===== */
const NUMS={zero:0,one:1,won:1,two:2,to:2,too:2,three:3,four:4,for:4,five:5,six:6,seven:7,eight:8,ate:8,nine:9,ten:10,eleven:11,twelve:12};
const REL={'albatross':-3,'double eagle':-3,'eagle':-2,'birdie':-1,'par':0,'bogey':1,'bogie':1,'double bogey':2,'double':2,'triple bogey':3,'triple':3};
const CLUBS=[[/\bdriver\b/,'Driver'],[/\b(3|three)[ -]?wood\b/,'3 wood'],[/\b(5|five)[ -]?wood\b/,'5 wood'],[/\b(7|seven)[ -]?wood\b/,'7 wood'],
  [/\b(3|three)[ -]?(hybrid|rescue)\b/,'3 hybrid'],[/\b(4|four|for)[ -]?(hybrid|rescue)\b/,'4 hybrid'],[/\b(hybrid|rescue)\b/,'Hybrid'],
  [/\b(pitching wedge|p wedge|pw)\b/,'PW'],[/\b(gap wedge|approach wedge|g wedge|gw|aw)\b/,'GW'],[/\b(sand wedge|s wedge|sw)\b/,'SW'],[/\b(lob wedge|l wedge|lw)\b/,'LW'],
  [/\bputter\b/,'Putter'],[/\b(3|three)[ -]?iron\b/,'3 iron'],[/\b(4|four|for)[ -]?iron\b/,'4 iron'],[/\b(5|five)[ -]?iron\b/,'5 iron'],[/\b(6|six)[ -]?iron\b/,'6 iron'],
  [/\b(7|seven)[ -]?iron\b/,'7 iron'],[/\b(8|eight|ate)[ -]?iron\b/,'8 iron'],[/\b(9|nine)[ -]?iron\b/,'9 iron'],[/\bwedge\b/,'Wedge']];
const norm=t=>String(t||'').toLowerCase().replace(/[^a-z0-9 -]/g,' ').replace(/\s+/g,' ').trim();
const num=w=>/^\d+$/.test(w)?+w:(w in NUMS?NUMS[w]:null);
function parseCommand(text,par){
  const t=norm(text),out={};if(!t)return out;
  if(/\bundo\b|\bscratch that\b/.test(t))return{undo:true};
  if(/\bnext hole\b|^next$/.test(t))out.nav=1;else if(/\b(previous|last|back a) hole\b/.test(t))out.nav=-1;
  const hm=t.match(/\bhole (\w+)\b/);if(hm&&!out.nav){const n=num(hm[1]);if(n&&n<=18)out.goto=n}
  const dw=t.match(/\b(5[02468]|60|sixty)[ -]?(degree)?\b/);
  if(dw&&/wedge|degree/.test(t))out.club=(dw[1]==='sixty'?'60':dw[1])+'°';else for(const[re,name]of CLUBS)if(re.test(t)){out.club=name;break}
  const pm=t.match(/\b(\w+) putt(s|ed)?\b/);
  if(pm){if(['one','a','single'].includes(pm[1]))out.putts=1;else{const n=num(pm[1]);if(n!=null&&n<7)out.putts=n}}
  const pen=t.match(/\b(\w+) penalt(y|ies)\b|\bpenalty stroke\b|\bout of bounds\b|\bin the water\b/);
  if(pen){const n=pen[1]&&num(pen[1]);out.pen=n!=null&&n<5?n:1;if(pen[1]==='a'||pen[1]==='one')out.pen=1}
  if(/\b(hit|found|in) the fairway\b|\bfairway hit\b|^fairway$/.test(t))out.fw='hit';
  else if(/\b(missed|miss) left\b|\bleft rough\b|\bwent left\b/.test(t))out.fw='left';
  else if(/\b(missed|miss) right\b|\bright rough\b|\bwent right\b/.test(t))out.fw='right';
  for(const k of Object.keys(REL).sort((a,b)=>b.length-a.length))
    if(new RegExp('\\b'+k+'\\b').test(t)&&!(k==='par'&&/\bpar (3|4|5|three|four|five)\b/.test(t))){out.score=par+REL[k];break}
  if(out.score==null){
    // an explicit verb ("made a five, two putts") can sit next to putts/penalties; a bare number can't
    const sv=t.match(/\b(?:got|made|had|shot|scored?|took|carded)(?: an?)? (\w+)\b(?! putt| penalt)/)||t.match(/\b(\w+) on (?:this|the) hole\b/);
    const sb=t.match(/^(?:a )?(\w+)(?: on (?:this|the) hole)?$/);
    const sm=sv||(out.putts==null&&out.pen==null?sb:null);
    if(sm&&!out.club){const n=num(sm[1]);if(n&&n<=15)out.score=n}
  }
  return out;
}
const RE=6371008.8,toRad=d=>d*Math.PI/180;
function yards(a,b){if(!a||!b)return null;const dLat=toRad(b.lat-a.lat),dLon=toRad(b.lon-a.lon);const h=Math.sin(dLat/2)**2+Math.cos(toRad(a.lat))*Math.cos(toRad(b.lat))*Math.sin(dLon/2)**2;return 2*RE*Math.asin(Math.sqrt(h))*1.09361}
function asPt(v){
  if(!v)return null;
  if(Array.isArray(v)&&v.length>=2&&typeof v[0]==='number'&&typeof v[1]==='number')return{lon:v[0],lat:v[1]};
  if(typeof v==='object'){const lat=v.latitude??v.lat,lon=v.longitude??v.lon??v.lng;if(typeof lat==='number'&&typeof lon==='number')return{lat,lon};
    for(const k of['location','point','position','coordinates','center'])if(v[k]){const p=asPt(v[k]);if(p)return p}}
  return null;
}
function findKey(o,keys,depth=0){if(!o||typeof o!=='object'||depth>5)return undefined;for(const k of keys)if(o[k]!==undefined)return o[k];for(const v of Object.values(o)){const r=findKey(v,keys,depth+1);if(r!==undefined)return r}return undefined}
function rings(o,acc=[]){if(!o||typeof o!=='object')return acc;
  if(o.type==='Polygon'&&Array.isArray(o.coordinates)){acc.push(o.coordinates[0]);return acc}
  if(o.type==='MultiPolygon'&&Array.isArray(o.coordinates)){o.coordinates.forEach(p=>acc.push(p[0]));return acc}
  for(const v of Array.isArray(o)?o:Object.values(o))rings(v,acc);return acc}
function normHole(raw){const d=raw||{};const green=findKey(d,['green'])||{};
  let line=findKey(d,['line','teeToGreen','centerline','path']);line=(line&&(line.coordinates||line))||[];line=Array.isArray(line)?line.map(asPt).filter(Boolean):[];
  return{par:findKey(d,['par'])??null,yards:findKey(d,['yards','cardYards','length','measuredYards'])??null,si:findKey(d,['strokeIndex','handicap','si'])??null,
    tee:asPt(findKey(d,['tee','teeLocation','teePoint'])),front:asPt(green.front??findKey(d,['front'])),center:asPt(green.center??findKey(d,['center','greenCenter'])),back:asPt(green.back??findKey(d,['back'])),line}}
function shotDistances(shots,center){return shots.map((s,i)=>{if(!s.pos)return null;const nx=shots[i+1];const d=nx&&nx.pos?yards(s.pos,nx.pos):(!nx&&s.club!=='Putter'?yards(s.pos,center):null);return d==null?null:Math.round(d)})}
/* hazards: reach/carry from a position, only those between you and the green */
function hazards(me,center,polys,kind){
  if(!me||!center)return[];const kx=111320*Math.cos(toRad(me.lat)),ky=110540;
  const vx=(center.lon-me.lon)*kx,vy=(center.lat-me.lat)*ky,L=Math.hypot(vx,vy)||1,dg=yards(me,center);
  return polys.map(p=>p.filter(Boolean)).filter(p=>p.length>2).map(p=>{
    const ds=p.map(v=>yards(me,v)),reach=Math.min(...ds),carry=Math.max(...ds);
    const c={lat:p.reduce((s,v)=>s+v.lat,0)/p.length,lon:p.reduce((s,v)=>s+v.lon,0)/p.length};
    const bx=(c.lon-me.lon)*kx,by=(c.lat-me.lat)*ky,along=(bx*vx+by*vy)/L,lat=(vx*by-vy*bx)/L*1.09361;
    const side=Math.abs(lat)<9?'center':lat>0?'left':'right';
    return{kind,reach:Math.round(reach),carry:Math.round(carry),side,along:along*1.09361};
  }).filter(h=>h.along>5&&h.reach<dg+15&&h.reach<330).sort((a,b)=>a.reach-b.reach);
}
const NAMES={'-3':'Albatross','-2':'Eagle','-1':'Birdie','0':'Par','1':'Bogey','2':'Double','3':'Triple'};
const scoreName=(s,par)=>s==null||par==null?'':(NAMES[s-par]||(s-par>0?'+'+(s-par):(s-par)));
const fmtToPar=d=>d===0?'E':(d>0?'+'+d:''+d);
function summary(holes,pars){
  let strokes=0,par=0,thru=0,putts=0,pH=0,fw=0,fwN=0,gir=0,girN=0,pen=0;const mix={eagle:0,birdie:0,par:0,bogey:0,double:0};
  for(const[n,s]of Object.entries(holes||{})){const p=pars[n];if(s.score==null||!p)continue;
    thru++;strokes+=s.score;par+=p;const d=s.score-p;mix[d<=-2?'eagle':d===-1?'birdie':d===0?'par':d===1?'bogey':'double']++;
    if(s.putts!=null){putts+=s.putts;pH++;girN++;if(s.score-s.putts<=p-2)gir++}
    if(p>3&&s.fw){fwN++;if(s.fw==='hit')fw++}pen+=s.pen||0}
  return{strokes,par,toPar:strokes-par,thru,putts,pH,fw,fwN,gir,girN,pen,mix};
}
const NBCore={parseCommand,yards,asPt,normHole,rings,shotDistances,hazards,summary,scoreName,fmtToPar,toRad,findKey};
if(typeof module!=="undefined")module.exports=NBCore;else window.NBCore=NBCore;
