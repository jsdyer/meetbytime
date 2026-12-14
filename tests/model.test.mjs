import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fairJourneys,active,departure,displayTime,lookup,nextURL,plan} from '../web/model.mjs';

const read = name => JSON.parse(fs.readFileSync(new URL('../web/'+name+'.json', import.meta.url)));
const data=read('schedule'), config=read('config'), status=read('status');
const opts={a:'A', b:'B', date:'2026-12-14',time:'12:00'};
function sample(){
  const d={start:'2026-12-01', through:'2026-12-31', stops:{A:['first',''],B:['second',''],C:['candidate',''],D:['added','']},
    patterns:[[['A',0,0,0],['C',300,320,0],['D',640,640,0]],[['B',0,0,0],['D',480,480,0],['C',600,600,0]]],
    trips:[['t1','r','s','',43200,0],['t2','s','s','',43200,1]],
    services:{s:['2026-12-01','2026-12-31','1111111',{}]}};
  const c={walkGroups:[],places:[{id:'c',name:'place c',walk:{C:0}}],changeMinutes:5,horizonMinutes:120};
  return [d,c];
}

test('ranking minimises later arrival and then time sum, with arbitrary extra meeting stops',()=>{
  const [d,c]=sample();
  const one=plan(d,c,{...opts,extra:'D'});
  assert.deepEqual(one.rows.map(r=>r.place.id),['c','stop-D']);
  assert.equal(one.rows[0].x.time-one.start,300); // arrival, not departure
  assert.equal(one.rows[0].gap,300);
  d.patterns[0][2][1]=600;
  assert.equal(plan(d,c,{...opts,extra:'D'}).rows[0].place.id,'c');
  c.places[0].walk.C=2;
  assert.equal(plan(d,c,{...opts,extra:'D'}).rows[0].place.id,'stop-D');
  assert.deepEqual(lookup(d,'added'),['D']);
});
test('boarding and exit restrictions, unreachable stops and coverage',()=>{
  const [d,c]=sample();
  d.patterns[1][0][3]=1;
  assert.equal(plan(d,c,opts).rows.length,0);
  d.patterns[1][0][3]=0;
  d.patterns[0][1][3]=2;
  assert.equal(plan(d,c,opts).rows.length,0);
  assert.throws(()=>plan(d,c,{...opts,date:'2027-01-16'}));
  assert.throws(()=>plan(d,c,{...opts,b:'unknown'}));
});
test('service-date exceptions override weekly rules and DST dates honour civil time',()=>{
  const s=['2026-12-01','2026-12-31','0111110',{'2026-12-25':2,'2026-12-26':1}];
  assert.equal(active(s,'2026-12-25'),false);
  assert.equal(active(s,'2026-12-26'),true);
  assert.equal(active(s,'2026-12-27'),false);
  assert.equal(active(s,'2026-12-28'),true);
  assert.throws(()=>departure('2027-03-14','02:30'));
  assert.equal(displayTime(departure('2027-03-14','01:30')),'01:30:00');
  assert.equal(new Date(departure('2026-11-01','01:30')*1000).toISOString(),'2026-11-01T04:30:00.000Z');
});
test('transfer needs a buffer and explicit setting',()=>{
  const [d,c]=sample();
  d.patterns[1].pop();
  d.patterns.push([['D',0,0,0],['C',120,120,0]]);
  d.trips.push(['t3','r','s','',43200+480+299,2]);
  assert.equal(plan(d,c,opts).rows.length,0);
  d.trips[2][4]++;
  assert.equal(plan(d,c,{...opts,changes:false}).rows.length,0);
  assert.equal(plan(d,c,opts).rows[0].y.legs.length,2);
});
test('custom calendar and previous-day service both work after midnight',()=>{
  const [d,c]=sample();
  d.trips.forEach(t=>t[4]=86400+60);
  const result=plan(d,c,{...opts,time:'00:00'});
  assert.equal(result.rows[0].x.legs[0].day,'2026-12-13');
  assert.equal(result.rows[0].meet-result.start,660);
  assert.equal(plan(d,c,{...opts,date:d.start,time:'00:00'}).rows.length,0);
  assert.equal(nextURL('A','2026-12-13','X'),'https://coolcode.ca/halifaxnext/?stop=A&date=2026-12-13&route=X');
});
test('all saved timetable patterns refer to valid stops, routes and service dates',()=>{
  assert.equal(data.sha256,status.sha256);
  assert.equal(data.trips.length,status.trips);
  assert.equal(Object.keys(data.stops).length,status.stops);
  assert.equal(Object.keys(data.routes).length,status.routes);
  let calls=0;
  for(const [,route,service,,,pattern] of data.trips){
    assert.ok(data.routes[route]&&data.services[service]);
    calls+=data.patterns[pattern].length;
  }
  assert.equal(calls,status.stop_times);
  for(const pattern of data.patterns) for(const [id,arr,dep] of pattern){
    assert.ok(data.stops[id]&&arr<=dep);
  }
  for(const sample of config.examples) assert.ok(data.stops[sample.a]&&data.stops[sample.b]);
  assert.ok(plan(data,config,{...config.examples[0],date:data.start}).rows.length);
});
test('real Halifax weekday, weekend, overnight and holiday records checked against Nov 2026 GTFS', {
  skip:data.sha256!=='410466dc3b002cc46e173ed5d365543564c8575605dc39b586ec80e71a244c09'
},()=>{
  const top=(date,time='12:00')=>plan(data,config,{a:'8640',b:'1074',date,time}).rows[0];
  const {rows}=plan(data,config,{a:'8640',b:'1074',date:'2026-12-14',time:'11:50'});
  const {best}=fairJourneys(rows,10);
  assert.equal(rows[0].place.name,'Bridge Terminal');
  assert.equal(best.place.name,'Scotia Square');
  assert.deepEqual([best.gap,best.meet-rows[0].meet,best.x.time-rows[0].x.time,best.y.time-rows[0].y.time],[0,120,120,1020]);
  const mon=top('2026-12-14');
  assert.equal(mon.place.name,'Scotia Square');
  assert.equal(mon.x.legs[0].trip,'4692023');
  assert.equal(mon.y.legs[0].trip,'4824915');
  assert.equal(displayTime(mon.meet),'12:25:00');
  assert.equal(mon.gap,240);
  const sat=top('2026-12-19');
  assert.equal(sat.x.legs[0].trip,'4702946');
  assert.equal(sat.y.legs[0].trip,'4696408');
  assert.equal(displayTime(sat.y.legs[0].depart),'12:08:23');
  const late=top('2026-12-14','00:05');
  assert.equal(late.x.legs[0].trip,'4716645');
  assert.equal(late.x.legs[0].day,'2026-12-13');
  assert.equal(displayTime(late.x.legs[0].depart),'00:20:00');
  assert.equal(late.y.legs[0].trip,'4698946');
  assert.equal(top('2026-12-25').x.legs[0].trip,'4691906');
});

test('fairness pins earliest, includes exact cutoff, preserves tied order and handles no improvement',()=>{
  const a={meet:10,gap:3},b={meet:30,gap:2},c={meet:60,gap:2},d={meet:70,gap:1},e={meet:71,gap:0};
  const rows=[a,b,c,d,e];
  assert.deepEqual(fairJourneys(rows,1),{rows:[a,d,b,c],best:d});
  assert.deepEqual(fairJourneys(rows,0),{rows:[a],best:a});
  assert.equal(fairJourneys([e,{meet:80,gap:0}],3).best,e);
  assert.equal(fairJourneys([],5).best,null);
  assert.throws(()=>fairJourneys(rows,-1));
});
