import test from 'node:test';
import assert from 'node:assert/strict';
import {adjust, agendaEntries, fold, parseCalendar, renderCalendar} from '../web/model.mjs';
import {sample,config} from '../web/presets.mjs';

const calendar = body => 'BEGIN:VCALENDAR\nVERSION:2.0\n'+body+'\nEND:VCALENDAR';
const event = (start,tail='',uid='uid') => 'BEGIN:VEVENT\nUID:'+uid+'\nDTSTART'+start+'\nSUMMARY:Test\n'+tail+'\nEND:VEVENT';
const one = (start,tail) => parseCalendar(calendar(event(start,tail))).events[0];

test('worked example removes one matching event and keeps its nested reminder',()=>{
  const c=parseCalendar(sample);
  assert.deepEqual(c.events.map(e=>e.duplicate),[undefined,1,undefined,undefined,undefined]);
  const {ics,changes}=renderCalendar(c,new Map([[2,{remove:true}],[3,{zone:'America/Halifax'}]]));
  const result=parseCalendar(ics);
  assert.equal(result.events.length,4);
  assert.ok(!result.events.some(e=>e.duplicate));
  assert.equal(result.events[0].alarms,1);
  assert.deepEqual(changes[1].after,['DTSTART:20270114T233000Z','DTEND:20270115T014500Z']);
  assert.match(ics,/EXDATE:20270123T160000Z\r\n/);
  assert.equal(renderCalendar(c,new Map()).ics,sample.replaceAll('\n','\r\n'));
  assert.throws(()=>renderCalendar(c,new Map([[1,{minutes:-30}]])),/copies/);
});
test('folded Unicode text, quoted parameters, alarms and extensions survive edits',()=>{
  const original=calendar(event(';X-FIELD="a:b;c";TZID="America/Halifax":20270301T004500',
    'LOCATION:Halifax\\, Nova\n  Scotia\nX-PRIVATE:✔\nBEGIN:VALARM\nACTION:DISPLAY\nTRIGGER:-PT5M\nEND:VALARM'));
  const c=parseCalendar(original);
  assert.equal(c.events[0].location,'Halifax, Nova Scotia');
  const {ics}=renderCalendar(c,new Map([[1,{minutes:-60}]]));
  assert.match(ics,/TZID="America\/Halifax":20270228T234500/);
  assert.match(ics,/X-PRIVATE:✔\r\nBEGIN:VALARM/);
  assert.match(ics,/Nova\r\n  Scotia/);
  const text='SUMMARY:'+ 'ù🍁'.repeat(92);
  const folded=fold(text);
  assert.ok(folded.split('\r\n').every(s=>Buffer.byteLength(s)<=75));
  assert.equal(folded.replaceAll('\r\n ',''),text);
});
test('same UID with changed fields and separate UID with matching title stay separate',()=>{
  const same=event(':20270101T210000Z');
  const c=parseCalendar(calendar([same,same.replace('Test','Edit'),same.replace('UID:uid','UID:uid2')].join('\n')));
  assert.equal(c.events[0].lock,'Shared UID');
  assert.ok(c.events[2].similar);
  assert.ok(!c.events.some(e=>e.duplicate));
  assert.throws(()=>renderCalendar(c,new Map([[2,{remove:true}]])),/exact/);
});
test('dates, recurrence sets, exceptions, invitations and absolute alarms do not move',()=>{
  for(const e of [
    one(';VALUE=DATE:20261217'),one(':20261217T220000','RRULE:FREQ=DAILY'),
    one(':20261217T220000','RECURRENCE-ID:20261216T210000'),
    one(':20261217T220000','ATTENDEE:mailto:example@example.invalid'),
    one(':20261217T220000','BEGIN:VALARM\nTRIGGER;VALUE=DATE-TIME:20261217T180000Z\nEND:VALARM'),
    one(':20260230T190000'),one(':20270117T180000Z','DTEND:20270117T170000Z')
  ]) assert.throws(()=>adjust(e,{minutes:60}),/protected/);
  const c=parseCalendar(calendar('METHOD:CANCEL\n'+event(':20260101T060000Z')));
  assert.ok(c.readOnly);
  assert.throws(()=>renderCalendar(c,new Map([[1,{minutes:60}]])),/read-only/);
});
test('unknown and embedded zone definitions are protected',()=>{
  assert.ok(one(';TZID=Narnia:20260501T090000').lock);
  const c=parseCalendar(calendar('BEGIN:VTIMEZONE\nTZID:America/Halifax\nEND:VTIMEZONE\n'+event(';TZID=America/Halifax:20260612T140000')));
  assert.equal(c.events[0].lock,'Embedded time rules');
});
test('avoid skipped and repeated wall times and shifts that change elapsed duration',()=>{
  for(const time of ['20260308T023000','20261101T013000']){
    assert.throws(()=>adjust(one(':'+time),{zone:'America/Toronto'}),/clock change/);
    const start=time.slice(0,9)+(time.includes('0308')?'01':'00')+'3000';
    assert.throws(()=>adjust(one(';TZID=America/Toronto:'+start),{minutes:60}),/clock change/);
  }
  assert.throws(()=>adjust(one(';TZID=America/Toronto:20260307T010000','DTEND;TZID=America/Toronto:20260307T040000'),{minutes:1440}),/elapsed/);
  assert.equal(adjust(one(':20260617T090000'),{zone:'Asia/Kathmandu'}).start.field.value,'20260617T031500Z');
});
test('malformed calendars and invalid edits fail before generating a copy',()=>{
  for(const s of ['','BEGIN:VCALENDAR',sample+sample,sample.replace('END:VEVENT','END:VTODO'),'junk',sample+'\u0000'])
    assert.throws(()=>parseCalendar(s));
  for (const minutes of [0,0.1,Infinity,-10081]) assert.throws(()=>adjust(one(':20270101T120000Z'),{minutes}));
  assert.throws(()=>adjust(one(':20270101T120000Z'),{zone:'UTC'}));
  assert.throws(()=>adjust(one(':20270101T120000'),{zone:'No/Place'}));
});
test('expand limits without hardcoded sample assumptions',()=>{
  const six=sample.replace('END:VCALENDAR',event(':20260505T220000Z')+'\nEND:VCALENDAR');
  assert.throws(()=>parseCalendar(six,{...config,maxEvents:5}),/Too many/);
  assert.equal(parseCalendar(six,{...config,maxEvents:6}).events.length,6);
  assert.throws(()=>parseCalendar(sample,{...config,byteLimit:512}),/size/);
});

test('agenda follows edits across midnight, keeps unreadable dates last and leaves file order intact',()=>{
  const c=parseCalendar(calendar([event(':20270102T001500Z'),event(':20270101T234500Z','','b'),event(':bad','','c')].join('\n')));
  assert.deepEqual(agendaEntries(c,new Map()).map(r=>r.event.id),[2,1,3]);
  const plan=new Map([[1,{minutes:-60}]]);
  const shown=agendaEntries(c,plan);
  assert.deepEqual(shown.map(r=>r.event.id),[1,2,3]);
  assert.equal(shown[0].day,shown[1].day);
  assert.equal(shown[0].start.ms,parseCalendar(renderCalendar(c,plan).ics).events[0].start.ms);
  assert.equal(c.events[0].start.ms,Date.UTC(2027,0,2,0,15));
  assert.deepEqual(c.events.map(e=>e.id),[1,2,3]);
});
test('agenda omits removals, shows the new time and retains protected entries',()=>{
  const c=parseCalendar(sample);
  const shown=agendaEntries(c,new Map([[2,{remove:true}],[3,{zone:'America/Halifax'}]]));
  assert.deepEqual(shown.map(r=>r.event.id),[1,3,4,5]);
  assert.equal(shown[1].start.ms,Date.UTC(2027,0,14,23,30));
  assert.equal(shown[1].end.ms,Date.UTC(2027,0,15,1,45));
});
