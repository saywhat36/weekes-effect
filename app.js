import {contexts, parseArchive, readSnapshot, standardDice, summarizeContext} from './dice.js';

const id=name=>document.getElementById(name);
const colors=['#be9afa','#d0ed83','#ffb88c','#96dff3','#f097c1','#b8b0ff'];
const color=i=>colors[i%colors.length];
const number=new Intl.NumberFormat('en-GB');
const average=new Intl.NumberFormat('en-GB',{minimumFractionDigits:2,maximumFractionDigits:2});
const format=value=>average.format(value);
const fmtP=p=>p==null?'—':p<0.001?'< 0.001':p.toFixed(3);
const escape=value=>String(value).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const storageKey='weekes-scoreboard-v1';
const state={data:null,tab:'all',metric:'kept',revision:0,stats:null};
const testWorker=new Worker(new URL('./stats-worker.js',import.meta.url),{type:'module'});

function swatch(i) {
  return `<span class="swatch" style="--series:${color(i)}" aria-hidden="true"></span>`;
}

function averageCell(bucket, fair=null) {
  if(!bucket?.n) return '—';
  const mean=bucket.total/bucket.n;
  const extra=fair===null?'': `<br><small>Fair ${format(fair)}</small>`;
  return `${format(mean)} <small>(${number.format(bucket.n)})</small>${extra}`;
}

function table(columns,rows) {
  return `<table><thead><tr>${columns.map(label=>`<th scope="col">${escape(label)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(([label,...cells])=>`<tr><th scope="row">${escape(label)}</th>${cells.map(cell=>`<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

function renderDice() {
  const {players}=state.data;
  id('legend').innerHTML=players.map((player,i)=>`<span class="legend-item">${swatch(i)}${escape(player.name)}</span>`).join('');
  const sides=[...new Set(players.flatMap(player=>Object.keys(player.dice).map(Number)))].sort((a,b)=>a-b);
  const typical=sides.filter(size=>size<=20&&standardDice.includes(size));
  const sizes=typical.length?typical:sides.filter(size=>size>0&&size<=20);
  if(!sizes.length) id('chart').innerHTML='<p class="chart-note">Open the table for this archive’s dice.</p>';
  else {
    const axis=[20,15,10,5,0];
    const groups=sizes.map(size=>`<div class="group">${players.map((player,i)=>{
      const die=player.dice[size];
      if(!die?.n) return '<span class="bar" style="--height:0"></span>';
      const mean=die.total/die.n;
      const label=escape(`${player.name} · D${size} · ${format(mean)} (${die.n} dice)`);
      return `<span class="bar" title="${label}" style="--height:${mean*5}%;--series:${color(i)}"></span>`;
    }).join('')}</div>`).join('');
    id('chart').innerHTML=`<div class="plot-scroll"><div class="plot" role="img" aria-label="Grouped bar chart of party averages by die. Exact values and counts are in the table below." style="--groups:${sizes.length}">
      <div class="axis" aria-hidden="true">${axis.map(tick=>`<span>${tick}</span>`).join('')}</div>
      <div class="plot-body" aria-hidden="true">${groups}</div>
      <div class="x-labels" aria-hidden="true">${sizes.map(size=>`<span>D${size}</span>`).join('')}</div>
    </div></div>`;
  }
  id('dice-table').innerHTML=table(['Die','Fair mean',...players.map(player=>player.name)],
    sides.map(size=>[`D${number.format(size)}`,size>0?format((size+1)/2):'—',
      ...players.map(player=>averageCell(player.dice[size]))]));
}

function renderScorecards() {
  const {players}=state.data;
  const all=state.tab==='all';
  const raw=all||state.metric==='raw';
  id('metric-wrap').hidden=all;
  id('basis').innerHTML=raw?'Fair D20 mean <strong>10.50</strong>':'Fair mean accounts for roll mode';
  id('score-subtitle').textContent=raw
    ? 'All D20 faces, including both dice on advantage or disadvantage.'
    : 'Kept D20 face before bonuses. Fair means reflect recorded advantage and disadvantage.';
  id('tabs').querySelectorAll('button').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.tab===state.tab)));
  id('cards').innerHTML=players.map((player,i)=>{
    const bucket=all?player.dice[20] : raw ? player.contexts[state.tab].raw : summarizeContext(player.contexts[state.tab]);
    const n=bucket?.n??0;
    const mean=n?bucket.total/n:null;
    const fair=raw?10.5:bucket.fair;
    const delta=n?mean-fair:null;
    const gap=delta==null?'':`<p class="score-fair">${delta>=0?'+':'−'}${format(Math.abs(delta))} vs fair${raw?'':` (${format(fair)})`}</p>`;
    return `<article class="score" style="--series:${color(i)}">
      <h3 class="score-name">${swatch(i)}${escape(player.name)}</h3>
      <p class="score-value">${mean==null?'—':format(mean)}</p>
      <p class="score-meta">${number.format(n)} ${raw?(n===1?'face':'faces'):(n===1?'roll':'rolls')}</p>${gap}
    </article>`;
  }).join('');
}

function renderD20Totals() {
  const {players}=state.data;
  const mode=id('totals-mode').value;
  const histograms=players.map(player=>player.d20Totals?.[mode]??{});
  const observed=[...new Set(histograms.flatMap(histogram=>Object.keys(histogram).map(Number)))].sort((a,b)=>a-b);
  id('totals-mode-label').hidden=!players.some(player=>player.d20Totals);
  id('totals-details').hidden=!observed.length;
  id('totals-legend').innerHTML='';
  id('totals-note').textContent='';
  if(!observed.length) {
    id('totals-chart').innerHTML='<p class="chart-note">'+(players.some(player=>player.d20Totals)
      ?'No D20 totals could be identified for this view.'
      :'Reimport the Roll20 HTML to add D20 totals to this saved scoreboard.')+'</p>';
    return;
  }

  const low=observed[0], high=observed.at(-1);
  const values=observed.every(Number.isSafeInteger) && high-low<=42
    ? Array.from({length:high-low+1},(_,i)=>low+i) : observed;
  const maxCount=histograms.reduce((top,histogram)=>Math.max(top,...Object.values(histogram)),1);
  const step=maxCount>20?Math.ceil(maxCount/20)*5:Math.ceil(maxCount/4);
  const axis=Array.from({length:5},(_,i)=>(4-i)*step);
  const groups=values.map(total=>`<div class="group">${histograms.map((histogram,i)=>{
    const count=histogram[total]??0;
    const label=escape(`${players[i].name} · Total ${total} · ${count} ${count===1?'roll':'rolls'}`);
    return `<span class="bar" title="${label}" style="--height:${count/axis[0]*100}%;--series:${color(i)}"></span>`;
  }).join('')}</div>`).join('');
  id('totals-chart').innerHTML=`<p class="chart-note">Roll count</p>
    <div class="plot-scroll"><div class="plot totals-plot" role="img"
      aria-label="Grouped bar chart of D20 totals after modifiers. Counts for each total are in the table below."
      style="--groups:${values.length};--bin-width:${Math.max(29,players.length*9)}px">
      <div class="axis" aria-hidden="true">${axis.map(tick=>`<span>${number.format(tick)}</span>`).join('')}</div>
      <div class="plot-body" aria-hidden="true">${groups}</div>
      <div class="x-labels" aria-hidden="true">${values.map(total=>`<span>${number.format(total)}</span>`).join('')}</div>
      <p class="chart-note totals-axis-name" aria-hidden="true">Roll total after modifiers</p>
    </div></div>`;
  id('totals-legend').innerHTML=players.map((player,i)=>{
    const entries=Object.entries(histograms[i]);
    const count=entries.reduce((n,[,frequency])=>n+frequency,0);
    const total=entries.reduce((s,[value,frequency])=>s+Number(value)*frequency,0);
    const caption=count?`${format(total/count)} avg · ${number.format(count)} rolls`:'No totals';
    return `<span class="legend-item">${swatch(i)}<span>${escape(player.name)} <small>${caption}</small></span></span>`;
  }).join('');
  id('totals-table').innerHTML=table(['Roll total',...players.map(player=>player.name)],
    observed.map(total=>[number.format(total),...histograms.map(histogram=>number.format(histogram[total]??0))]));

  const missing=players.reduce((count,player)=>{
    const known=Object.values(player.d20Totals?.every??{}).reduce((n,frequency)=>n+frequency,0);
    return count+(player.dice[20]?.n??0)-known;
  },0);
  const note=mode==='kept'
    ?'Counts one identifiable kept result per roll, including advantage and disadvantage.'
    :'Counts both dice on advantage and disadvantage when Roll20 records separate totals.';
  id('totals-note').textContent=missing
    ?`${note} ${number.format(missing)} D20 ${missing===1?'face has':'faces have'} no individual total in this archive.`:note;
}

function renderContexts() {
  const {players}=state.data;
  id('contexts-table').innerHTML=table(['Kept D20',...players.map(player=>player.name)],
    contexts.map(([key,label])=>[label,...players.map(player=>{
      const kept=summarizeContext(player.contexts[key]);
      return averageCell(kept,kept.fair);
    })]));
}

function renderBonusAndDays() {
  const {players}=state.data;
  const names=players.map(player=>player.name);
  const duringRoll=(tally)=>tally.n
    ? `${tally.total>=0?'+':''}${format(tally.total/tally.n)} <small>(${number.format(tally.n)})</small>` : '—';
  const bonusRows=contexts.slice(0,3).flatMap(([key,label])=>[
    [label,...players.map(player=>duringRoll(player.contexts[key].bonus))],
    [label+' · D20 1–10',...players.map(player=>duringRoll(player.contexts[key].lowBonus))]
  ]);
  id('bonus-table').innerHTML=table(['Mean bonus',...names],bonusRows);

  const dateLabel=day=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(day+'T00:00:00Z'));
  id('day-cards').innerHTML=players.map((player,i)=>{
    const days=Object.entries(player.days).filter(([,roll])=>roll.n).sort((a,b)=>a[1].total/a[1].n-b[1].total/b[1].n);
    const above=days.filter(([,roll])=>roll.total/roll.n>10.5).length;
    const summary=(label,[day,roll])=>`<p class="score-meta">${label} <strong>${format(roll.total/roll.n)}</strong>
      · ${dateLabel(day)} (${number.format(roll.n)} dice)</p>`;
    const content=days.length?`<p class="score-value">${above} / ${days.length}</p><p class="score-meta">dates above 10.50</p>
      ${summary('Best',days.at(-1))}${summary('Worst',days[0])}`:'<p class="score-meta">No dated D20 rolls.</p>';
    return `<article class="score" style="--series:${color(i)}"><h3 class="score-name">${swatch(i)}${escape(player.name)}</h3>${content}</article>`;
  }).join('');
  const days=[...new Set(players.flatMap(player=>Object.keys(player.days)))].sort().reverse();
  id('day-table').innerHTML=days.length
    ?table(['Date',...names],days.map(day=>[dateLabel(day),...players.map(player=>averageCell(player.days[day]))]))
    :'<p>No dated D20 rolls were included in this scoreboard.</p>';
}

function renderTests() {
  const stats=state.stats;
  if(!stats) {
    id('tests').textContent='Calculating comparisons…';
    return;
  }
  const {players}=state.data;
  if(stats.error) {
    id('tests').textContent='Statistical comparisons could not be calculated.';
    return;
  }
  const tested=contexts.slice(0,3);
  const significant=stats.pairs.filter(pair=>pair.adjusted!=null&&pair.adjusted<0.05);
  const adjustedCells=(raw,adjusted)=>`${escape(fmtP(raw))}<br><small>Adjusted ${escape(fmtP(adjusted))}</small>`;
  const fairRows=tested.map(([,label],i)=>[label,...stats.againstFair.map(val=>adjustedCells(val.raw[i],val.adjusted[i]))]);
  const pairRows=stats.pairs.map(pair=>[
    `${tested.find(([key])=>key===pair.key)[1]} · ${players[pair.a].name} / ${players[pair.b].name}`,
    escape(fmtP(pair.p)),escape(fmtP(pair.adjusted))
  ]);
  id('tests').innerHTML=`<p>Tests for lower-than-fair averages</p>${table(['Roll',...players.map(player=>player.name)],fairRows)}
    <p>${pairRows.length?(significant.length?`${significant.length} player comparison${significant.length===1?' was':'s were'} significant after correction.`:
    'No player comparison reached the 0.05 threshold after correction.'):
    'Pairwise tests are available for up to six players.'}</p>
    ${pairRows.length?table(['Player comparison','Raw p','Adjusted p'],pairRows):''}`;
}

function setData(data) {
  state.data=data;
  state.stats=null;
  state.revision++;
  const loaded=Boolean(data);
  id('source').dataset.state=loaded?'local':'empty';
  id('source').textContent=loaded
    ? number.format(data.players.length)+' player'+(data.players.length===1?'':'s')+' · Imported on this device'
    : 'No archive loaded yet';
  id('results').hidden=!loaded;
  id('report-nav').hidden=!loaded;
  id('import-guide').hidden=loaded;
  id('export').hidden=!loaded;
  if(!loaded) {
    state.tab='all';
    state.metric='kept';
    id('metric').value='kept';
    id('totals-mode').value='kept';
    return;
  }
  renderDice();
  renderScorecards();
  renderD20Totals();
  renderContexts();
  renderBonusAndDays();
  renderTests();
  testWorker.postMessage({players:data.players,request:state.revision});
}

testWorker.onmessage=event=>{
  if(!state.data||event.data.request!==state.revision) return;
  state.stats=event.data;
  renderTests();
};
testWorker.onerror=()=>{
  if(!state.data) return;
  state.stats={error:true};
  renderTests();
};

function status(message,isError=false) {
  const notice=id('notice');
  notice.textContent=message;
  notice.dataset.error=String(isError);
  notice.hidden=false;
}

async function importFile(file) {
  if(!file) return;
  id('choose').disabled=true;
  status('Reading your archive…');
  try {
    const text=await file.text();
    const isSnapshot=/\.json$/i.test(file.name);
    const data=isSnapshot?readSnapshot(JSON.parse(text)):readSnapshot(parseArchive(text));
    setData(data);
    try { localStorage.setItem(storageKey,JSON.stringify(data)); } catch { /* Local persistence is optional. */ }
    status(`Imported ${number.format(data.players.length)} player${data.players.length===1?'':'s'}. Charts are up to date.`);
  } catch (error) {
    status(error instanceof SyntaxError?'This scoreboard file is not valid JSON.':error.message,true);
  } finally {
    id('choose').disabled=false;
    id('file').value='';
  }
}

id('choose').addEventListener('click',()=>id('file').click());
id('file').addEventListener('change',event=>importFile(event.target.files[0]));
id('dropzone').addEventListener('dragover',event=>{
  event.preventDefault();
  id('dropzone').classList.add('dragging');
});
id('dropzone').addEventListener('dragleave',()=>{
  id('dropzone').classList.remove('dragging');
});
id('dropzone').addEventListener('drop',event=>{
  event.preventDefault();
  id('dropzone').classList.remove('dragging');
  if(!id('choose').disabled) importFile(event.dataTransfer.files[0]);
});

id('tabs').addEventListener('click',event=>{
  const button=event.target.closest('button[data-tab]');
  if(button) {
    state.tab=button.dataset.tab;
    renderScorecards();
  }
});
id('metric').addEventListener('change',event=>{
  state.metric=event.target.value;
  renderScorecards();
});

id('totals-mode').addEventListener('change',renderD20Totals);

id('export').addEventListener('click',()=>{
  const blob=new Blob([JSON.stringify(state.data,null,2)+'\n'],{type:'application/json'});
  const link=document.createElement('a');
  link.href=URL.createObjectURL(blob);
  link.download='stats.json';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
});

id('clear').addEventListener('click',()=>{
  try { localStorage.removeItem(storageKey); } catch { /* Storage can be unavailable. */ }
  setData(null);
  status('Local scoreboard cleared.');
});

function loadLocal() {
  try {
    const value=localStorage.getItem(storageKey);
    return value?readSnapshot(JSON.parse(value)):null;
  } catch {
    return null;
  }
}

setData(loadLocal());
