/* TEST STUB ONLY: approximates the NBDisp interface from SPEC v4 so the UI can be built before js/dispersion.js lands. */
(function(){
const CLUBS=['Driver','3 wood','5 wood','7 wood','Hybrid','3 iron','4 iron','5 iron','6 iron','7 iron','8 iron','9 iron','PW','GW','SW','LW','Putter'];
const BASE={Driver:230,'3 wood':210,'5 wood':195,'7 wood':185,Hybrid:180,'3 iron':175,'4 iron':170,'5 iron':160,'6 iron':150,'7 iron':140,'8 iron':130,'9 iron':120,PW:110,GW:95,SW:80,LW:65,Putter:0};
const Y=(a,b)=>NBCore.yards(a,b),R=d=>d*Math.PI/180;
function brg(a,b){const y=Math.sin(R(b.lon-a.lon))*Math.cos(R(b.lat)),x=Math.cos(R(a.lat))*Math.sin(R(b.lat))-Math.sin(R(a.lat))*Math.cos(R(b.lat))*Math.cos(R(b.lon-a.lon));return(Math.atan2(y,x)*180/Math.PI+360)%360}
function mv(a,yd,b){const m=yd*.9144,r=R(b);return{lat:a.lat+m*Math.cos(r)/110540,lon:a.lon+m*Math.sin(r)/(111320*Math.cos(R(a.lat)))}}
const D={CLUBS,
  defaultBag(h){const k=1-((h??18)-18)*.006;return CLUBS.filter(c=>c!=='Putter').map(c=>({club:c,dist:Math.round(BASE[c]*k)}))},
  prior(club,dist,h){return{meanDist:dist,sdLong:dist*.07,sdLat:dist*.045*(club==='Driver'?1.3:1),clunkerRate:.1}},
  extractShots(rounds){const out=[];for(const r of rounds||[])for(const[hn,s]of Object.entries((r.scores&&r.scores.me)||{}))for(const x of s.shots||[]){if(!x.pos||!x.end||!x.club||x.club==='Putter')continue;
    const dist=Y(x.pos,x.end),aim=x.aim||x.end,b=brg(x.pos,aim),e=brg(x.pos,x.end),lat=Math.sin(R(e-b))*dist,ex=x.ctx&&x.ctx.exclude;
    out.push({club:x.club,from:x.pos,end:x.end,aim:x.aim,dist,along:0,lateral:lat,weight:ex?0:(x.ctx&&x.ctx.weight!=null?x.ctx.weight:1),ctx:x.ctx||{},roundId:r.id,hole:+hn})}return out},
  model(club,shots,bag,h){const b=(bag||[]).find(x=>x.club===club),p=D.prior(club,b?b.dist:BASE[club],h),mine=shots.filter(s=>s.club===club&&s.weight>0),n=mine.length;
    const md=n?(p.meanDist*8+mine.reduce((a,s)=>a+s.dist,0))/(8+n):p.meanDist;return{club,meanDist:md,sdLong:p.sdLong,sdLat:p.sdLat,biasLat:0,clunkerRate:.1,n:shots.filter(s=>s.club===club).length,nEff:n,priorWeight:8/(8+n),source:n?(n>=8?'learned':'blend'):'prior'}},
  models(rounds,bag,h){const sh=D.extractShots(rounds);return CLUBS.filter(c=>c!=='Putter').map(c=>D.model(c,sh,bag,h))},
  ellipse(m,from,aim,p){const b=brg(from,aim),k=p>=.9?2.45:1.52;return{center:mv(from,m.meanDist,b),long:m.sdLong*k,lat:m.sdLat*k,bearing:b}},
  suggestClub(yds,models){let best=null;for(const m of models||[])if(!best||Math.abs(m.meanDist-yds)<Math.abs(best.meanDist-yds))best=m;return best&&best.club}};
window.NBDisp=D;
})();
