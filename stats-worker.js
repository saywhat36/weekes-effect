import {compareContexts, contexts, holm, probabilityLow, summarizeContext} from './dice.js?v=2';

self.onmessage=({data:{players,request}})=>{
  const tested=contexts.slice(0,3);
  const againstFair=players.map(player=>{
    const raw=tested.map(([key])=>probabilityLow(summarizeContext(player.contexts[key])));
    return {raw,adjusted:holm(raw)};
  });
  const pairs=[];
  if(players.length<=6) for(let a=0;a<players.length;a++) for(let b=a+1;b<players.length;b++) {
    for(const [key] of tested) {
      const left=players[a].contexts[key];
      const right=players[b].contexts[key];
      const m=summarizeContext(left).n,n=summarizeContext(right).n;
      pairs.push({key,a,b,p:m&&n&&m+n<=2000?compareContexts(left,right):null});
    }
  }
  holm(pairs.map(pair=>pair.p)).forEach((p,i)=>pairs[i].adjusted=p);
  self.postMessage({request,againstFair,pairs});
};
