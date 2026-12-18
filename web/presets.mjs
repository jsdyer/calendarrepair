// These zones are suggestions. The app also accepts other browser-supported IANA names.
export const config = {
  byteLimit: 5 * 1024 * 1024, maxEvents: 5000, lineLimit: 100000, pageSize: 30,
  zones: ['America/Halifax', 'America/St_Johns', 'America/Toronto', 'America/Winnipeg',
    'America/Regina', 'America/Edmonton', 'America/Vancouver', 'America/Whitehorse',
    'America/New_York', 'America/Los_Angeles', 'Europe/London', 'Europe/Paris', 'Asia/Tokyo', 'UTC']
};
const ferry = `BEGIN:VEVENT
UID:ferry@example.invalid
DTSTAMP:20261201T100000Z
DTSTART;TZID=America/Halifax:20270114T093000
DTEND;TZID=America/Halifax:20270114T103000
SUMMARY:Harbour walk
LOCATION:Halifax waterfront
BEGIN:VALARM
ACTION:DISPLAY
DESCRIPTION:Leave for the waterfront
TRIGGER:-PT15M
END:VALARM
END:VEVENT`;
export const sample = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//CoolCode//Calendar Repair sample//EN
${ferry}
${ferry}
BEGIN:VEVENT
UID:film@example.invalid
DTSTAMP:20261201T100000Z
DTSTART:20270114T193000
DTEND:20270114T214500
SUMMARY:Film club
LOCATION:Studio 3
END:VEVENT
BEGIN:VEVENT
UID:museum@example.invalid
DTSTAMP:20261201T100000Z
DTSTART;VALUE=DATE:20270115
DTEND;VALUE=DATE:20270116
SUMMARY:Museum day
END:VEVENT
BEGIN:VEVENT
UID:coffee@example.invalid
DTSTAMP:20261201T100000Z
DTSTART:20270116T160000Z
RRULE:FREQ=WEEKLY;COUNT=6
EXDATE:20270123T160000Z
SUMMARY:Saturday coffee
END:VEVENT
END:VCALENDAR
`;
