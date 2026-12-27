/* TEST STUB ONLY: NBVoice with a tiny rule-based "LLM" so the UI flow can be tested offline. */
(function(){
window.NBVoice={
  async interpret(t,ctx){const s=String(t).toLowerCase(),a=[];
    if(/tree|blocked|don.?t count|ignore/.test(s))a.push({type:'note',target:'last',ctx:{exclude:true,obstruction:/tree|block/.test(s),reason:/tree/.test(s)?'tree blocked swing':'not counted'}});
    if(/fescue|rough|bad lie/.test(s))a.push({type:'note',target:'last',ctx:{lie:/fescue/.test(s)?'fescue':'rough',weight:.5,reason:'bad lie'}});
    if(!a.length){const c=NBCore.parseCommand(t,(ctx&&ctx.par)||4);if(c.club)a.push({type:'shot',club:c.club});if(c.score!=null)a.push({type:'score',score:c.score});if(c.putts!=null)a.push({type:'putts',n:c.putts});
      if(c.pen!=null)a.push({type:'penalty',n:c.pen});if(c.fw)a.push({type:'fairway',value:c.fw});if(c.nav)a.push({type:'nav',delta:c.nav});if(c.goto)a.push({type:'nav',hole:c.goto});if(c.undo)a.push({type:'undo'})}
    window.NBVoice.lastRemaining=117;return a.length?a:[{type:'unknown',say:'Didn’t catch that'}]},
  async status(){return{online:true,remaining:117,model:'stub'}}
};
})();
