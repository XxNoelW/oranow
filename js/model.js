/* OraNow timetable document: defaults, templates, edits, import validation.
   Pure aside from uid(), which only needs the clock. */

import {
  parseTime,
  canonicalTime,
  validateBells,
  DEFAULT_TZ,
  zonedParts
} from './time.js';

export const COLORS = ['coral', 'orange', 'gold', 'olive', 'teal', 'sky', 'slate', 'plum', 'pink', 'stone'];
export const STORAGE_KEY = 'oranow.v1';

const LIMITS = {
  name: 80,
  label: 80,
  subject: 80,
  short: 12,
  room: 80,
  teacher: 80,
  note: 200,
  id: 40,
  bells: 16,
  subjects: 60,
  lessons: 240,
  holidays: 40,
  overrides: 200,
  due: 200,
  special: 100,
  absences: 60,
  bytes: 500000
};

function clip(value, max) {
  return String(value == null ? '' : value).trim().slice(0, max);
}

function bell(period, start, end) {
  return { period, label: period + '. óra', start, end };
}

/** Typical Hungarian 45-minute day. A template, not a school's official bell times. */
export function hungarianBells() {
  return [
    bell(1, '08:00', '08:45'),
    bell(2, '08:55', '09:40'),
    bell(3, '09:50', '10:35'),
    bell(4, '10:45', '11:30'),
    bell(5, '11:40', '12:25'),
    bell(6, '12:35', '13:20'),
    bell(7, '13:30', '14:15')
  ];
}

/** Shortened 35-minute day with 5-minute breaks. Also only a template. */
export function shortBells() {
  return [
    bell(1, '08:00', '08:35'),
    bell(2, '08:40', '09:15'),
    bell(3, '09:20', '09:55'),
    bell(4, '10:00', '10:35'),
    bell(5, '10:40', '11:15'),
    bell(6, '11:20', '11:55'),
    bell(7, '12:00', '12:35')
  ];
}

export function blankTimetable(id, name) {
  return {
    id: id || 'main',
    name: name || '',
    timezone: DEFAULT_TZ,
    weekStart: 'mon',
    showSaturday: false,
    cycle: 'weekly',
    cycleAnchor: '2026-08-31',
    bells: hungarianBells(),
    subjects: [],
    lessons: [],
    holidays: [],
    overrides: [],
    dueItems: [],
    specialDays: [],
    absences: []
  };
}

export function createDefault(settings) {
  return {
    version: 2,
    updatedAt: null,
    activeId: 'main',
    timetables: [blankTimetable('main', '')],
    settings: {
      lang: settings && settings.lang === 'hu' ? 'hu' : 'en',
      langPicked: !!(settings && settings.langPicked === true),
      theme: settings && (settings.theme === 'light' || settings.theme === 'dark') ? settings.theme : 'auto',
      notify: false,
      notifyLead: 5,
      sync: false
    }
  };
}

export function activeTimetable(env) {
  if (!env || !Array.isArray(env.timetables) || !env.timetables.length) return blankTimetable('main', '');
  return env.timetables.find((t) => t.id === env.activeId) || env.timetables[0];
}

export function touch(env, now) {
  env.updatedAt = (now || new Date()).toISOString();
  return env;
}

function cycleMark(value) {
  return value === 'a' || value === 'b' ? value : 'all';
}

function slotsOverlap(a, b) {
  if (a.day !== b.day || a.period !== b.period) return false;
  const am = cycleMark(a.weekCycle);
  const bm = cycleMark(b.weekCycle);
  return am === 'all' || bm === 'all' || am === bm;
}

export function uid(prefix) {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function orderedBells(doc) {
  return [...doc.bells].sort((a, b) => a.period - b.period);
}

export function nextPeriod(doc, period) {
  const bells = orderedBells(doc);
  const i = bells.findIndex((b) => b.period === period);
  if (i < 0 || i + 1 >= bells.length) return null;
  return bells[i + 1].period;
}

function renumber(bells, zeroOn) {
  const ordered = [...bells].sort((a, b) => a.period - b.period);
  const map = new Map();
  let n = zeroOn ? 0 : 1;
  for (const b of ordered) {
    map.set(b.period, n);
    b.period = n;
    n = n === 0 ? 1 : n + 1;
  }
  return map;
}

function remapLessons(doc, map, deletedPeriod) {
  doc.lessons = doc.lessons
    .filter((l) => l.period !== deletedPeriod)
    .map((l) => (map.has(l.period) ? { ...l, period: map.get(l.period) } : l))
    .filter((l) => doc.bells.some((b) => b.period === l.period));
  const periods = new Set(doc.bells.map((b) => b.period));
  for (const l of doc.lessons) {
    if (l.span === 2 && (nextPeriod(doc, l.period) == null || !periods.has(nextPeriod(doc, l.period)))) {
      l.span = 1;
    }
  }
}

export function removeBell(doc, period) {
  const keep = doc.bells.filter((b) => b.period !== period);
  const zeroOn = keep.some((b) => b.period === 0);
  const map = renumber(keep, zeroOn);
  doc.bells = keep;
  remapLessons(doc, map, period);
}

export function moveBell(doc, period, dir) {
  const ordered = orderedBells(doc);
  const i = ordered.findIndex((b) => b.period === period);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= ordered.length) return false;
  const swapped = ordered.slice();
  const tmp = swapped[i];
  swapped[i] = swapped[j];
  swapped[j] = tmp;
  const zeroOn = doc.bells.some((b) => b.period === 0);
  const old = swapped.map((b) => b.period);
  let n = zeroOn ? 0 : 1;
  const map = new Map();
  swapped.forEach((b, idx) => {
    map.set(old[idx], n);
    b.period = n;
    n = n === 0 ? 1 : n + 1;
  });
  doc.bells = swapped;
  remapLessons(doc, map, null);
  return true;
}

export function addBell(doc) {
  if (doc.bells.length >= LIMITS.bells) return null;
  const ordered = orderedBells(doc);
  const last = ordered[ordered.length - 1];
  let start = 8 * 60;
  let end = 8 * 60 + 45;
  if (last) {
    const ls = parseTime(last.start);
    const le = parseTime(last.end);
    const dur = ls != null && le != null && le > ls ? le - ls : 45;
    if (le != null) {
      start = le + 10;
      end = start + dur;
    }
  }
  if (start >= 24 * 60 || end > 24 * 60) return null;
  const period = last ? last.period + 1 : 1;
  const row = { period, label: period + '. óra', start: canonicalTime(start), end: canonicalTime(end) };
  doc.bells.push(row);
  return row;
}

export function setZeroPeriod(doc, on) {
  const has = doc.bells.some((b) => b.period === 0);
  if (on && !has) {
    const first = orderedBells(doc)[0];
    let start = 7 * 60 + 10;
    let end = 7 * 60 + 55;
    if (first) {
      const fs = parseTime(first.start);
      if (fs != null) {
        end = fs - 5;
        start = end - 45;
      }
    }
    if (start < 0 || end <= start) return false;
    doc.bells.unshift({ period: 0, label: '0. óra', start: canonicalTime(start), end: canonicalTime(end) });
    return true;
  }
  if (!on && has) removeBell(doc, 0);
  return true;
}

export function applyTemplate(doc, name) {
  const next = name === 'short' ? shortBells() : name === 'empty' ? [] : hungarianBells();
  const keep = new Set(next.map((b) => b.period));
  const removed = doc.lessons.filter((l) => !keep.has(l.period)).length;
  doc.bells = next.map((b) => ({ ...b }));
  doc.lessons = doc.lessons.filter((l) => keep.has(l.period));
  for (const l of doc.lessons) {
    if (l.span === 2 && nextPeriod(doc, l.period) == null) l.span = 1;
  }
  return { removed };
}

export function bellsMatch(doc, name) {
  const want = name === 'short' ? shortBells() : name === 'empty' ? [] : hungarianBells();
  const got = orderedBells(doc);
  if (got.length !== want.length) return false;
  return want.every((b, i) => got[i].period === b.period && got[i].start === b.start && got[i].end === b.end);
}

/** The lesson that owns this cell, following a double-lesson span. */
export function lessonOwner(doc, day, period, weekCycle) {
  const mark = weekCycle == null ? null : cycleMark(weekCycle);
  const matches = (l) => mark == null || slotsOverlap(l, { day, period, weekCycle: mark });
  const direct = doc.lessons.find((l) => l.day === day && l.period === period && matches(l));
  if (direct) return direct;
  for (const l of doc.lessons) {
    if (l.day === day && l.span === 2 && nextPeriod(doc, l.period) === period && matches(l)) return l;
  }
  return null;
}

export function upsertLesson(doc, input) {
  const clean = {
    day: input.day,
    period: input.period,
    subjectId: input.subjectId,
    room: clip(input.room, LIMITS.room),
    teacher: clip(input.teacher, LIMITS.teacher),
    note: clip(input.note, LIMITS.note),
    span: input.span === 2 ? 2 : 1,
    weekCycle: cycleMark(input.weekCycle)
  };
  if (!doc.subjects.some((s) => s.id === clean.subjectId)) return { ok: false, code: 'no-subject' };
  if (!doc.bells.some((b) => b.period === clean.period)) return { ok: false, code: 'no-period' };
  if (clean.span === 2) {
    const np = nextPeriod(doc, clean.period);
    if (np == null) clean.span = 1;
    else if (doc.lessons.some((l) => slotsOverlap(l, { day: clean.day, period: np, weekCycle: clean.weekCycle }))) {
      return { ok: false, code: 'span-blocked' };
    }
  }
  for (const l of doc.lessons) {
    if (l.day === clean.day && l.span === 2 && l.period !== clean.period && nextPeriod(doc, l.period) === clean.period && slotsOverlap(l, clean)) {
      l.span = 1;
    }
  }
  if (clean.weekCycle === 'all') {
    doc.lessons = doc.lessons.filter((l) => !(l.day === clean.day && l.period === clean.period));
    doc.lessons.push(clean);
  } else {
    doc.lessons = doc.lessons.filter((l) => !slotsOverlap(l, clean));
    doc.lessons.push(clean);
  }
  return { ok: true, lesson: clean };
}

export function removeLesson(doc, day, period, weekCycle) {
  const owner = lessonOwner(doc, day, period, weekCycle);
  if (!owner) return;
  doc.lessons = doc.lessons.filter((l) => l !== owner);
}

export function upsertDue(doc, input) {
  if (!isDateKey(input.due)) return { ok: false, code: 'date' };
  const title = clip(input.title, LIMITS.subject);
  if (!title) return { ok: false, code: 'title' };
  const row = {
    id: input.id || uid('d'),
    title,
    subjectId: clip(input.subjectId, LIMITS.id),
    due: input.due,
    kind: input.kind === 'test' ? 'test' : 'homework',
    done: input.done === true,
    note: clip(input.note, LIMITS.note)
  };
  const idx = doc.dueItems.findIndex((d) => d.id === row.id);
  if (idx >= 0) doc.dueItems[idx] = row;
  else {
    if (doc.dueItems.length >= LIMITS.due) return { ok: false, code: 'too-many' };
    doc.dueItems.push(row);
  }
  return { ok: true, item: row };
}

export function removeDue(doc, id) {
  doc.dueItems = doc.dueItems.filter((d) => d.id !== id);
}

export const SPECIAL_KINDS = ['trip', 'event', 'noschool', 'other'];

export function upsertSpecial(doc, input) {
  if (!isDateKey(input.from)) return { ok: false, code: 'date' };
  const to = isDateKey(input.to) ? input.to : input.from;
  if (to < input.from) return { ok: false, code: 'range' };
  const title = clip(input.title, LIMITS.subject);
  if (!title) return { ok: false, code: 'title' };
  if (!Array.isArray(doc.specialDays)) doc.specialDays = [];
  const row = {
    id: input.id || uid('s'),
    title,
    from: input.from,
    to,
    kind: SPECIAL_KINDS.includes(input.kind) ? input.kind : 'other',
    note: clip(input.note, LIMITS.note)
  };
  const idx = doc.specialDays.findIndex((d) => d.id === row.id);
  if (idx >= 0) doc.specialDays[idx] = row;
  else {
    if (doc.specialDays.length >= LIMITS.special) return { ok: false, code: 'too-many' };
    doc.specialDays.push(row);
  }
  return { ok: true, item: row };
}

export function removeSpecial(doc, id) {
  doc.specialDays = (doc.specialDays || []).filter((d) => d.id !== id);
}

// ---- Absences (EDUW members): days you missed, and which missed lessons you made up ----
export function upsertAbsence(doc, input) {
  if (!isDateKey(input.from)) return { ok: false, code: 'date' };
  const to = isDateKey(input.to) ? input.to : input.from;
  if (to < input.from) return { ok: false, code: 'range' };
  if (!Array.isArray(doc.absences)) doc.absences = [];
  const old = doc.absences.find((a) => a.id === input.id);
  const row = { id: input.id || uid('a'), from: input.from, to, note: clip(input.note, LIMITS.note), madeUp: old ? old.madeUp.filter((k) => k.slice(0, 10) >= input.from && k.slice(0, 10) <= to) : [] };
  const idx = doc.absences.findIndex((a) => a.id === row.id);
  if (idx >= 0) doc.absences[idx] = row;
  else {
    if (doc.absences.length >= LIMITS.absences) return { ok: false, code: 'too-many' };
    doc.absences.push(row);
  }
  return { ok: true, item: row };
}

export function removeAbsence(doc, id) {
  doc.absences = (doc.absences || []).filter((a) => a.id !== id);
}

/** key = "YYYY-MM-DD|period" of a missed lesson. */
export function toggleMadeUp(doc, id, key) {
  const a = (doc.absences || []).find((x) => x.id === id);
  if (!a || typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}\|\d{1,2}$/.test(key)) return;
  a.madeUp = a.madeUp.includes(key) ? a.madeUp.filter((k) => k !== key) : a.madeUp.concat([key]).slice(-200);
}

/** Special days that cover a date. */
export function specialOn(doc, dateKey) {
  return (doc.specialDays || []).filter((d) => d.from <= dateKey && dateKey <= d.to);
}

export function upsertOverride(doc, input) {
  if (!isDateKey(input.date)) return { ok: false, code: 'date' };
  if (!doc.bells.some((b) => b.period === input.period)) return { ok: false, code: 'no-period' };
  const type = input.type === 'substitute' || input.type === 'moved' ? input.type : 'cancelled';
  const row = {
    id: input.id || uid('o'),
    date: input.date,
    period: input.period,
    type,
    toPeriod: type === 'moved' && doc.bells.some((b) => b.period === input.toPeriod) ? input.toPeriod : null,
    subject: clip(input.subject, LIMITS.subject),
    room: clip(input.room, LIMITS.room),
    teacher: clip(input.teacher, LIMITS.teacher),
    note: clip(input.note, LIMITS.note)
  };
  const idx = doc.overrides.findIndex((o) => o.id === row.id);
  if (idx >= 0) doc.overrides[idx] = row;
  else {
    doc.overrides = doc.overrides.filter((o) => !(o.date === row.date && o.period === row.period));
    if (doc.overrides.length >= LIMITS.overrides) return { ok: false, code: 'too-many' };
    doc.overrides.push(row);
  }
  return { ok: true, item: row };
}

export function removeOverride(doc, id) {
  doc.overrides = doc.overrides.filter((o) => o.id !== id);
}

export function addTimetable(env) {
  if (env.timetables.length >= 2) return { ok: false, code: 'limit' };
  const tt = blankTimetable(uid('t'), '');
  env.timetables.push(tt);
  env.activeId = tt.id;
  return { ok: true, timetable: tt };
}

export function removeTimetable(env, id) {
  if (env.timetables.length < 2) return false;
  env.timetables = env.timetables.filter((t) => t.id !== id);
  if (!env.timetables.some((t) => t.id === env.activeId)) env.activeId = env.timetables[0].id;
  return true;
}

export function upsertSubject(doc, input) {
  const name = clip(input.name, LIMITS.subject);
  if (!name) return { ok: false, code: 'name' };
  const color = COLORS.includes(input.color) ? input.color : 'slate';
  const short = clip(input.short, LIMITS.short) || name.slice(0, 3);
  const row = {
    id: input.id || uid('s'),
    name,
    short,
    color,
    room: clip(input.room, LIMITS.room),
    teacher: clip(input.teacher, LIMITS.teacher)
  };
  const idx = doc.subjects.findIndex((s) => s.id === row.id);
  if (idx >= 0) doc.subjects[idx] = row;
  else {
    if (doc.subjects.length >= LIMITS.subjects) return { ok: false, code: 'too-many' };
    doc.subjects.push(row);
  }
  return { ok: true, subject: row };
}

export function removeSubject(doc, id) {
  if (doc.lessons.some((l) => l.subjectId === id)) return false;
  doc.subjects = doc.subjects.filter((s) => s.id !== id);
  return true;
}

function isDateKey(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function timezoneOk(tz) {
  try {
    zonedParts(new Date(), tz);
    return true;
  } catch (e) {
    return false;
  }
}

/**
 * Accept an imported JSON value and return a cleaned document.
 * Bells may be individually inconsistent (the editor shows that); unparseable
 * times, unknown ids and the wrong shape are rejected.
 */
export function validateImport(data) {
  const errors = [];
  const fail = (code) => {
    errors.push(code);
    return { ok: false, errors };
  };
  if (!data || typeof data !== 'object' || Array.isArray(data)) return fail('shape');
  if (data.version != null && data.version !== 1 && data.version !== 2) return fail('version');
  if (Array.isArray(data.timetables)) return validateEnvelope(data, fail);
  let raw = '';
  try { raw = JSON.stringify(data); } catch (e) { return fail('shape'); }
  if (raw.length > LIMITS.bytes) return fail('size');

  const t = data.timetable;
  if (!t || typeof t !== 'object' || Array.isArray(t)) return fail('timetable');
  const timezone = typeof t.timezone === 'string' && timezoneOk(t.timezone) ? t.timezone : null;
  if (!timezone) return fail('timezone');
  if (t.weekStart != null && t.weekStart !== 'mon' && t.weekStart !== 'sun') return fail('week-start');
  if (t.showSaturday != null && typeof t.showSaturday !== 'boolean') return fail('saturday');

  if (!Array.isArray(data.bells) || data.bells.length > LIMITS.bells) return fail('bells');
  const bells = [];
  const seenPeriod = new Set();
  for (const b of data.bells) {
    if (!b || typeof b !== 'object' || !Number.isInteger(b.period) || b.period < 0 || b.period > 30) return fail('bells');
    if (seenPeriod.has(b.period)) return fail('bells');
    seenPeriod.add(b.period);
    if (parseTime(b.start) == null || parseTime(b.end) == null) return fail('bell-time');
    bells.push({
      period: b.period,
      label: clip(b.label || (b.period + '. óra'), LIMITS.label),
      start: canonicalTime(parseTime(b.start)),
      end: canonicalTime(parseTime(b.end))
    });
  }

  if (!Array.isArray(data.subjects) || data.subjects.length > LIMITS.subjects) return fail('subjects');
  const subjects = [];
  const seenSub = new Set();
  for (const s of data.subjects) {
    if (!s || typeof s !== 'object') return fail('subjects');
    const id = clip(s.id, LIMITS.id);
    if (!/^[A-Za-z0-9_-]+$/.test(id) || seenSub.has(id)) return fail('subjects');
    seenSub.add(id);
    const name = clip(s.name, LIMITS.subject);
    if (!name) return fail('subjects');
    if (s.color != null && !COLORS.includes(s.color)) return fail('color');
    subjects.push({
      id,
      name,
      short: clip(s.short, LIMITS.short),
      color: COLORS.includes(s.color) ? s.color : 'slate',
      room: clip(s.room, LIMITS.room),
      teacher: clip(s.teacher, LIMITS.teacher)
    });
  }

  if (!Array.isArray(data.lessons) || data.lessons.length > LIMITS.lessons) return fail('lessons');
  const lessons = [];
  const seenLesson = new Set();
  for (const l of data.lessons) {
    if (!l || typeof l !== 'object') return fail('lessons');
    if (!Number.isInteger(l.day) || l.day < 1 || l.day > 6) return fail('lessons');
    if (!Number.isInteger(l.period) || !seenPeriod.has(l.period)) return fail('lessons');
    const subjectId = clip(l.subjectId, LIMITS.id);
    if (!seenSub.has(subjectId)) return fail('lessons');
    const weekCycle = l.weekCycle === 'a' || l.weekCycle === 'b' ? l.weekCycle : 'all';
    const key = l.day + ':' + l.period + ':' + weekCycle;
    if (seenLesson.has(key)) return fail('lessons');
    if (weekCycle === 'all' && (seenLesson.has(l.day + ':' + l.period + ':a') || seenLesson.has(l.day + ':' + l.period + ':b'))) return fail('lessons');
    if (weekCycle !== 'all' && seenLesson.has(l.day + ':' + l.period + ':all')) return fail('lessons');
    seenLesson.add(key);
    const span = l.span === 2 ? 2 : 1;
    lessons.push({
      day: l.day,
      period: l.period,
      subjectId,
      room: clip(l.room, LIMITS.room),
      teacher: clip(l.teacher, LIMITS.teacher),
      note: clip(l.note, LIMITS.note),
      span,
      weekCycle
    });
  }

  const holidayList = data.holidays == null ? [] : data.holidays;
  if (!Array.isArray(holidayList) || holidayList.length > LIMITS.holidays) return fail('holidays');
  const holidays = [];
  for (const h of holidayList) {
    if (!h || typeof h !== 'object') return fail('holidays');
    if (!isDateKey(h.from) || !isDateKey(h.to) || h.from > h.to) return fail('holidays');
    const label = clip(h.label, LIMITS.label);
    if (!label) return fail('holidays');
    const id = clip(h.id, LIMITS.id);
    holidays.push({ id: id || uid('h'), label, from: h.from, to: h.to });
  }

  const settingsIn = data.settings && typeof data.settings === 'object' ? data.settings : {};
  const settings = cleanSettings(settingsIn, fail);
  if (!settings) return { ok: false, errors };

  const overrides = parseOverrides(data.overrides || [], bells, fail);
  if (!overrides) return { ok: false, errors };
  const dueItems = parseDue(data.dueItems || [], fail);
  if (!dueItems) return { ok: false, errors };
  const specialDays = parseSpecial(data.specialDays || [], fail);
  if (!specialDays) return { ok: false, errors };
  const absences = parseAbsences(data.absences || [], fail);
  if (!absences) return { ok: false, errors };

  const timetable = {
    id: clip(data.id, LIMITS.id) || 'main',
    name: clip(t.name, LIMITS.name),
    timezone,
    weekStart: t.weekStart === 'sun' ? 'sun' : 'mon',
    showSaturday: t.showSaturday === true,
    cycle: t.cycle === 'ab' || data.cycle === 'ab' ? 'ab' : 'weekly',
    cycleAnchor: isDateKey(t.cycleAnchor) ? t.cycleAnchor : (isDateKey(data.cycleAnchor) ? data.cycleAnchor : '2026-08-31'),
    bells,
    subjects,
    lessons,
    holidays,
    overrides,
    dueItems,
    specialDays,
    absences
  };
  for (const l of timetable.lessons) {
    if (l.span === 2 && nextPeriod(timetable, l.period) == null) l.span = 1;
  }
  const updatedAt = typeof data.updatedAt === 'string' && !Number.isNaN(Date.parse(data.updatedAt)) ? new Date(data.updatedAt).toISOString() : null;
  const doc = {
    version: 2,
    updatedAt,
    activeId: timetable.id,
    timetables: [timetable],
    settings
  };
  return { ok: true, errors: [], doc, bellCheck: validateBells(timetable.bells) };
}

function cleanSettings(settings, fail) {
  if (settings.lang != null && settings.lang !== 'hu' && settings.lang !== 'en') { fail('settings'); return null; }
  if (settings.theme != null && settings.theme !== 'auto' && settings.theme !== 'light' && settings.theme !== 'dark') { fail('settings'); return null; }
  const lead = Number(settings.notifyLead);
  // The app became English-first. Hungarian stays only for people who picked it themselves.
  const picked = settings.langPicked === true;
  return {
    lang: picked && settings.lang === 'hu' ? 'hu' : 'en',
    langPicked: picked,
    theme: settings.theme === 'light' || settings.theme === 'dark' ? settings.theme : 'auto',
    notify: settings.notify === true,
    notifyLead: lead === 0 || lead === 10 || lead === 15 ? lead : 5,
    sync: settings.sync === true
  };
}

function parseOverrides(list, bells, fail) {
  if (!Array.isArray(list) || list.length > LIMITS.overrides) { fail('overrides'); return null; }
  const periods = new Set(bells.map((b) => b.period));
  const out = [];
  for (const o of list) {
    if (!o || typeof o !== 'object' || !isDateKey(o.date) || !periods.has(o.period)) { fail('overrides'); return null; }
    const type = o.type === 'substitute' || o.type === 'moved' ? o.type : (o.type === 'cancelled' ? 'cancelled' : null);
    if (!type) { fail('overrides'); return null; }
    out.push({
      id: clip(o.id, LIMITS.id) || uid('o'),
      date: o.date,
      period: o.period,
      type,
      toPeriod: type === 'moved' && periods.has(o.toPeriod) ? o.toPeriod : null,
      subject: clip(o.subject, LIMITS.subject),
      room: clip(o.room, LIMITS.room),
      teacher: clip(o.teacher, LIMITS.teacher),
      note: clip(o.note, LIMITS.note)
    });
  }
  return out;
}

function parseAbsences(list, fail) {
  if (!Array.isArray(list) || list.length > LIMITS.absences) { fail('absences'); return null; }
  const out = [];
  const seen = new Set();
  for (const a of list) {
    if (!a || typeof a !== 'object' || !isDateKey(a.from)) { fail('absences'); return null; }
    const to = isDateKey(a.to) ? a.to : a.from;
    if (to < a.from) { fail('absences'); return null; }
    const id = clip(a.id, LIMITS.id) || uid('a');
    if (seen.has(id)) { fail('absences'); return null; }
    seen.add(id);
    const madeUp = (Array.isArray(a.madeUp) ? a.madeUp : []).filter((k) => typeof k === 'string' && /^\d{4}-\d{2}-\d{2}\|\d{1,2}$/.test(k)).slice(0, 200);
    out.push({ id, from: a.from, to, note: clip(a.note, LIMITS.note), madeUp });
  }
  return out;
}

function parseSpecial(list, fail) {
  if (!Array.isArray(list) || list.length > LIMITS.special) { fail('special'); return null; }
  const out = [];
  const seen = new Set();
  for (const d of list) {
    if (!d || typeof d !== 'object' || !isDateKey(d.from)) { fail('special'); return null; }
    const to = isDateKey(d.to) ? d.to : d.from;
    if (to < d.from) { fail('special'); return null; }
    const title = clip(d.title, LIMITS.subject);
    if (!title) { fail('special'); return null; }
    const id = clip(d.id, LIMITS.id) || uid('s');
    if (seen.has(id)) { fail('special'); return null; }
    seen.add(id);
    out.push({ id, title, from: d.from, to, kind: SPECIAL_KINDS.includes(d.kind) ? d.kind : 'other', note: clip(d.note, LIMITS.note) });
  }
  return out;
}

function parseDue(list, fail) {
  if (!Array.isArray(list) || list.length > LIMITS.due) { fail('due'); return null; }
  const out = [];
  const seen = new Set();
  for (const d of list) {
    if (!d || typeof d !== 'object' || !isDateKey(d.due)) { fail('due'); return null; }
    const title = clip(d.title, LIMITS.subject);
    if (!title) { fail('due'); return null; }
    const id = clip(d.id, LIMITS.id) || uid('d');
    if (seen.has(id)) { fail('due'); return null; }
    seen.add(id);
    out.push({
      id,
      title,
      subjectId: clip(d.subjectId, LIMITS.id),
      due: d.due,
      kind: d.kind === 'test' ? 'test' : 'homework',
      done: d.done === true,
      note: clip(d.note, LIMITS.note)
    });
  }
  return out;
}

function validateEnvelope(data, fail) {
  if (data.timetables.length < 1 || data.timetables.length > 2) return fail('timetables');
  const timetables = [];
  const ids = new Set();
  let bellCheck = { ok: true, rows: [] };
  for (let i = 0; i < data.timetables.length; i++) {
    const raw = data.timetables[i];
    if (!raw || typeof raw !== 'object') return fail('timetables');
    const one = validateImport({
      version: 1,
      id: raw.id || ('tt' + i),
      timetable: raw,
      bells: raw.bells,
      subjects: raw.subjects,
      lessons: raw.lessons,
      holidays: raw.holidays,
      overrides: raw.overrides,
      dueItems: raw.dueItems,
      specialDays: raw.specialDays,
      absences: raw.absences,
      settings: data.settings || { lang: 'en', theme: 'auto' }
    });
    if (!one.ok) return one;
    const tt = one.doc.timetables[0];
    if (ids.has(tt.id)) return fail('timetables');
    ids.add(tt.id);
    timetables.push(tt);
    if (!one.bellCheck.ok) bellCheck = one.bellCheck;
  }
  const settings = cleanSettings(data.settings || {}, fail);
  if (!settings) return { ok: false, errors: ['settings'] };
  const activeId = ids.has(data.activeId) ? data.activeId : timetables[0].id;
  const updatedAt = typeof data.updatedAt === 'string' && !Number.isNaN(Date.parse(data.updatedAt)) ? new Date(data.updatedAt).toISOString() : null;
  return {
    ok: true,
    errors: [],
    bellCheck,
    doc: { version: 2, updatedAt, activeId, timetables, settings }
  };
}
