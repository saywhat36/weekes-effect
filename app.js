import {contexts, parseArchive, readSnapshot, standardDice, summarizeContext} from './dice.js?v=2';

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
const testWorker=new Worker(new URL('./stats-worker.js?v=2',import.meta.url),{type:'module'});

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

function averagePanels(panels, floor, unit) {
  const {players}=state.data;
  const values=panels.flatMap(panel=>panel.values).filter(value=>value!==null);
  const lower=Math.min(0,Math.floor(Math.min(...values)/unit)*unit);
  const upper=Math.max(floor,Math.ceil(Math.max(...values)/unit)*unit);
  const scale=value=>(value-lower)/(upper-lower)*100;
  const ticks=Array.from({length:5},(_,i)=>number.format(lower+i*(upper-lower)/4));
  return panels.map(({title,values})=>`<figure class="average-panel">
    <figcaption>${title}</figcaption>
    <ul class="average-rows">${values.map((mean,i)=>{
      const bar=mean===null?'':`<span class="average-bar" style="--start:${scale(Math.min(0,mean))}%;--width:${Math.abs(scale(mean)-scale(0))}%;--series:${color(i)}"></span>`;
      return `<li><div class="average-label"><span>${escape(players[i].name)}</span>
        <strong>${mean===null?'—':format(mean)}</strong></div>
        <div class="average-track" aria-hidden="true" style="--zero:${scale(0)}%">${bar}</div></li>`;
    }).join('')}</ul>
    <div class="average-scale" aria-hidden="true">${ticks.map(tick=>`<span>${tick}</span>`).join('')}</div>
  </figure>`).join('');
}

function renderD20Averages() {
  const {players}=state.data;
  const mode=id('totals-mode').value;
  const rows=players.map((player,i)=>({player,i,rolls:player.d20Comparison[mode]}));
  const hasData=rows.some(({rolls})=>rolls?.n);
  const requiresImport=rows.some(({player,rolls})=>!rolls&&player.dice[20]?.n);
  id('totals-mode-label').hidden=!players.some(player=>Object.values(player.d20Comparison).some(Boolean));
  id('totals-note').textContent='';
  if(!hasData) {
    id('totals-chart').innerHTML='<p class="chart-note">'+(requiresImport
      ?'Reimport the Roll20 HTML to calculate these averages.'
      :'No D20 rolls with a recorded total were found for this view.')+'</p>';
    return;
  }

  id('totals-chart').innerHTML=averagePanels(
    [['D20 without modifiers','faceTotal'],['D20 with modifiers','modifiedTotal']].map(([title,key])=>({
      title,values:rows.map(({rolls})=>rolls?.n?rolls[key]/rolls.n:null),
    })),20,5);

  const counts=rows.filter(({rolls})=>rolls?.n).map(({player,rolls})=>`${player.name} ${number.format(rolls.n)}`);
  const omitted=players.reduce((n,player)=>n+(player.dice[20]?.n??0)-(player.d20Comparison.every?.n??0),0);
  const missingNote=omitted?` ${number.format(omitted)} D20 ${omitted===1?'face has':'faces have'} no individual total in this archive.`:'';
  const importNote=requiresImport?' Reimport the Roll20 HTML to fill in missing averages.':'';
  id('totals-note').textContent=`Roll counts for both charts · ${counts.join(' · ')}.${missingNote}${importNote}`;
}

function renderContexts() {
  const {players}=state.data;
  id('contexts-table').innerHTML=table(['Kept D20',...players.map(player=>player.name)],
    contexts.map(([key,label])=>[label,...players.map(player=>{
      const kept=summarizeContext(player.contexts[key]);
      return averageCell(kept,kept.fair);
    })]));
}

function renderBonuses() {
  const {players}=state.data;
  const names=players.map(player=>player.name);
  const duringRoll=(tally)=>tally.n
    ? `${tally.total>=0?'+':''}${format(tally.total/tally.n)} <small>(${number.format(tally.n)})</small>` : '—';
  const bonusRows=contexts.slice(0,3).flatMap(([key,label])=>[
    [label,...players.map(player=>duringRoll(player.contexts[key].bonus))],
    [label+' · D20 1–10',...players.map(player=>duringRoll(player.contexts[key].lowBonus))]
  ]);
  id('bonus-table').innerHTML=table(['Mean bonus',...names],bonusRows);
  const field=id('bonus-mode').value;
  const panels=contexts.slice(0,3).map(([key,title])=>({
    title, values:players.map(player=>{
      const {n,total}=player.contexts[key][field];
      return n?total/n:null;
    }),
  }));
  id('bonus-chart').innerHTML=panels.some(panel=>panel.values.some(value=>value!==null))
    ?averagePanels(panels,4,1):'<p class="chart-note">No sheet bonuses recorded for these rolls.</p>';
}

const dateLabel=day=>longDate.format(new Date(day+'T00:00:00Z'));
const longDate=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const shortDate=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});

function renderDays() {
  const {players}=state.data;
  const names=players.map(player=>player.name);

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
  id('day-cards').hidden=!days.length;
  id('day-plot').hidden=!days.length;
  id('day-legend').hidden=!days.length;
  id('day-no-data').hidden=Boolean(days.length);
  id('day-legend').innerHTML=players.map((player,i)=>`<span class="legend-item">${swatch(i)}${escape(player.name)}</span>`).join('')+
    '<span class="legend-item"><span class="fair-line"></span>Fair D20 mean 10.50</span>';
  drawDayTrend();
}

function drawDayTrend() {
  const canvas=id('day-trend');
  const width=canvas.clientWidth, height=canvas.clientHeight;
  if(!state.data||!width||!height) return;
  const ratio=window.devicePixelRatio||1;
  canvas.width=Math.round(width*ratio);
  canvas.height=Math.round(height*ratio);
  const ctx=canvas.getContext('2d');
  ctx.scale(ratio,ratio);

  const series=state.data.players.map(player=>Object.entries(player.days)
    .filter(([,roll])=>roll.n).map(([day,roll])=>[Date.parse(day+'T00:00:00Z'),roll.total/roll.n])
    .filter(([day])=>Number.isFinite(day)).sort((a,b)=>a[0]-b[0]));
  const points=series.flat();
  if(!points.length) return;
  const first=Math.min(...points.map(([day])=>day)), last=Math.max(...points.map(([day])=>day));
  const x0=35,x1=width-13,y0=13,y1=height-28;
  const meanValues=points.map(([,mean])=>mean);
  const low=Math.max(0,Math.floor((Math.min(10.5,...meanValues)-1)/2)*2);
  const high=Math.min(20,Math.ceil((Math.max(10.5,...meanValues)+1)/2)*2);
  const x=day=>first===last?(x0+x1)/2:x0+(day-first)/(last-first)*(x1-x0);
  const y=mean=>y1-(mean-low)/(high-low)*(y1-y0);
  const css=getComputedStyle(canvas);
  const chartColor=token=>css.getPropertyValue(token).trim();
  function rule(xa,ya,xb,yb) {
    ctx.beginPath();
    ctx.moveTo(xa,ya);
    ctx.lineTo(xb,yb);
    ctx.stroke();
  }
  ctx.font='12px system-ui';
  ctx.fillStyle=chartColor('--muted');
  ctx.strokeStyle=chartColor('--border');
  ctx.textAlign='right';
  ctx.textBaseline='middle';
  for(let i=0;i<=4;i++) {
    const tick=low+(high-low)*i/4;
    ctx.fillText(number.format(tick),x0-8,y(tick));
    rule(x0,y(tick),x1,y(tick));
  }

  ctx.strokeStyle=chartColor('--muted');
  ctx.setLineDash([4,4]);
  rule(x0,y(10.5),x1,y(10.5));
  ctx.setLineDash([]);
  ctx.textBaseline='top';
  const ticks=first===last?1:width<570?3:5;
  for(let i=0;i<ticks;i++) {
    const time=first+(last-first)*i/Math.max(1,ticks-1);
    ctx.textAlign=ticks===1?'center':i===0?'left':i===ticks-1?'right':'center';
    ctx.fillText(shortDate.format(time),x(time),y1+8);
  }
  series.forEach((values,i)=>{
    if(!values.length) return;
    ctx.strokeStyle=color(i);
    ctx.fillStyle=color(i);
    ctx.lineWidth=1.7;
    ctx.setLineDash(i%3===1?[7,3]:i%3===2?[2,3]:[]);
    ctx.beginPath();
    values.forEach(([day,mean],j)=>j?ctx.lineTo(x(day),y(mean)):ctx.moveTo(x(day),y(mean)));
    ctx.stroke();
    ctx.setLineDash([]);
    for(const [day,mean] of values) {
      ctx.beginPath();
      ctx.arc(x(day),y(mean),2.7,0,2*Math.PI);
      ctx.fill();
    }
  });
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
    id('totals-mode').value='every';
    id('bonus-mode').value='bonus';
    return;
  }
  renderDice();
  renderScorecards();
  renderD20Averages();
  renderContexts();
  renderBonuses();
  renderDays();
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

id('totals-mode').addEventListener('change',renderD20Averages);
id('bonus-mode').addEventListener('change',renderBonuses);
new ResizeObserver(drawDayTrend).observe(id('day-trend'));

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
