import {fairJourneys, displayTime, localDay, lookup, nextURL, plan, shift} from './model.mjs';

const $=id=>document.getElementById(id);
function element(tag,text='',cls=''){
  const node=document.createElement(tag);
  node.textContent=text;
  if(cls) node.className=cls;
  return node;
}
function duration(seconds) {
  const mins=Math.floor(seconds/60), sec=seconds%60;
  return (sec && !mins?'':mins+' min')+(sec?' '+sec+' s':'');
}
let data,config,status,result,inputs,selected,ranking;
const stopName=id=>data.stops[id][0];
const stopExists=id=>Object.hasOwn(data.stops,id);
const clock=sec=>displayTime(sec).replace(/^(\d\d:\d\d):00$/,'$1')+(localDay(sec)!==inputs.date?' (+1 day)':'');
const announce=(text,error=false)=>{
  $('status').textContent=text;
  $('status').classList.toggle('error',error);
};

function stopHint(field){
  const id=$(field).value.trim();
  const matches=lookup(data,id);
  const exact=stopExists(id);
  $(field+'Name').textContent=exact?stopName(id):id?(matches.length?matches.length+' matches · choose one stop':'No matching stop'):'Type a street or stop number';
  $(field+'list').replaceChildren(...matches.slice(0,30).map(stop=>new Option(stopName(stop),stop)));
  return exact?id:matches.length===1?matches[0]:'';
}

function journey(item,side){
  const panel=element('div','','traveller');
  const title=element('h3');
  title.append(element('span',side,'dot '+side.toLowerCase()),'Arrive '+clock(item.time));
  panel.append(title,element('p','Start at '+stopName(item.origin)+'.'));
  let ready=result.start;
  for(const leg of item.legs){
    const segment=element('div','','leg');
    const wait=leg.depart-ready-leg.walk*60;
    if(leg.walk) segment.append(element('p','Walk about '+leg.walk+' min to '+stopName(leg.from)+'.'));
    if(wait>0) segment.append(element('p','Wait '+duration(wait)+' before boarding.'));
    const ferry=data.routes[leg.route][2]===4;
    const name=ferry?data.routes[leg.route][1]:'Bus '+(data.routes[leg.route][0]||leg.route);
    segment.append(element('p',(leg.estimateFrom?'≈ ':'')+clock(leg.depart)+' · '+name,'route'),
      element('p',leg.sign || data.routes[leg.route][1]),
      element('p',(leg.estimateTo?'≈ ':'')+clock(leg.arrive)+' · Get off at '+stopName(leg.to)+'.'));
    const link=element('a','Departures at '+leg.from+' in Halifax Next →');
    link.href=nextURL(leg.from,leg.day,leg.route);
    segment.append(link,element('small','Trip '+leg.trip+' · Service date '+leg.day));
    panel.append(segment);
    ready=leg.arrive;
  }
  if(item.walk) panel.append(element('p','Walk about '+item.walk+' min to the meeting place.'));
  else if(!item.legs.length) panel.append(element('p','Already at the meeting stop.'));
  return panel;
}

function show(row,focus=false){
  selected=row.place.id;
  const index=ranking.rows.indexOf(row);
  const first=result.rows[0];
  const fair=inputs.sort==='fair';
  $('rank').textContent=index===0?'Earliest meeting':fair && row===ranking.best?'Smallest wait':'Option '+(index+1)+' of '+ranking.rows.length;
  $('tradeoff').hidden=!fair;
  const change=seconds=>seconds===0?'unchanged':duration(Math.abs(seconds))+(seconds<0?' shorter':' longer');
  $('tradeoff').textContent=index===0
    ? (ranking.best===first?'This is also the smallest wait within your limit.':'Earliest meeting. Compare '+ranking.best.place.name+' for a shorter wait.')
    : 'Compared with '+first.place.name+' at '+clock(first.meet)+', meet '+(row.meet===first.meet?'at the same time':duration(row.meet-first.meet)+' later')+'. A · '+change(row.x.time-first.x.time)+'   B · '+change(row.y.time-first.y.time)+'.';
  $('destination').textContent=row.place.name;
  $('area').textContent=row.place.area+' · '+inputs.date;
  $('when').textContent=clock(row.meet);
  $('wait').textContent=row.gap?(row.x.time<row.y.time?'A':'B')+' waits '+duration(row.gap):'Arrive together';
  $('chart').replaceChildren();
  for(const [person,trip] of [['A',row.x],['B',row.y]]){
    const bar=element('div','','bar'),track=element('div','','track'),fill=element('div','','fill '+person.toLowerCase());
    fill.style.width=100*(trip.time-result.start)/Math.max(1,row.meet-result.start)+'%';
    track.append(fill);
    bar.append(element('span',person,'dot '+person.toLowerCase()),track,element('strong',duration(trip.time-result.start)));
    $('chart').append(bar);
  }
  $('trips').replaceChildren(journey(row.x,'A'),journey(row.y,'B'));
  $('list').querySelectorAll('button').forEach((button,i)=>button.setAttribute('aria-pressed',String(i===index)));
  $('area').setAttribute('aria-live','polite');
  $('shared').textContent='';
  $('fallback').hidden=true;
  if(focus && window.matchMedia('(max-width:1000px)').matches) $('results').scrollIntoView({block:'start'});
}

function compare(place='',example=false){
  $('results').hidden=true;
  const a=stopHint('a'), b=stopHint('b'), extra=stopHint('extra');
  if(!a || !b || ($('extra').value.trim()&&!extra)){
    announce('Select one stop for each field or enter its exact number.',true);
    return;
  }
  for(const [key,id] of Object.entries({a,b,extra})){ $(key).value=id; stopHint(key); }
  inputs={a,b,extra,date:$('date').value,time:$('time').value,changes:$('changes').checked};
  try{ result=plan(data,config,inputs); }
  catch(e){announce(e.message,true);return}
  const {rows,count,reachable}=result;
  const now=localDay(Date.now()/1000);
  const prefix=(now<data.start||now>data.through?'Today is outside this saved timetable. ':'')+(example?'Example · ':'');
  if(!rows.length){
    announce(prefix+'No shared place within '+config.horizonMinutes+' minutes. A can reach '+reachable[0]+' and B can reach '+reachable[1]+'. Try another departure, the opposite direction or allow a transfer.',true);
    return;
  }
  const fair=$('sort').value==='fair';
  inputs.sort=$('sort').value;
  inputs.delay=Number($('delay').value);
  $('delayLabel').hidden=$('delay').hidden=!fair;
  ranking=fair?fairJourneys(rows,inputs.delay):{rows,best:rows[0]};
  const picked=ranking.rows.find(r=>r.place.id===place);
  $('rule').textContent=fair
    ? ranking.rows.length+' of '+rows.length+' shared places within the limit. Earliest pinned, others by shortest wait.'
    : 'Shortest time until both arrive, then lowest combined travel time.';
  const extraMissing=extra&&!rows.some(r=>r.place.id==='stop-'+extra);
  announce(prefix+rows.length+' of '+count+' places reachable from both stops within '+config.horizonMinutes+' min of '+inputs.time+' · Scheduled trips and estimated walks.'+
    (extraMissing?' Your extra stop is outside the shared results.':'')+(place&&!picked?' The linked place is unavailable within these settings.':''));
  $('list').replaceChildren(...ranking.rows.map(row=>{
    const button=element('button'),first=element('span','','row');
    first.append(element('span',row.place.name),element('strong',clock(row.meet)));
    button.append(first,element('small','A · '+duration(row.x.time-result.start)+'    B · '+duration(row.y.time-result.start)));
    if(fair){
      if(row===rows[0]) button.className='pinned';
      const badge=row===rows[0]?'Earliest · ':row===ranking.best?'Smallest wait · ':'';
      button.append(element('small',badge+(row.gap?duration(row.gap)+' wait':'Arrive together')));
    }
    button.onclick=()=>show(row,true);
    return button;
  }));
  $('results').hidden=false;
  show(picked||ranking.best);
  const list=$('list');
  list.scrollTop=0;
  const active=list.querySelector('[aria-pressed=true]');
  if(active.getBoundingClientRect().bottom>list.getBoundingClientRect().bottom){
    list.scrollTop=active.offsetTop-list.firstChild.offsetTop-(fair?list.firstChild.offsetHeight:0);
  }
}

function choose(s,example){
  for(const key of ['a','b','date','time','extra']) $(key).value=s[key]||'';
  $('custom').open=Boolean(s.extra);
  $('changes').checked=s.changes!==false;
  compare(s.place,example);
}

async function share(){
  const url=new URL(location.href);
  url.search='';
  url.hash=new URLSearchParams({...inputs,place:selected});
  try{
    await navigator.clipboard.writeText(url.href);
    $('shared').textContent='Plan link copied.';
  }catch{
    $('fallback').hidden=false;
    $('fallback').value=url.href;
    $('fallback').select();
    $('shared').textContent='Copy the selected link below.';
  }
}

async function start(){
  const read=async path=>{
    const response=await fetch(path,{credentials:'omit',cache:'no-cache'});
    if(!response.ok) throw Error('Could not load schedule');
    return response.json();
  };
  [config,status]=await Promise.all([read('./config.json'),read('./status.json')]);
  data=await read('./schedule.json?v='+encodeURIComponent(status.sha256));
  if(data.schema!==1||status.sha256!==data.sha256) throw Error('Inconsistent schedule');
  $('coverage').textContent='Halifax Transit edition '+data.edition+' · '+data.start+' to '+data.through+' · '+
    status.stops.toLocaleString('en-CA')+' stops, '+status.routes+' routes, '+status.trips.toLocaleString('en-CA')+' trips. Download checked '+status.retrieved.replace('T',' ').replace('Z',' UTC')+'.';
  $('limits').textContent='For each person we take the earliest arrival at each place within '+config.horizonMinutes+' minutes. If transfers are enabled, one change is allowed with at least '+config.changeMinutes+' minutes between trips, plus any walk. For the pair we minimize the later arrival. Ties favour less combined travel. The bars compare time from departure readiness to arrival, with the longer trip filling the track.';
  $('walks').textContent='Estimated connections · 4 minutes between bays at a shared GTFS station. '+config.walkGroups.map(g=>g.minutes+' minutes between '+g.stops.join(' / ')).join('. ')+'.';
  $('date').min=data.start;
  $('date').max=data.through;
  let day=localDay(Date.now()/1000);
  if(day<data.start || day>data.through) day=data.start;
  const examples=config.examples.filter(s=>stopExists(s.a)&&stopExists(s.b));
  for(const item of examples){
    const button=element('button',item.label);
    button.type='button';
    button.onclick=()=>{
      let d=day;
      if(item.weekday) while([0,6].includes(new Date(d+'T12:00Z').getUTCDay())) d=shift(d,shift(day,2)>data.through?-1:1);
      choose({...item,date:d},true);
    };
    $('examples').append(button);
  }
  const defaults=examples[0]||{a:Object.keys(data.stops)[0],b:Object.keys(data.stops)[1],time:'12:00'};
  for(const key of ['a','b','extra']) $(key).addEventListener('input',()=>stopHint(key));
  $('planner').addEventListener('input',()=>{
    $('results').hidden=true;
    announce('Press Compare to update these journeys.');
  });
  $('planner').onsubmit=e=>{e.preventDefault();compare()};
  const delays=(config.delayOptions||[0,5,10,15]).filter(v=>Number.isSafeInteger(v)&&v>=0&&v<=config.horizonMinutes);
  if(!delays.length) delays.push(0);
  $('delay').replaceChildren(...delays.map(v=>new Option(v+' min later',v)));
  $('sort').onchange=$('delay').onchange=()=>compare();
  $('share').onclick=share;
  $('print').onclick=()=>window.print();
  $('planner').hidden=false;
  const readPlan=()=>{
    // Ordinary in-page jumps must not replace the current stop choices.
    const fragment=location.hash.includes('=');
    if(!fragment && location.hash && inputs) return;
    const query=new URLSearchParams(fragment?location.hash.slice(1):location.search);
    $('sort').value=query.get('sort')==='fair'?'fair':'time';
    const limit=delays.find(n=>String(n)===query.get('delay'));
    $('delay').value=limit??(delays.includes(config.defaultDelay)?config.defaultDelay:delays[0]);
    const a=query.get('a')||query.get('stop')||defaults.a;
    choose({a,b:query.get('b')||(defaults.b===a?defaults.a:defaults.b),date:query.get('date')||day,
      extra:query.get('extra'),place:query.get('place'),time:query.get('time')||defaults.time,changes:query.get('changes')!=='false'},!query.size);
  };
  readPlan();
  window.addEventListener('hashchange',readPlan);
}
start().catch(()=>announce('The saved schedule could not be loaded. Refresh to try again or check Halifax Transit below.',true));
