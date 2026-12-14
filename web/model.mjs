// Absolute seconds keep the previous service day's after-midnight trips on the right civil date.
const zone = 'America/Halifax';
const dayFormat = new Intl.DateTimeFormat('en-CA', {timeZone: zone, year:'numeric', month:'2-digit', day:'2-digit'});
const clock = new Intl.DateTimeFormat('en-GB', {timeZone: zone, hourCycle:'h23', hour:'2-digit', minute:'2-digit', second:'2-digit'});
export const localDay = sec => dayFormat.format(sec * 1000);
export const displayTime = sec => clock.format(sec * 1000);
export const shift = (day, n) => new Date(Date.parse(day+'T12:00Z') + n * 86400000).toISOString().slice(0,10);
export const validDate = day => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) && shift(day,0)===day;

// GTFS uses local noon minus twelve hours, including on daylight-saving transition dates.
export function serviceEpoch(day) {
  const noon = Date.parse(day+'T12:00Z')/1000;
  return noon - Number(displayTime(noon).slice(0,2))*3600;
}

export function departure(day, time) {
  if(!validDate(day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw Error('Choose a valid date and departure time.');
  const [h,m] = time.split(':').map(Number);
  const guess = serviceEpoch(day) + h*3600 + m*60;
  // Use the first occurrence for a repeated autumn hour. Reject the absent spring hour.
  for(const t of [guess-3600,guess,guess+3600]){
    if(localDay(t)===day && displayTime(t).slice(0,5)===time) return t;
  }
  throw Error('This local time is skipped when the clocks change. Choose another hour.');
}

export function active(service, day) {
  const [start,end,days,exceptions] = service;
  if(Object.hasOwn(exceptions,day)) return exceptions[day]===1;
  return day>=start && day<=end && days[new Date(day+'T12:00Z').getUTCDay()]==='1';
}

export function lookup(data, query) {
  const terms = query.toLowerCase().trim().split(/\s+/);
  if(!query.trim()) return [];
  return Object.entries(data.stops).filter(([id,[name]])=>terms.every(t=>(id+' '+name.toLowerCase()).includes(t)))
    .sort(([a],[b])=>Number(b===query)-Number(a===query)).map(([id])=>id);
}

function runsBetween(data, day, start, end) {
  const trips=[];
  for(const delta of [-1,0,1]){
    const d=shift(day,delta);
    if(d<data.start || d>data.through) continue;
    const epoch=serviceEpoch(d);
    const services = new Set(Object.keys(data.services).filter(key=>active(data.services[key],d)));
    for(const [id,route,service,sign,first,pattern] of data.trips){
      if(!services.has(service) || epoch+first>end) continue;
      const calls=data.patterns[pattern];
      if(epoch+first+calls.at(-1)[1]<start) continue;
      trips.push({id,route,sign,day:d,t0:epoch+first,calls});
    }
  }
  return trips;
}

function linksFor(data, config) {
  const groups=new Map();
  for(const [id,[,station]] of Object.entries(data.stops)){
    if(station){
      if(!groups.has(station)) groups.set(station,[]);
      groups.get(station).push(id);
    }
  }
  const links=new Map();
  for(const {minutes,stops} of [...groups.values()].map(stops=>({minutes:4,stops})).concat(config.walkGroups)){
    for(const from of stops){
      if(!links.has(from)) links.set(from,new Map());
      for(const dest of stops) if(dest!==from && Object.hasOwn(data.stops,dest)) links.get(from).set(dest,minutes);
    }
  }
  const places=config.places.map(place=>{
    const walk={...place.walk};
    for(const id of groups.get(place.station)||[]) walk[id]=place.minutes;
    return {...place,walk};
  });
  return {links,places};
}

function setSooner(map,key,item) {
  const old=map.get(key);
  if(!old || item.time<old.time || (item.time===old.time && item.legs.length<old.legs.length)) map.set(key,item);
}

// One round reads only the preceding round. Boarding a new vehicle always consumes one round.
function ride(trips, ready, end) {
  const arrivals=new Map();
  for(const trip of trips){
    let onboard=null;
    for(const [stop,arr,dep,flags] of trip.calls){
      const arrival=trip.t0+arr, depart=trip.t0+dep;
      if(arrival>end) break;
      if(onboard && !(flags&2) && (!arrivals.has(stop)||arrivals.get(stop).time>arrival)){
        const leg={...onboard.leg, to:stop, arrive:arrival, estimateTo:!!(flags&4)};
        arrivals.set(stop,{time:arrival,legs:[...onboard.prev,leg]});
      }
      if(onboard || (flags&1)) continue;
      const from=ready.get(stop);
      if(!from || from.time>depart) continue;
      if(from.legs.at(-1)?.trip===trip.id && from.legs.at(-1).day===trip.day) continue;
      onboard={prev:from.legs,leg:{from:stop, depart, estimateFrom:!!(flags&4), walk:from.walk,
        day:trip.day, trip:trip.id, route:trip.route, sign:trip.sign}};
    }
  }
  return arrivals;
}

function prepare(arrived,links,buffer) {
  const ready=new Map();
  for(const [at,entry] of arrived){
    setSooner(ready,at,{...entry,time:entry.time+buffer,walk:0});
    for(const [next,mins] of links.get(at)||[]){
      setSooner(ready,next,{...entry,time:entry.time+buffer+60*mins,walk:mins});
    }
  }
  return ready;
}

function journeys(origin, start, end, trips, links, places, changes, buffer) {
  const reached = new Map([[origin,{time:start,legs:[]}]]);
  let arrivals=reached;
  for(let round=0;round<=changes;round++){
    const ready=prepare(arrivals,links,round?buffer:0);
    arrivals=ride(trips,ready,end);
    for(const [id,result] of arrivals) setSooner(reached,id,result);
  }
  const answers=new Map();
  for(const p of places){
    for(const [stop,walk] of Object.entries(p.walk)){
      const result=reached.get(stop);
      if(!result) continue;
      const time=result.time+walk*60;
      if(time<=end) setSooner(answers,p.id,{...result,origin,stop,walk,time});
    }
  }
  return answers;
}

export function plan(data, config, {a,b,date,time,changes=true,extra=''}) {
  if(![a,b].every(id=>Object.hasOwn(data.stops,id))) throw Error('Choose two starting stops from the schedule.');
  if(date<data.start || date>data.through) throw Error('Choose a date from '+data.start+' through '+data.through+'.');
  const start=departure(date,time), end=start+config.horizonMinutes*60;
  const {links,places}=linksFor(data,config);
  if(extra){
    if(!Object.hasOwn(data.stops,extra)) throw Error('Choose a valid meeting stop or leave it blank.');
    places.push({id:'stop-'+extra,name:data.stops[extra][0],area:'Your meeting stop',walk:{[extra]:0}});
  }
  const trips=runsBetween(data,date,start,end);
  const [left,right]=[a,b].map(id=>journeys(id,start,end,trips,links,places,+changes,config.changeMinutes*60));
  const rows=[];
  for(const place of places){
    const x=left.get(place.id),y=right.get(place.id);
    if(!x||!y) continue;
    rows.push({place,x,y,meet:Math.max(x.time,y.time),total:x.time+y.time-2*start,gap:Math.abs(x.time-y.time)});
  }
  rows.sort((x,y)=>x.meet-y.meet||x.total-y.total||x.place.name.localeCompare(y.place.name));
  return {rows,start,end,count:places.length,reachable:[left.size,right.size]};
}

// plan() orders by meeting time, total elapsed time, then place name.
// Retain that order for tied gaps. Keep the earliest meeting available as a baseline.
export function fairJourneys(rows, minutes) {
  if (!Number.isSafeInteger(minutes) || minutes < 0) throw Error('Invalid delay');
  if (!rows.length) return {rows: [], best: null};
  const [first,...others]=rows;
  const rest=others.filter(r=>r.meet-first.meet<=minutes*60).sort((a,b)=>a.gap-b.gap);
  return {rows:[first,...rest], best:rest.length && rest[0].gap < first.gap ? rest[0] : first};
}

export function nextURL(stop,day,route){
  const query=new URLSearchParams({stop,date:day});
  if(route) query.set('route',route);
  return 'https://coolcode.ca/halifaxnext/?'+query;
}
