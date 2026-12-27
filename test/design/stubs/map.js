/* TEST STUB ONLY (design team): a minimal NBMap so the UI can be screenshotted before js/map.js exists.
   Rotated Esri tiles on a canvas + target drag with two distance pills. Not production code. */
(function(){
const Y=(a,b)=>NBCore.yards(a,b);
let el,cv,ctx,opts,hole=null,player=null,shots=[],target=null,mode='hole',T=null;const imgs={};
function wp(p,z){const n=256*2**z,s=Math.sin(p.lat*Math.PI/180);return{x:(p.lon+180)/360*n,y:(.5-Math.log((1+s)/(1-s))/(4*Math.PI))*n}}
function unwp(x,y,z){const n=256*2**z;const lon=x/n*360-180;const t=Math.PI-2*Math.PI*y/n;return{lat:180/Math.PI*Math.atan(.5*(Math.exp(t)-Math.exp(-t))),lon}}
const Z=18;
function fit(){
  const W=el.clientWidth,H=el.clientHeight;cv.width=W*2;cv.height=H*2;cv.style.width=W+'px';cv.style.height=H+'px';
  if(!hole||!hole.tee||!hole.center){T=null;return}
  const a=wp(hole.tee,Z),b=wp(hole.center,Z),ang=Math.atan2(b.x-a.x,-(b.y-a.y));
  const L=Math.hypot(b.x-a.x,b.y-a.y);const pts=mode==='green'?[hole.front,hole.back,hole.center].filter(Boolean):[hole.tee,hole.center];
  const len=mode==='green'?40:L*1.25;const s=Math.min((H-260)/len,W/ (mode==='green'?30:L*.55));
  const c=mode==='green'?b:{x:(a.x+b.x)/2,y:(a.y+b.y)/2};
  T={ang,s,c,cx:W/2,cy:mode==='green'?H*.45:H*.47};
}
function fwd(p){const q=wp(p,Z);const dx=q.x-T.c.x,dy=q.y-T.c.y,ca=Math.cos(-T.ang),sa=Math.sin(-T.ang);return{x:T.cx+(dx*ca-dy*sa)*T.s,y:T.cy+(dx*sa+dy*ca)*T.s}}
function inv(x,y){const dx=(x-T.cx)/T.s,dy=(y-T.cy)/T.s,ca=Math.cos(T.ang),sa=Math.sin(T.ang);return unwp(T.c.x+dx*ca-dy*sa,T.c.y+dx*sa+dy*ca,Z)}
function origin(){return player&&hole&&hole.center&&Y(player,hole.center)<650?{...player,kind:'me'}:hole&&hole.tee?{...hole.tee,kind:'tee'}:null}
function emit(){if(!opts||!opts.onMeasure||!hole)return;const o=origin(),pin=hole.center;opts.onMeasure({mode:target?'target':'none',origin:o,target,pin,d1:target&&o?Y(o,target):null,d2:target?Y(target,pin):null,d0:o?Y(o,pin):null})}
function pill(x,y,t){ctx.font='700 30px Inter';const w=ctx.measureText(t).width+28;ctx.fillStyle='rgba(10,12,11,.82)';ctx.beginPath();ctx.roundRect(x-w/2,y-22,w,44,22);ctx.fill();ctx.fillStyle='#fff';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(t,x,y+1)}
function draw(){
  if(!ctx)return;ctx.setTransform(1,0,0,1,0,0);ctx.fillStyle='#24361f';ctx.fillRect(0,0,cv.width,cv.height);if(!T)return;ctx.setTransform(2,0,0,2,0,0);
  ctx.save();ctx.translate(T.cx,T.cy);ctx.rotate(-T.ang);ctx.scale(T.s,T.s);ctx.translate(-T.c.x,-T.c.y);
  const R=Math.hypot(el.clientWidth,el.clientHeight)/T.s/2+256;const x0=Math.floor((T.c.x-R)/256),x1=Math.floor((T.c.x+R)/256),y0=Math.floor((T.c.y-R)/256),y1=Math.floor((T.c.y+R)/256);
  for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++){const u=`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${Z}/${y}/${x}`;
    let im=imgs[u];if(!im){im=imgs[u]=new Image();im.crossOrigin='anonymous';im.onload=()=>requestAnimationFrame(draw);im.src=opts.tileURL?opts.tileURL(u):u}
    if(im.complete&&im.naturalWidth)ctx.drawImage(im,x*256,y*256,256.6,256.6)}
  ctx.restore();
  const o=origin(),pin=hole.center,P=fwd(pin);
  const line=(a,b,dash)=>{ctx.setLineDash(dash?[8,8]:[]);ctx.strokeStyle='#fff';ctx.lineWidth=3;ctx.shadowColor='rgba(0,0,0,.5)';ctx.shadowBlur=4;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();ctx.shadowBlur=0;ctx.setLineDash([])};
  if(o){const O=fwd(o);
    if(target){const Tt=fwd(target);line(O,Tt);line(Tt,P,true);ctx.strokeStyle='#fff';ctx.lineWidth=3;ctx.beginPath();ctx.arc(Tt.x,Tt.y,18,0,7);ctx.stroke();
      pill((O.x+Tt.x)/2,(O.y+Tt.y)/2,Math.round(Y(o,target))+'');pill((Tt.x+P.x)/2,(Tt.y+P.y)/2,Math.round(Y(target,pin))+'')}
    else{line(O,P,true);pill((O.x+P.x)/2,(O.y+P.y)/2,Math.round(Y(o,pin))+'')}
    if(o.kind==='me'){ctx.fillStyle='rgba(10,132,255,.25)';ctx.beginPath();ctx.arc(O.x,O.y,16,0,7);ctx.fill();ctx.fillStyle='#0A84FF';ctx.strokeStyle='#fff';ctx.lineWidth=3;ctx.beginPath();ctx.arc(O.x,O.y,7,0,7);ctx.fill();ctx.stroke()}
    else{ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(O.x,O.y,6,0,7);ctx.fill()}}
  ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(P.x,P.y);ctx.lineTo(P.x,P.y-28);ctx.stroke();ctx.fillStyle='#FF3B30';ctx.beginPath();ctx.moveTo(P.x,P.y-28);ctx.lineTo(P.x+16,P.y-22);ctx.lineTo(P.x,P.y-16);ctx.fill();
  shots.filter(s=>s.pos).forEach((s,i)=>{const q=fwd(s.pos);ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(q.x,q.y,10,0,7);ctx.fill();ctx.fillStyle='#000';ctx.font='700 12px Inter';ctx.textAlign='center';ctx.fillText(i+1,q.x,q.y+1)});
}
function onPtr(e){if(!T)return;const r=cv.getBoundingClientRect();target=inv(e.clientX-r.left,e.clientY-r.top-40);requestAnimationFrame(draw);emit()}
window.NBMap={
  mount(c,o){el=c;opts=o||{};cv=document.createElement('canvas');cv.style.touchAction='none';cv.style.display='block';el.appendChild(cv);ctx=cv.getContext('2d');
    cv.addEventListener('pointerdown',e=>{onPtr(e);const mv=ev=>onPtr(ev),up=()=>{removeEventListener('pointermove',mv);removeEventListener('pointerup',up)};addEventListener('pointermove',mv);addEventListener('pointerup',up)});
    new ResizeObserver(()=>{fit();draw()}).observe(el)},
  showHole(h){hole=h;target=null;mode='hole';fit();draw();emit()},
  setPlayer(p){player=p;draw();emit()},setShots(s){shots=s||[];draw()},
  resetMeasure(){target=null;draw();emit()},view(v){mode=v;fit();draw()},redraw(){fit();draw()},
  setTarget(p){target=p;draw();emit()},
  tileURLsForCourse(c){const out=[];(c.holes||[]).forEach(h=>{if(!h.center)return;const q=wp(h.center,Z);for(let dx=-2;dx<=2;dx++)for(let dy=-2;dy<=2;dy++)out.push(`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${Z}/${Math.floor(q.y/256)+dy}/${Math.floor(q.x/256)+dx}`)});return out}
};
})();
