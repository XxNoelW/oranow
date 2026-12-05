/* Calendar export. Concrete events for the next few weeks, so A/B weeks,
   holidays and one-date exceptions are already applied. */

import { addDays, dateKeyToUtcNoon, dayPlan, holidayOn, zonedParts, DEFAULT_TZ } from './time.js';

function icsEscape(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function fold(line) {
  const out = [];
  let rest = line;
  while (rest.length > 73) {
    out.push(rest.slice(0, 73));
    rest = ' ' + rest.slice(73);
  }
  out.push(rest);
  return out.join('\r\n');
}

/** Convert a timetable-local minute-of-day to a UTC stamp, respecting DST. */
export function zonedStamp(dateKey, minutes, timeZone) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const hh = Math.floor(minutes / 60);
  const mm = minutes % 60;
  const guess = Date.UTC(y, m - 1, d, hh, mm, 0);
  const parts = zonedParts(new Date(guess), timeZone);
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  const want = Date.UTC(y, m - 1, d, hh, mm, 0);
  return new Date(guess + (want - asUtc)).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function buildIcs(timetable, fromDate, weeks) {
  const timeZone = timetable.timezone || DEFAULT_TZ;
  const count = weeks || 12;
  const startKey = zonedParts(fromDate, timeZone).dateKey;
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const events = [];
  for (let i = 0; i < count * 7; i++) {
    const dateKey = addDays(startKey, i, timeZone);
    if (holidayOn(timetable, dateKey)) continue;
    const weekday = zonedParts(dateKeyToUtcNoon(dateKey), timeZone).weekday;
    const plan = dayPlan(timetable, weekday, dateKey);
    if (!plan.ok) continue;
    for (const block of plan.blocks) {
      const uid = 'oranow-' + dateKey + '-' + block.period + '@oranow';
      const lines = [
        'BEGIN:VEVENT',
        'UID:' + uid,
        'DTSTAMP:' + stamp,
        'DTSTART:' + zonedStamp(dateKey, block.startMin, timeZone),
        'DTEND:' + zonedStamp(dateKey, block.endMin, timeZone),
        'SUMMARY:' + icsEscape(block.name || 'Óra')
      ];
      if (block.room) lines.push('LOCATION:' + icsEscape(block.room));
      const desc = [block.teacher, block.note, block.override].filter(Boolean).join(' · ');
      if (desc) lines.push('DESCRIPTION:' + icsEscape(desc));
      lines.push('END:VEVENT');
      events.push(lines.map(fold).join('\r\n'));
    }
  }
  const cal = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//EDUW//OraNow//HU',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:' + icsEscape(timetable.name || 'OraNow'),
    'X-WR-TIMEZONE:' + timeZone
  ];
  return cal.join('\r\n') + '\r\n' + events.join('\r\n') + (events.length ? '\r\n' : '') + 'END:VCALENDAR\r\n';
}
