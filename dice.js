export const contexts = [
  ['attack', 'Attacks'], ['save', 'Saves'], ['check', 'Ability checks'], ['initiative', 'Initiative'],
];
export const modes = ['normal', 'advantage', 'disadvantage'];
export const standardDice = [4, 6, 8, 10, 12, 20, 100];
const abilities = 'strength dexterity constitution intelligence wisdom charisma';
const skills = 'athletics acrobatics sleight_of_hand stealth arcana history investigation nature religion animal_handling insight medicine perception survival deception intimidation performance persuasion';
const checkNames = new Set((abilities+' '+skills).split(' ').map(name => name.replaceAll('_',' ')));

const aggregate = () => ({n:0, total:0});
const counts = () => Array(20).fill(0);
const context = () => ({raw:aggregate(), modes:Object.fromEntries(modes.map(mode => [mode,counts()])),
  bonus:aggregate(), lowBonus:aggregate()});
const player = name => ({name, dice:{}, d20:counts(), days:{}, contexts:Object.fromEntries(contexts.map(([key])=>[key,context()]))});
const add = (bucket, face) => { bucket.n++; bucket.total += face; };
const sum = list => list.reduce((a,b)=>a+b,0);
const faceSum = list => list.reduce((a,b,i)=>a+b*(i+1),0);

function parseMessages(html) {
  const payload = html.match(/\b(?:var|let|const)\s+msgdata\s*=\s*["']([\sA-Za-z\d+/=]+)["']/)?.[1];
  if (!payload) throw new Error('No embedded rolls found. In Roll20, open Chat Archive, choose Show on One Page, and save the page as HTML.');
  let pages;
  try {
    const bytes=Uint8Array.from(atob(payload), ch=>ch.charCodeAt(0));
    pages=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  } catch {
    throw new Error('Roll20’s embedded data could not be read. Try saving the archive again.');
  }
  if (!Array.isArray(pages)) throw new Error('This Roll20 archive format is unsupported.');
  const messages = new Map();
  for (const page of pages) {
    for (const [id,message] of Object.entries(page ?? {})) {
      if (typeof message?.playerid === 'string') messages.set(id,message);
    }
  }
  return messages.values();
}

function readDice(result) {
  const faces=[];
  function visit(nodes) {
    for(const node of nodes ?? []) {
      if(Array.isArray(node)) visit(node);
      else if(node?.type==='G') visit(node.rolls);
      else if(node?.type==='R' && Number.isSafeInteger(node.sides) && node.sides>=0) {
        for(const face of node.results ?? []) {
          const value=face?.v;
          if(Number.isSafeInteger(value) && (node.sides===0 ? value===0 : value>=1 && value<=node.sides))
            faces.push([node.sides,value]);
        }
      }
    }
  }
  visit(result?.rolls);
  return faces;
}

function identifyContext(template, name) {
  if (['atk','atkdmg'].includes(template)) return 'attack';
  if (template!=='simple') return null;
  const label=(name??'').toLowerCase().replace(/^\^\{(.*)-u\}$/,'$1').replace(/[-_]/g,' ').trim();
  if (['init','initiative'].includes(label)) return 'initiative';
  if (/^(?:strength|dexterity|constitution|intelligence|wisdom|charisma|death) sav(?:e|ing throw)$/.test(label))
    return 'save';
  if (label && (checkNames.has(label) || !name.startsWith('^{'))) return 'check';
  return null;
}

function categorize(message, inline, tally) {
  if (!message.rolltemplate || typeof message.content!=='string') return;
  const fields=Object.fromEntries(Array.from(message.content.matchAll(/\{\{([a-z0-9]+)=(.*?)\}\}(?=\s*(?:\{\{|ammo=|charname=|$))/gs), match=>[match[1],match[2]]));
  const key=identifyContext(message.rolltemplate,fields.rname);
  if (!key) return;
  const linked=['r1','r2'].flatMap(field=>{
    const id=fields[field]?.match(/^\$\[\[(\d+)\]\]$/)?.[1];
    if(id===undefined) return [];
    const index=Number(id);
    const total=message.inlinerolls?.[index]?.results?.total;
    const dice=inline[index]??[];
    return dice.filter(([sides])=>sides===20).map(([,face])=>({face,bonus:dice.length===1&&Number.isSafeInteger(total)?total-face:null}));
  });
  if (!linked.length) return;
  const bucket=tally.contexts[key];
  for(const roll of linked) add(bucket.raw,roll.face);
  const marked=modes.filter(mode=>fields[mode]==='1');
  let picked, mode;
  if (linked.length===1 && (marked.length===0 || marked[0]==='normal')) {
    [picked]=linked;
    mode='normal';
  } else if(linked.length===2 && marked.length===1) {
    const [a,b]=linked;
    [mode]=marked;
    if(mode==='advantage') picked=a.face>=b.face?a:b;
    if(mode==='disadvantage') picked=a.face<=b.face?a:b;
  }
  if(!picked) return;
  bucket.modes[mode][picked.face-1]++;
  if(picked.bonus!==null){
    add(bucket.bonus,picked.bonus);
    if(picked.face<=10) add(bucket.lowBonus,picked.bonus);
  }
}

const dayStamp=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'});

export function parseArchive(html) {
  const messages=[...parseMessages(html)];
  const gmAccounts=new Set(messages.filter(m=>/\(gm\)\s*$/i.test(m.who??'')).map(m=>m.playerid));
  const viewer=html.match(/Object\.defineProperty\(window,\s*["']currentPlayer["'][^\n]*?\bid:\s*["']([^"']+)["']/)?.[1];
  if(viewer && /Object\.defineProperty\(window,\s*["']is_gm["']\s*,\s*\{\s*value\s*:\s*true\b/.test(html))
    gmAccounts.add(viewer);
  const accounts=new Map();
  for (const message of messages) {
    const id=message.playerid;
    if(!id || id==='API' || gmAccounts.has(id)) continue;
    const direct=['rollresult','gmrollresult'].includes(message.original_type ?? message.type);
    const inline=Array.isArray(message.inlinerolls) ? message.inlinerolls.map(roll=>readDice(roll?.results)) : [];
    const faces=inline.flat();
    if(direct && typeof message.content==='string') {
      try { faces.push(...readDice(JSON.parse(message.content))); } catch { /* Older logs may contain unstructured roll text. */ }
    }
    if(!faces.length) continue;
    if(!accounts.has(id)) accounts.set(id,{tally:player(''),names:new Map()});
    const {tally,names}=accounts.get(id);
    const label=String(message.who??'').trim().slice(0,80);
    if(label) names.set(label,(names.get(label)??0)+1);
    const timestamp=message['.priority'];
    const day=Number.isFinite(timestamp)&&Math.abs(timestamp)<8.64e15?dayStamp.format(timestamp):null;
    for(const [sides,face] of faces) {
      add(tally.dice[sides] ??= aggregate(),face);
      if(sides===20){
        tally.d20[face-1]++;
        if(day) add(tally.days[day]??=aggregate(),face);
      }
    }
    categorize(message,inline,tally);
  }
  const players=[...accounts.values()].map(({tally,names},i)=>{
    tally.name=[...names].sort((a,b)=>b[1]-a[1])[0]?.[0] ?? `Player ${i+1}`;
    return tally;
  }).sort((a,b)=>a.name.localeCompare(b.name));
  if(!players.length) throw new Error('No structured player dice rolls were found in this archive.');
  return {version:1,players};
}

export function readSnapshot(value) {
  if(value?.version!==1 || !Array.isArray(value.players) || !value.players.length || value.players.length>60)
    throw new Error('Choose a stats.json file exported by The Weekes Effect.');
  const isCount=x=>Number.isSafeInteger(x)&&x>=0;
  const histogram=x=>Array.isArray(x)&&x.length===20&&x.every(isCount);
  function readAggregate(x, sides) {
    if(!isCount(x?.n)||!isCount(x?.total)||x.total>x.n*sides||(sides>0&&x.total<x.n))
      throw new Error('The scoreboard contains invalid dice counts.');
    return {n:x.n,total:x.total};
  }
  function readBonus(value) {
    if(!value) return aggregate();
    if(!isCount(value.n)||!Number.isSafeInteger(value.total)) throw new Error('The scoreboard contains invalid bonus counts.');
    return {n:value.n,total:value.total};
  }
  const players=value.players.map(p=>{
    if(typeof p?.name!=='string'||!p.name.trim()||!histogram(p.d20)) throw new Error('The scoreboard contains invalid player records.');
    const clean=player(p.name.trim().slice(0,80));
    clean.d20=p.d20;
    for(const [key,entry] of Object.entries(p.dice??{})) {
      const sides=Number(key);
      if(!/^\d+$/.test(key)||!isCount(sides)) throw new Error('The scoreboard contains an invalid die.');
      clean.dice[sides]=readAggregate(entry,sides);
    }
    for(const [day,entry] of Object.entries(p.days??{})) {
      if(!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
      clean.days[day]=readAggregate(entry,20);
    }
    if((clean.dice[20]?.n??0)!==sum(p.d20) || (clean.dice[20]?.total??0)!==faceSum(p.d20))
      throw new Error('The scoreboard’s D20 counts do not match.');
    for(const [key] of contexts) {
      const data=p.contexts?.[key];
      clean.contexts[key].raw=readAggregate(data?.raw,20);
      clean.contexts[key].bonus=readBonus(data?.bonus);
      clean.contexts[key].lowBonus=readBonus(data?.lowBonus);
      for(const mode of modes) {
        const counts=data?.modes?.[mode];
        if(!histogram(counts)) throw new Error('The scoreboard contains invalid D20 mode counts.');
        clean.contexts[key].modes[mode]=counts;
      }
      if(sum(modes.map(mode=>sum(clean.contexts[key].modes[mode])))>clean.contexts[key].raw.n)
        throw new Error('The scoreboard’s kept-roll counts do not match.');
    }
    return clean;
  });
  return {version:1,players};
}

const weights=Object.fromEntries(modes.map(mode=>[mode,Array.from({length:20},(_,i)=>
  (mode==='normal' ? 20 : mode==='advantage' ? 2*i+1 : 39-2*i)/400)]));
const expected=Object.fromEntries(modes.map(mode=>[mode,faceSum(weights[mode])]));

export function summarizeContext(data) {
  const modeCounts=modes.map(mode=>sum(data.modes[mode]));
  const n=sum(modeCounts);
  const total=sum(modes.map(mode=>faceSum(data.modes[mode])));
  return {n,total,fair:n?sum(modes.map((mode,i)=>modeCounts[i]*expected[mode]))/n:null,modeCounts};
}

export function probabilityLow(summary) {
  if(!summary.n||summary.n>1500) return null;
  let distribution=new Float64Array([1]);
  for(let m=0;m<modes.length;m++){
    const outcomes=weights[modes[m]];
    for(let roll=0;roll<summary.modeCounts[m];roll++){
      const next=new Float64Array(distribution.length+19);
      for(let i=0;i<distribution.length;i++)
        for(let j=0;j<20;j++) next[i+j]+=distribution[i]*outcomes[j];
      distribution=next;
    }
  }
  return Math.min(1,sum(distribution.subarray(0,summary.total-summary.n+1)));
}

export function holm(pValues) {
  const sorted=pValues.map((p,index)=>({p,index})).filter(entry=>entry.p!=null).sort((a,b)=>a.p-b.p);
  const result=pValues.map(()=>null);
  let maximum=0;
  sorted.forEach(({p,index},i)=>{
    maximum=Math.max(maximum,Math.min(1,p*(sorted.length-i)));
    result[index]=maximum;
  });
  return result;
}

function randomGenerator(seed) {
  return () => {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/2**32;
  };
}

export function compareContexts(a,b,trials=25000) {
  const modeStats=modes.map(mode=>{
    const ah=a.modes[mode],bh=b.modes[mode];
    const n=sum(ah),m=sum(bh),total=faceSum(ah)+faceSum(bh);
    const values=[];
    for(let i=0;i<20;i++) for(let k=0;k<ah[i]+bh[i];k++) values.push(i+1);
    return {n,m,total,values,swaps:new Uint32Array(Math.min(n,m))};
  });
  const observed=sum(modes.map(mode=>faceSum(a.modes[mode])));
  const center=sum(modeStats.map(({n,m,total})=>n+m ? n*total/(n+m) : 0));
  if(!modeStats.some(({n,m})=>n&&m)) return null;
  const random=randomGenerator(0x8a0d1ce);
  let extreme=0;
  for(let t=0;t<trials;t++){
    let rolled=0;
    for(const {n,m,total,values,swaps} of modeStats){
      const invert=m<n;
      let drawn=0;
      for(let j=0;j<swaps.length;j++){
        const swap=j+Math.floor(random()*(values.length-j));
        swaps[j]=swap;
        [values[j],values[swap]]=[values[swap],values[j]];
        drawn+=values[j];
      }
      for(let j=swaps.length-1;j>=0;j--){
        const swap=swaps[j];
        [values[j],values[swap]]=[values[swap],values[j]];
      }
      rolled+=invert ? total-drawn : drawn;
    }
    if(Math.abs(rolled-center)+1e-9>=Math.abs(observed-center)) extreme++;
  }
  return (extreme+1)/(trials+1);
}

export function demoScoreboard() {
  const random=randomGenerator(8133027);
  const roll=sides=>1+Math.floor(random()*sides);
  const players=['Bram Stonehand','Mira Vale','Rowan Grey'].map((name,i)=>{
    const p=player(name);
    for(const [sides,n] of [[4,20+i*7],[6,38+i*7],[8,24+i*8],[10,17+i*2],[12,6+i],[100,i]]) {
      if(n) {
        p.dice[sides]=aggregate();
        for(let j=0;j<n;j++) add(p.dice[sides],roll(sides));
      }
    }
    p.dice[20]=aggregate();
    for(const [key,n] of [['attack',74-i*6],['save',16+i*3],['check',87+i*6],['initiative',9+i]]) {
      for(let j=0;j<n;j++){
        const first=roll(20);
        const mode=j%11===0 ? 'disadvantage' : j%(8-i*2)===0 ? 'advantage' : 'normal';
        const faces=mode==='normal'?[first]:[first,roll(20)];
        for(const face of faces){
          add(p.dice[20],face); add(p.contexts[key].raw,face); p.d20[face-1]++;
        }
        const used=mode==='advantage'?Math.max(...faces):Math.min(...faces);
        const bonus=(1+i+(j%5))* (key==='attack'?2:1);
        add(p.contexts[key].bonus,bonus);
        if(used<=10) add(p.contexts[key].lowBonus,bonus);
        const day=`2026-10-${String(1+Math.floor(j/7)).padStart(2,'0')}`;
        for(const face of faces) add(p.days[day]??=aggregate(),face);
        p.contexts[key].modes[mode][used-1]++;
      }
    }
    return p;
  });
  return {version:1,players};
}
