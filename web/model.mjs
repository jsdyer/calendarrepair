import {config} from './presets.mjs';

const utf8 = new TextEncoder();
const pad = n => String(n).padStart(2, '0');
const zoneOf = d => d?.kind === 'utc' ? 'UTC' : d?.tz || 'Floating';
export const explain = d => !d ? 'Unrecognized date' : d.kind === 'date' ? 'All day' : zoneOf(d);
const unescapeText = s => s.replace(/\\([Nn,;\\])/g, (_, v) => /n/i.test(v) ? '\n' : v);
const first = (fields, key) => fields.find(f => f.key === key);

// Parameter values in double quotes can contain both colons and semicolons.
function property(line, index) {
  const fields = [];
  let start = 0, quoted = false;
  for (let pos = 0; pos < line.length; pos++) {
    const c = line[pos];
    if (c === '"') quoted = !quoted;
    if (quoted || (c !== ':' && c !== ';')) continue;
    fields.push(line.slice(start, pos));
    start = pos + 1;
    if (c === ':') {
      const key = fields.shift().toUpperCase();
      if (!key || /[\s"]/u.test(key)) break;
      const params = new Map();
      for (const part of fields) {
        const i = part.indexOf('=');
        const name = part.slice(0, i).toUpperCase();
        if (i < 1 || params.has(name)) throw Error('A property has malformed or repeated parameters.');
        params.set(name, part.slice(i + 1).replace(/^"(.*)"$/, '$1'));
      }
      return {key, params, value: line.slice(start), prefix: line.slice(0, start), index};
    }
  }
  throw Error('A calendar line is incomplete. Check line breaks and quoted parameters.');
}

function stamp(ms, utc = false) {
  const s = new Date(ms).toISOString();
  if (!/^[1-9]\d{3}-/.test(s)) throw Error('This adjustment leaves the supported year range.');
  return s.slice(0, 19).replace(/[-:]/g, '') + (utc ? 'Z' : '');
}

function readDate(field) {
  if (!field) return;
  const {value, params} = field;
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z)?)?$/.exec(value);
  const tz = params.get('TZID');
  const type = params.get('VALUE')?.toUpperCase();
  if (!m || +m[1] < 1000 || (type && type !== (m[4] ? 'DATE-TIME' : 'DATE')) ||
      (params.has('TZID') && (!tz || m[7] || !m[4]))) return;
  // UTC arithmetic here represents calendar fields, without the host machine's zone.
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  const expected = value.replace(/Z$/, '') + (m[4] ? '' : 'T000000');
  if (stamp(ms) !== expected) return;
  const kind = !m[4] ? 'date' : m[7] ? 'utc' : tz ? 'zoned' : 'floating';
  return {field, kind, tz, ms};
}
const pretty = new Intl.DateTimeFormat('en-CA', {timeZone:'UTC', year:'numeric', month:'short', day:'numeric'});
export function formatDate(d) {
  if (!d) return 'No readable start';
  const day = pretty.format(d.ms);
  if (d.kind === 'date') return day;
  const t = new Date(d.ms);
  return day + ' · ' + pad(t.getUTCHours()) + ':' + pad(t.getUTCMinutes()) +
    (t.getUTCSeconds() ? ':' + pad(t.getUTCSeconds()) : '');
}

function describeEvent(lines, fields, from, to, id, alarms) {
  const get = key => first(fields, key);
  const uid = get('UID')?.value;
  const recurrence = get('RECURRENCE-ID');
  const start = readDate(get('DTSTART')), end = readDate(get('DTEND'));
  const serial = lines.slice(from, to + 1).join('\n');
  const series = fields.some(p => ['RRULE','RECURRENCE-ID','RDATE','EXDATE','EXRULE'].includes(p.key));
  const alarmLines = alarms.flat();
  let lock;
  if (series) lock = recurrence ? 'Series exception' : 'Recurring series';
  else if (!uid || !uid.trim()) lock = 'Missing UID';
  else if (['UID','DTSTART','DTEND','DURATION'].some(key => fields.filter(x => x.key === key).length > 1))
    lock = 'Repeated property';
  else if (!start || (get('DTEND') && !end)) lock = 'Check date format';
  else if (end && (end.kind !== start.kind || end.tz !== start.tz || get('DURATION'))) lock = 'Mixed timing';
  else if (end && end.ms <= start.ms) lock = 'Check end time';
  else if (start.kind === 'date') lock = 'All day';
  else if (alarmLines.some(a => a.key === 'TRIGGER' && !/^[+-]?P/.test(a.value))) lock = 'Fixed alarm';
  else if (get('ATTENDEE') || get('ORGANIZER')) lock = 'Meeting with participants';
  const title = unescapeText(get('SUMMARY')?.value || '(Untitled event)');
  const location = unescapeText(get('LOCATION')?.value || '');
  return {id, uid, title, location, start, end, duration:get('DURATION')?.value,
    alarms:alarms.length, from, to, lock, series, serial,
    recurrence:recurrence?.value, rule:get('RRULE')?.value, exclusions:fields.filter(x=>x.key==='EXDATE').length};
}

export function parseCalendar(input, settings = config) {
  if (utf8.encode(input).length > settings.byteLimit) throw Error('Calendar exceeds the file size limit.');
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(input)) throw Error('Use a UTF-8 text calendar without binary data.');
  const physical = input.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);
  if (physical.length > settings.lineLimit) throw Error('Too many lines. Try a smaller date range.');
  const raw = [], lines = [];
  for (const s of physical) {
    if (/^[ \t]/.test(s)) {
      if (!lines.length || !lines.at(-1)) throw Error('A folded line has no preceding content.');
      raw[raw.length - 1] += '\r\n' + s;
      lines[lines.length - 1] += s.slice(1);
    } else { raw.push(s); lines.push(s); }
  }
  const events = [], stack = [], top = [], embedded = new Set();
  let fields, from, alarms, opened = false;
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i]) continue;
    const p = property(lines[i], i), component = p.value.toUpperCase();
    if (p.key === 'BEGIN') {
      if ((!stack.length && (component !== 'VCALENDAR' || opened)) ||
          (stack.length && component === 'VCALENDAR') ||
          (component === 'VEVENT' && stack.length !== 1))
        throw Error('Open one complete VCALENDAR with events. Multiple or nested calendars are unsupported.');
      if (component === 'VEVENT') { fields = []; from = i; alarms = []; }
      if (component === 'VALARM' && stack.at(-1) === 'VEVENT') alarms.push([]);
      stack.push(component);
      opened = true;
    } else if (p.key === 'END') {
      if (stack.pop() !== component) throw Error('Mismatched calendar blocks. Check the BEGIN and END lines.');
      if (component === 'VEVENT') {
        if (events.length >= settings.maxEvents) throw Error('Too many events. Export a shorter date range.');
        events.push(describeEvent(lines, fields, from, i, events.length + 1, alarms));
      }
    } else if (!stack.length) throw Error('Paste a full ICS calendar from BEGIN:VCALENDAR through END:VCALENDAR.');
    else if (stack.length === 1) top.push(p);
    else if (stack.at(-1) === 'VTIMEZONE' && p.key === 'TZID') embedded.add(p.value.toLowerCase());
    else if (stack.at(-1) === 'VEVENT') fields.push(p);
    else if (stack.length === 3 && stack[1] === 'VEVENT' && stack[2] === 'VALARM') alarms.at(-1).push(p);
  }
  if (stack.length || !opened) throw Error('Calendar is missing its opening or closing line.');
  if (!events.length) throw Error('This calendar contains no VEVENT entries.');
  const method = first(top, 'METHOD')?.value.toUpperCase();
  const readOnly = top.some(p => p.key === 'METHOD' && p.value.toUpperCase() !== 'PUBLISH');
  const copies = new Map(), byID = new Map(), bySlot = new Map();
  for (const e of events) {
    if (copies.has(e.serial)) e.duplicate = copies.get(e.serial);
    else copies.set(e.serial, e.id);
    if (e.uid) {
      if (!byID.has(e.uid)) byID.set(e.uid, new Set());
      byID.get(e.uid).add(e.serial);
    }
    if (!e.start) continue;
    const key = JSON.stringify([e.title.trim().toLowerCase(),e.start.field.prefix,e.start.field.value]);
    const other = bySlot.get(key);
    if (other && other.uid !== e.uid) { other.similar = true; e.similar = true; }
    else if (!other) bySlot.set(key, e);
  }
  for (const e of events) {
    if (byID.get(e.uid)?.size > 1 && !e.series) e.lock = 'Shared UID';
    if (!e.lock && e.start.kind === 'zoned') {
      if (embedded.has(e.start.tz.toLowerCase())) e.lock = 'Embedded time rules';
      else {
        try {
          const resolve = offsetResolver(e.start.tz);
          resolve(e.start.ms);
          if (e.end) resolve(e.end.ms);
        } catch { e.lock = 'Check time zone or DST'; }
      }
    }
    if (readOnly) e.lock = 'Scheduling message';
    delete e.serial;
  }
  return {events, raw, readOnly, method};
}

// Interpret a floating wall clock in a named zone. Test both sides of DST
// transitions and require exactly one instant that renders as the input.
function offsetResolver(zone) {
  let fmt;
  if (!/^[\w+./-]{1,100}$/.test(zone)) throw Error('Choose a valid time zone.');
  try {
    fmt = new Intl.DateTimeFormat('en-GB', {timeZone:zone, calendar:'iso8601',
      year:'numeric', month:'numeric', day:'numeric', hour:'numeric', minute:'numeric',
      second:'numeric', hourCycle:'h23'});
  } catch { throw Error('This browser does not recognize that time zone. Try America/Halifax.'); }
  const wall = instant => {
    const t = Object.fromEntries(fmt.formatToParts(instant).map(p=>[p.type, Number(p.value)]));
    return Date.UTC(t.year,t.month-1,t.day,t.hour,t.minute,t.second);
  };
  const day = 86400000;
  return time => {
    const offsets = new Set([time-day,time,time+day].map(n => wall(n)-n));
    const possible = [...offsets].map(offset=>time-offset).filter(n => wall(n) === time);
    if (possible.length !== 1) throw Error('This local time is skipped or repeated during a clock change. Check the original calendar.');
    return possible[0];
  };
}
export function adjust(e, {minutes, zone} = {}) {
  if (e.lock || e.duplicate) throw Error('This event is protected.');
  if (zone !== undefined && e.start.kind !== 'floating') throw Error('Only floating times can be assigned a zone.');
  if (zone === undefined && (!Number.isInteger(minutes) || !minutes || Math.abs(minutes) > 10080))
    throw Error('Choose a non-zero whole number of minutes, up to seven days either way.');
  if (zone !== undefined && e.duration) throw Error('A duration needs manual review before assigning a zone.');
  const convert = zone !== undefined ? offsetResolver(zone) : ms => ms + minutes * 60000;
  const apply = d => {
    const ms = convert(d.ms);
    const kind = zone === undefined ? d.kind : 'utc';
    return {...d, kind, ms, field:{...d.field, value:stamp(ms,kind === 'utc')}};
  };
  const start = apply(e.start), end = e.end && apply(e.end);
  if (end && end.ms <= start.ms) throw Error('The resulting end must be later than the start.');
  if (start.kind === 'zoned') {
    const instant = offsetResolver(start.tz);
    const initial = instant(start.ms);
    if (end && instant(end.ms) - initial !== instant(e.end.ms) - instant(e.start.ms))
      throw Error('This wall-clock adjustment would change the elapsed duration across a clock change.');
  }
  return {start,end, reason:zone === undefined ? 'Shift by ' + minutes + ' min' : 'Interpret in ' + zone + ' and store UTC'};
}

export function fold(line) {
  let bytes = 0, result = '';
  for (const ch of line) {
    const n = utf8.encode(ch).length;
    if (bytes + n > 75) { result += '\r\n '; bytes = 1; }
    result += ch;
    bytes += n;
  }
  return result;
}

const when = e => [e.start,e.end].filter(Boolean).map(d=>d.field.prefix+d.field.value);
export function renderCalendar(calendar, plan) {
  const lines = calendar.raw.slice(), changes = [];
  if (calendar.readOnly && plan.size) throw Error('Scheduling messages are read-only.');
  for (const e of calendar.events) {
    const action = plan.get(e.id);
    if (!action) {
      if (e.duplicate && plan.has(e.duplicate)) throw Error('Remove the extra copies before editing a repeated event.');
      continue;
    }
    const change = {event:e.id, title:e.title, before:when(e)};
    if (action.remove) {
      if (!e.duplicate) throw Error('Only exact repeat copies can be removed.');
      lines.fill(null,e.from,e.to+1);
      change.repair = 'Remove exact copy of event ' + e.duplicate;
    } else {
      const edit = adjust(e,action);
      for (const d of [edit.start,edit.end].filter(Boolean))
        lines[d.field.index] = fold(d.field.prefix+d.field.value);
      change.repair = edit.reason;
      change.after = when(edit);
    }
    changes.push(change);
  }
  const kept = lines.filter(v=>v!==null);
  while (kept.at(-1) === '') kept.pop();
  const ics = kept.join('\r\n') + '\r\n';
  return {ics, changes};
}

// Calendar fields are wall-clock values. Never sort different zones by assuming
// they all map to the same instant or convert floating dates to the device zone.
export function agendaEntries(calendar, plan) {
  const rows = [];
  for (const event of calendar.events) {
    const action = plan.get(event.id);
    if (action?.remove) continue;
    const {start, end} = action ? adjust(event, action) : event;
    const day = start ? pretty.format(start.ms) : 'No readable date';
    rows.push({event, start, end, day, changed:!!action});
  }
  return rows.sort((a,b) =>
    (a.start?.ms ?? Infinity) - (b.start?.ms ?? Infinity) || a.event.id - b.event.id);
}
