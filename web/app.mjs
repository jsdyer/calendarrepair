import {config, sample} from './presets.mjs';
import {adjust, agendaEntries, explain, formatDate, parseCalendar, renderCalendar} from './model.mjs';

const $ = id => document.getElementById(id);
function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function button(label, event, handler) {
  const b = el('button',label);
  b.setAttribute('aria-label',label + ' · ' + event.title + ' · ' + event.id);
  b.onclick = handler;
  return b;
}
const amount = (n, label, plural = label+'s') => n.toLocaleString('en-CA')+' '+(n===1?label:plural);
const match = {
  copies:e=>e.duplicate, similar:e=>e.similar, floating:e=>e.start?.kind==='floating',
  dates:e=>e.start?.kind==='date', series:e=>e.series, alarms:e=>e.alarms, locked:e=>e.lock,
  all:()=>true, changed:e=>plan.has(e.id)
};
const size = config.byteLimit/1048576 + ' MB';
$('limits').textContent='· Up to '+size;
$('size').textContent='Limits per file — '+size+', '+amount(config.maxEvents,'event')+', '+amount(config.lineLimit,'line')+'.';
for (const zone of config.zones) $('zones').append(new Option(zone,zone));
const plan = new Map();
let calendar, page=0, name, job=0;
function reset(input, title, demo=false) {
  ++job;
  const next = input === null ? null : parseCalendar(input);
  forgetAgenda();
  calendar=next;
  name=title;
  plan.clear();
  $('remove').onclick=null;
  $('query').value='';
  $('filter').value='all';
  $('file').value='';
  $('label').textContent=demo?'Example':'ICS';
  $('example').hidden=!demo;
  $('name').textContent=title;
  $('error').textContent='';
  $('error').hidden=true;
  $('found').textContent='';
  $('sample').hidden=demo;
  $('clear').hidden=!next;
  $('workspace').hidden=!next;
  $('empty').hidden=!!next;
  page=0;
  for (const key of ['events','summary','details','compare','editTitle','warning','status','count']) $(key).replaceChildren();
  if (next) draw();
}
function error(text) {
  $('error').textContent=text+(calendar?' The previous preview is still displayed.':'');
  $('error').hidden=false;
}
async function readFile(file) {
  if (!file) return;
  const token=++job;
  $('file').value='';
  try {
    if (file.size>config.byteLimit) throw Error('Open a calendar of '+size+' or less.');
    const bytes=await file.arrayBuffer();
    if (job!==token) return;
    let input;
    try { input=new TextDecoder('utf-8',{fatal:true}).decode(bytes); }
    catch { throw Error('Re-export your calendar as UTF-8 text.'); }
    reset(input,file.name);
  } catch (err) { error(err.message); }
}
$('choose').onclick=()=>$('file').click();
$('file').onchange=e=>readFile(e.target.files[0]);
$('drop').ondragover=e=>{ e.preventDefault(); $('drop').classList.add('over'); };
$('drop').ondragleave=()=>$('drop').classList.remove('over');
$('drop').ondrop=e=>{
  e.preventDefault();
  $('drop').classList.remove('over');
  if(e.dataTransfer.files.length!==1) return error('Drop one ICS file at a time.');
  readFile(e.dataTransfer.files[0]);
};
$('paste').onclick=()=>$('pasteBox').showModal();
$('cancelPaste').onclick=()=>$('pasteBox').close();
$('pasteBox').onclose=()=>{ $('text').value=''; $('pasteError').textContent=''; };
$('import').onsubmit=e=>{
  e.preventDefault();
  try { reset($('text').value,'Pasted calendar'); $('pasteBox').close(); }
  catch(err) { $('pasteError').textContent=err.message; }
};
$('clear').onclick=()=>reset(null,'');
$('sample').onclick=()=>reset(sample,'Halifax weekend',true);
$('undo').onclick=()=>{ plan.clear(); draw(); };
$('query').oninput=$('filter').onchange=()=>{ page=0; draw(); };
$('next').onclick=()=>{ page++; draw(); };
$('prev').onclick=()=>{ page--; draw(); };
function toggleCopies(copies,discard) {
  for (const e of copies) {
    if (discard) plan.set(e.id,{remove:true});
    else {
      plan.delete(e.id);
      // Restoring a repeat must never leave two divergent versions under one UID.
      plan.delete(e.duplicate);
    }
  }
  draw();
}
const clock = d=>d ? formatDate(d)+' · '+explain(d) : 'No readable start';
const interval = e=>clock(e.start)+(e.end?' → '+clock(e.end)+(e.end.kind==='date'?' (exclusive)':''):'');
function timing(e) {
  const node=el('div',undefined,'timing');
  node.append(el('b',formatDate(e.start)),el('p',explain(e.start)));
  if(e.end) node.append(el('p',(e.end.kind==='date'?'Until (exclusive) ':'To ')+formatDate(e.end)+(explain(e.start)!==explain(e.end)?' · '+explain(e.end):'')));
  else if(e.duration) node.append(el('p','Duration '+e.duration));
  return node;
}
function editable(e) {
  return !e.lock && !e.duplicate && !calendar.events.some(x=>x.duplicate===e.id && !plan.has(x.id));
}
function row(e, repeated) {
  const change=plan.get(e.id);
  const node=el('div',undefined,'grid'+(change?' changed':''));
  node.id='event-'+e.id;
  node.tabIndex=-1;
  const entry=el('div',undefined,'entry'), title=el('div');
  title.append(el('h3',e.title));
  const extra=[e.location,e.alarms?amount(e.alarms,'reminder'):'',e.similar?'Same title and start, different ID':''].filter(Boolean);
  if (extra.length) title.append(el('p',extra.join(' · ')));
  entry.append(el('span',String(e.id).padStart(2,'0'),'number'),title);
  let preview, action;
  const undo=()=>{ plan.delete(e.id); draw(); };
  if (change?.remove) {
    preview=el('span','Copy removed · kept #'+e.duplicate,'pill');
    action=button('Restore',e,()=>toggleCopies([e],false));
  } else if (change) {
    preview=timing(adjust(e,change));
    action=button('Undo',e,undo);
  } else if (e.duplicate && !calendar.readOnly) {
    preview=el('span','Exact copy of #'+e.duplicate,'pill review');
    action=button('Remove',e,()=>toggleCopies([e],true));
  } else {
    const float=e.start?.kind==='floating';
    const reason=e.lock || (repeated.has(e.id)?'First copy':'');
    preview=el('span',reason || (float?'No time zone':'Unchanged'),'pill '+(reason?'muted':float?'review':''));
    action=button(reason?'Inspect':'Fix time',e,()=>openEditor(e));
  }
  node.append(entry,timing(e),preview,action);
  return node;
}
function draw() {
  const all=calendar.events, copies=all.filter(match.copies);
  const repeated=new Set(copies.filter(e=>!plan.has(e.id)).map(e=>e.duplicate));
  const kept=copies.filter(e=>!plan.has(e.id)).length;
  // Counts describe the original file, except for the live changes count.
  for (const [key,n,label] of [
    ['all',all.length,'Events'],['copies',copies.length,'Exact copies'],
    ['floating',all.filter(match.floating).length,'Floating times'],
    ['series',all.filter(match.series).length,'Series entries'],['changed',plan.size,'Changes']
  ]) {
    let cell=$('summary').querySelector('[data-view="'+key+'"]');
    if (!cell) {
      cell=el('button',undefined,'metric');
      cell.dataset.view=key;
      cell.setAttribute('aria-controls','events');
      cell.onclick=()=>showGroup(key);
      $('summary').append(cell);
    }
    const singular = {'Exact copies':'Exact copy','Floating times':'Floating time','Series entries':'Series entry','Events':'Event','Changes':'Change'};
    cell.replaceChildren(el('strong',n.toLocaleString('en-CA')),el('span',n===1?singular[label]:label));
    cell.setAttribute('aria-pressed',String($('filter').value===key && !$('query').value.trim()));
  }
  $('warning').hidden=!calendar.readOnly;
  if (calendar.readOnly) $('warning').textContent='This is a scheduling message. Preview only. Edit invitations or cancellations in your calendar app.';
  $('remove').disabled=!kept || calendar.readOnly;
  $('remove').textContent=kept?'Remove '+amount(kept,'exact copy','exact copies'):copies.length?'Copies removed':'No exact copies';
  $('remove').onclick=()=>toggleCopies(copies,true);
  $('bulk').disabled=!all.some(e=>!e.lock && !e.duplicate && !repeated.has(e.id));
  const q=$('query').value.toLowerCase().trim();
  const visible=all.filter(e=>match[$('filter').value](e)&&(!q||[e.title,e.location,e.uid].some(v=>v?.toLowerCase().includes(q))));
  $('filtered').hidden=!q && $('filter').value==='all';
  $('found').textContent=amount(visible.length,'matching event')+' · Bulk actions cover the whole file.';
  const per=config.pageSize;
  page=Math.max(0,Math.min(page,Math.ceil(visible.length/per)-1));
  const start=page*per;
  $('events').replaceChildren(...visible.slice(start,start+per).map(e=>row(e,repeated)));
  if (!visible.length) $('events').append(el('p','No matching events. Try clearing the search or changing the filter.','empty'));
  $('prev').hidden=$('next').hidden=visible.length<=per;
  $('prev').disabled=!page;
  $('next').disabled=start+per>=visible.length;
  $('count').textContent=(visible.length? (start+1)+'–'+Math.min(start+per,visible.length)+' of ':'')+amount(visible.length,'matching event')+' · Exports include all kept events.';
  $('status').textContent=amount(plan.size,'change')+' · '+amount(all.length-copies.length+kept,'event')+' in copy';
  $('save').disabled=calendar.readOnly;
  $('undo').disabled=!plan.size;
  $('save').textContent='Save copy (.ics)';
}
function showGroup(group) {
  $('query').value='';
  $('filter').value=group;
  page=0;
  draw();
}
$('resetView').onclick=()=>{ showGroup('all'); $('query').focus(); };

let agenda=[], sheet=0;
function forgetAgenda() {
  agenda=[];
  for (const k of ['agendaList','agendaCount','agendaPage']) $(k).replaceChildren();
}
function returnToEvent(id) {
  $('agendaBox').close();
  $('query').value='';
  $('filter').value='all';
  page=Math.floor((id-1)/config.pageSize);
  draw();
  const row=$('event-'+id);
  row.focus({preventScroll:true});
  row.scrollIntoView({block:'center'});
}
function showSheet(index) {
  sheet=index;
  const first=sheet*config.pageSize, entries=agenda.slice(first,first+config.pageSize);
  $('agendaPage').textContent=(first+1)+'–'+(first+entries.length)+' of '+agenda.length;
  $('earlier').hidden=$('later').hidden=agenda.length<=config.pageSize;
  $('earlier').disabled=!first;
  $('later').disabled=first+entries.length>=agenda.length;
  $('agendaList').replaceChildren();
  let day='';
  for (const slot of entries) {
    const {event,changed}=slot;
    if (day!==slot.day) {
      day=slot.day;
      $('agendaList').append(el('h3',day));
    }
    const b=el('button');
    b.append(el('strong','#'+event.id+' · '+event.title));
    b.append(el('span',interval(slot)+(event.duration?' · Duration '+event.duration:'')));
    if (changed) b.append(el('span','Previously '+interval(event),'before'));
    const facts=[event.location,event.series?'Series entry':'',event.alarms?amount(event.alarms,'reminder'):''];
    if (facts.some(Boolean)) b.append(el('span',facts.filter(Boolean).join(' · '),'small'));
    b.onclick=()=>returnToEvent(event.id);
    $('agendaList').append(b);
  }
  $('agendaBox').scrollTop=0;
}
$('agenda').onclick=()=>{
  agenda=agendaEntries(calendar,plan);
  const removed=calendar.events.length-agenda.length;
  $('agendaTitle').textContent=calendar.readOnly?'Read-only calendar':'Events in your copy';
  $('agendaCount').textContent=amount(agenda.length,'event')+' · '+removed+' removed · '+amount(plan.size-removed,'time edit');
  showSheet(0);
  $('agendaBox').showModal();
  $('agendaTitle').focus();
};
$('earlier').onclick=()=>showSheet(sheet-1);
$('later').onclick=()=>showSheet(sheet+1);
$('closeAgenda').onclick=()=>$('agendaBox').close();
$('agendaBox').onclose=forgetAgenda;

let editing;
function openEditor(e) {
  editing=e;
  const locked=e&&!editable(e);
  $('editTitle').textContent=e?e.title:'Fix times together';
  $('details').textContent=e?[interval(e),e.location,e.uid?'UID '+e.uid:'',e.rule,e.recurrence?'Exception '+e.recurrence:'',e.exclusions?amount(e.exclusions,'exclusion line'):''].filter(Boolean).join(' · '):'Applies across the whole file, including rows outside this search. Existing time edits are replaced on eligible events.';
  $('adjust').hidden=$('apply').hidden=!!locked;
  $('cancelEdit').textContent=locked?'Close':'Cancel';
  $('minutes').value='60';
  $('zone').value=config.zones[0] || 'UTC';
  $('mode').options[1].disabled=!!e && e.start?.kind!=='floating';
  $('mode').value=e?.start?.kind==='floating'?'zone':'shift';
  $('editError').textContent='';
  if (locked) $('compare').textContent=e.lock?'Time protected · '+e.lock:'Remove the extra copies before changing this time. Restoring a copy resets the original time too.';
  else preview();
  $('editor').showModal();
}
function preview() {
  const zoned=$('mode').value==='zone';
  $('byMinutes').hidden=zoned;
  $('minutes').disabled=zoned;
  $('byZone').hidden=!zoned;
  const action=zoned?{zone:$('zone').value.trim()}:{minutes:Number($('minutes').value)};
  const repeated=new Set(calendar.events.filter(e=>e.duplicate&&!plan.has(e.id)).map(e=>e.duplicate));
  const targets=editing?[editing]:calendar.events.filter(e=>!e.lock && !e.duplicate && !repeated.has(e.id) && (!zoned||e.start.kind==='floating'));
  $('scope').textContent=editing?'':amount(targets.length,'eligible event')+' · Other times stay as shown.';
  $('compare').replaceChildren();
  $('editError').textContent='';
  $('apply').disabled=true;
  if (!targets.length) {
    $('editError').textContent='No eligible events for this correction.';
    return;
  }
  const batch=new Map();
  for (const e of targets) {
    try {
      const result=adjust(e,action);
      batch.set(e.id,action);
      if (batch.size<=20) $('compare').append(el('p',e.title+' · '+interval(result)));
    } catch(err) {
      $('editError').textContent='Event #'+e.id+' · '+err.message;
      return;
    }
  }
  if (batch.size>20) $('compare').append(el('p','First 20 changes shown. Review all changes in the Changed filter before saving.'));
  $('apply').disabled=false;
  return batch;
}
$('bulk').onclick=()=>openEditor(null);
$('edit').oninput=preview;
$('quick').onclick=e=>{ if (e.target.matches('button')) { $('minutes').value=e.target.value; preview(); } };
$('cancelEdit').onclick=()=>$('editor').close();
$('editor').onclose=()=>{ editing=null; for(const k of ['details','editTitle','compare']) $(k).replaceChildren(); };
$('edit').onsubmit=e=>{
  e.preventDefault();
  if ($('apply').hidden) return;
  const batch=preview();
  if (!batch) return;
  for (const [id,action] of batch) plan.set(id,action);
  $('editor').close();
  draw();
};
function download(report) {
  const {ics,changes}=renderCalendar(calendar,plan);
  const result=report?JSON.stringify({input:name,events:calendar.events.length,changes},null,2):ics;
  const file=new Blob([result],{type:report?'application/json':'text/calendar;charset=utf-8'});
  const a=el('a');
  a.href=URL.createObjectURL(file);
  a.download=report?'calendar-changes.json':'calendar-copy.ics';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
$('save').onclick=()=>download(false);
$('report').onclick=()=>download(true);
$('sample').click();
