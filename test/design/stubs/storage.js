/* TEST STUB ONLY (design team). Mimics the NBStore interface from SPEC.md with localStorage/in-memory. */
(function(){
const J=(k,d)=>{try{const v=localStorage.getItem(k);return v?JSON.parse(v):d}catch{return d}};
const W=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{}};
const courses={},rounds={},gkc={};let cur=null;const report={migrated:false,from:[],courseIds:[]};
const S={
  migrationReport:report,
  pref:(k,f)=>J('nb.'+k,f),setPref:(k,v)=>W('nb.'+k,v),
  async listCourses(){return Object.values(courses).map(c=>({id:c.id,name:c.name,holes:c.holes.length,savedAt:c._savedAt||Date.now(),tee:c.tee})).sort((a,b)=>b.savedAt-a.savedAt)},
  async getCourse(id){return courses[id]||null},
  async saveCourse(c){c._savedAt=Date.now();courses[c.id]=c;S.setPref('activeCourse',c.id);W('stub.courses',courses)},
  async deleteCourse(id){delete courses[id];W('stub.courses',courses)},
  async activeCourse(){const id=S.pref('activeCourse',null);return courses[id]||null},
  async getRound(){return cur},async saveRound(r){cur=r;W('stub.round',r)},
  async listRounds(){return Object.values(rounds)},async saveFinishedRound(r){rounds[r.id]=r;W('stub.rounds',rounds)},async deleteRound(id){delete rounds[id];W('stub.rounds',rounds)},
  async gk(tool,body,fetcher,opts){const k=tool+JSON.stringify(body);if(!(opts&&opts.fresh)&&k in gkc)return gkc[k];const d=await fetcher();gkc[k]=d;return d},
  tileURL:u=>u,async cacheTile(u){return u},
  async prefetchTiles(urls,on){for(let i=0;i<urls.length;i++){await new Promise(r=>setTimeout(r,2));on&&on(i+1,urls.length)}return{ok:urls.length,failed:0}},
  async tileStats(){return{count:412,bytes:9.6e6}},async clearTiles(){},
  async exportCourse(id){return JSON.stringify({format:'nobogeys-course-1',course:courses[id]})},
  async importCourse(t){const j=JSON.parse(t);const c=j.course||j;await S.saveCourse(c);return c},
  async exportAll(){return JSON.stringify({courses,rounds,cur})},async importAll(t){},
  async estimate(){return{usage:14.2e6,quota:1.2e9,persisted:true}},
};
S.ready=(async()=>{
  Object.assign(courses,J('stub.courses',{}));Object.assign(rounds,J('stub.rounds',{}));cur=J('stub.round',null);
  if(!J('nb.migrated',0)){const c=J('rt.course',null);if(c){courses[c.id]=c;c._savedAt=c.loaded||Date.now();S.setPref('activeCourse',c.id);report.migrated=true;report.from.push('rt.course');report.courseIds.push(c.id)}
    const r=J('rt.round2',null);if(r){cur=r;report.from.push('rt.round2')}
    const h=J('rt.hole',null);if(h)S.setPref('hole',h);const k=J('rt.key',null);if(k)S.setPref('key',k);const me=J('rt.me',null);if(me)S.setPref('me',me);
    W('nb.migrated',1);W('stub.courses',courses);if(cur)W('stub.round',cur)}
})();
window.NBStore=S;
})();
