// Builds a fake 18-hole course in the SAME shape the live app saved to localStorage 'rt.course'.
const toRad=d=>d*Math.PI/180;
const o={lat:38.5605,lon:-121.6935},holes=[],pars=[4,4,3,5,4,4,3,4,5,4,3,4,5,4,4,3,5,4];let p={...o},bear=20;
const mv=(a,yd,b)=>{const m=yd*.9144,r=toRad(b);return{lat:a.lat+m*Math.cos(r)/110540,lon:a.lon+m*Math.sin(r)/(111320*Math.cos(toRad(a.lat)))}};
const blob=(c,ry,n=22,ax=1,rot=0)=>[...Array(n)].map((_,i)=>{const t=i*2*Math.PI/n;const r=ry*(1+.1*Math.sin(i*1.7)+.06*Math.cos(i*2.9));const x=Math.cos(t)*r*ax,y=Math.sin(t)*r;const rr=toRad(rot);const xr=x*Math.cos(rr)-y*Math.sin(rr),yr=x*Math.sin(rr)+y*Math.cos(rr);return mv(mv(c,yr,0),xr,90)});
pars.forEach((par,i)=>{const len=par===3?150+(i%3)*15:par===4?355+(i%4)*18:505+(i%2)*25;bear=(bear+(i%2?115:-75)+360)%360;
  const tee=p,center=mv(tee,len,bear),front=mv(center,15,bear+180),back=mv(center,15,bear),dl=i%2?9:-9,dog=mv(tee,len*.62,bear+dl);
  const fw=par===3?[]:(()=>{const a=mv(tee,len*.28,bear),pts=[];const N=14;
    const path=[a,dog,mv(center,35,bear+180)];const side=(q,w,b)=>[mv(q,w,b-90),mv(q,w,b+90)];
    const L=[],R=[];path.forEach((q,k)=>{const w=[16,22,15][k];const [l,r]=side(q,w,bear+(k===1?dl/2:0));L.push(l);R.push(r)});return[[...L,...R.reverse()]]})();
  const bunk=[blob(mv(center,21,bear-75),7,16,1.5,bear),blob(mv(par===3?center:dog,par===3?23:28,bear+(par===3?100:85)),9,16,1.8,bear+20)];
  if(par===5)bunk.push(blob(mv(tee,len*.4,bear-6),8,16,1.6,bear));
  const water=i%4===1?[blob(mv(tee,len*.45,bear-38),26,26,1.6,bear+30)]:[];
  const teeBox=blob(tee,5,10,2,bear);
  holes.push({n:i+1,par,yards:len,si:((i*7)%18)+1,tee,front,center,back,line:par===3?[tee,center]:[tee,dog,center],green:[blob(center,15,24,1.25,bear)],fairway:fw,bunkers:bunk,water,teeBoxes:[teeBox]});
  p=mv(center,48,bear+95)});
const course={id:'wildhorse-test',name:'Wildhorse Golf Club (test copy)',tee:'',loaded:Date.now()-86400000,holes};
require('fs').writeFileSync(__dirname+'/fixtures/course_old_format.json',JSON.stringify(course));
// an in-progress round + one saved round in the old shapes too
const round={id:'r1',date:'2026-12-20',courseId:course.id,courseName:course.name,players:[{id:'me',name:'Ethan'}],scores:{me:{1:{score:5,putts:2,fw:'left',pen:0,shots:[]},2:{score:4,putts:2,fw:'hit',pen:0,shots:[]},3:{score:3,putts:1,fw:'hit',pen:0,shots:[]}}}};
require('fs').writeFileSync(__dirname+'/fixtures/round_old_format.json',JSON.stringify(round));
console.log('holes',holes.length,'bytes',JSON.stringify(course).length);
