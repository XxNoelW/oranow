/* OraNow time and Today-state logic. Pure: no DOM, no localStorage.
   Wall-clock times are read in the timetable timezone (default Europe/Budapest)
   so daylight-saving never shifts the bells. */

export const DEFAULT_TZ = 'Europe/Budapest';

const WEEKDAY = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

export function parseTime(value) {
  if (typeof value !== 'string') return null;
  const m = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** Display form: no leading zero on the hour ("8:05"). */
export function formatHM(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h + ':' + String(m).padStart(2, '0');
}

/** Stored form: "08:05". */
export function canonicalTime(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}

export function formatCountdown(totalSeconds) {
  const sec = Math.max(0, Math.ceil(totalSeconds));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}

export function formatClock(parts) {
  return parts.hour + ':' + String(parts.minute).padStart(2, '0');
}

export function zonedParts(date, timeZone = DEFAULT_TZ) {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  });
  const map = {};
  for (const p of fmt.formatToParts(date)) map[p.type] = p.value;
  let hour = Number(map.hour);
  if (hour === 24) hour = 0;
  const minute = Number(map.minute);
  const second = Number(map.second);
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour,
    minute,
    second,
    weekday: WEEKDAY[map.weekday] || 1,
    dateKey: map.year + '-' + map.month + '-' + map.day,
    minutes: hour * 60 + minute,
    seconds: hour * 3600 + minute * 60 + second
  };
}

export function dateKeyToUtcNoon(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
}

export function addDays(dateKey, days, timeZone = DEFAULT_TZ) {
  const next = new Date(dateKeyToUtcNoon(dateKey).getTime() + days * 86400000);
  return zonedParts(next, timeZone).dateKey;
}

export function dayDiff(fromKey, toKey) {
  const a = dateKeyToUtcNoon(fromKey).getTime();
  const b = dateKeyToUtcNoon(toKey).getTime();
  return Math.round((b - a) / 86400000);
}

export function startOfWeek(dateKey, weekStart, timeZone = DEFAULT_TZ) {
  const weekday = zonedParts(dateKeyToUtcNoon(dateKey), timeZone).weekday;
  const back = weekStart === 'sun' ? weekday % 7 : weekday - 1;
  return addDays(dateKey, -back, timeZone);
}

export function formatLongDate(dateKey, lang, timeZone = DEFAULT_TZ) {
  const locale = lang === 'en' ? 'en-GB' : 'hu-HU';
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  }).format(dateKeyToUtcNoon(dateKey));
}

export function formatWeekRange(startKey, endKey, lang, timeZone = DEFAULT_TZ) {
  const a = zonedParts(dateKeyToUtcNoon(startKey), timeZone);
  const b = zonedParts(dateKeyToUtcNoon(endKey), timeZone);
  const locale = lang === 'en' ? 'en-GB' : 'hu-HU';
  const month = (parts) => new Intl.DateTimeFormat(locale, {
    timeZone, month: 'long'
  }).format(dateKeyToUtcNoon(parts.dateKey));
  if (lang === 'en') {
    if (a.year === b.year && a.month === b.month) {
      return a.day + '–' + b.day + ' ' + month(a) + ' ' + a.year;
    }
    return formatLongDate(startKey, lang, timeZone) + ' – ' + formatLongDate(endKey, lang, timeZone);
  }
  if (a.year === b.year && a.month === b.month) {
    return a.year + '. ' + month(a) + ' ' + a.day + '–' + b.day + '.';
  }
  return formatLongDate(startKey, lang, timeZone) + ' – ' + formatLongDate(endKey, lang, timeZone);
}

/**
 * Validate bell rows in list order.
 * Each row: badTime, endBeforeStart, overlap (starts before the previous row ends).
 */
export function validateBells(bells) {
  const rows = [];
  let prevEnd = null;
  let ok = true;
  (bells || []).forEach((bell, index) => {
    const start = parseTime(bell && bell.start);
    const end = parseTime(bell && bell.end);
    const row = { index, badTime: start == null || end == null, endBeforeStart: false, overlap: false };
    if (!row.badTime && end <= start) row.endBeforeStart = true;
    if (!row.badTime && !row.endBeforeStart && prevEnd != null && start < prevEnd) row.overlap = true;
    if (row.badTime || row.endBeforeStart || row.overlap) ok = false;
    else prevEnd = end;
    rows.push(row);
  });
  return { ok, rows };
}

function tzOf(doc) {
  const tz = (doc && doc.timezone) || (doc && doc.timetable && doc.timetable.timezone);
  if (!tz) return DEFAULT_TZ;
  try {
    zonedParts(new Date(), tz);
    return tz;
  } catch (e) {
    return DEFAULT_TZ;
  }
}

function orderedBells(doc) {
  return [...(doc.bells || [])].sort((a, b) => a.period - b.period);
}

function subjectMap(doc) {
  const map = new Map();
  for (const s of doc.subjects || []) map.set(s.id, s);
  return map;
}

function saturdayOpen(doc) {
  if (!doc) return false;
  if (typeof doc.showSaturday === 'boolean') return doc.showSaturday;
  return !!(doc.timetable && doc.timetable.showSaturday);
}

/** Lessons that actually run on this weekday. Saturday is hidden when the switch is off. */
export function lessonsForWeekday(doc, weekday) {
  if (weekday === 7) return [];
  if (weekday === 6 && !saturdayOpen(doc)) return [];
  const bells = new Map(orderedBells(doc).map((b) => [b.period, b]));
  const subjects = subjectMap(doc);
  return (doc.lessons || []).filter((l) => l.day === weekday && bells.has(l.period) && subjects.has(l.subjectId));
}

export function hasAnyLesson(doc) {
  const bells = new Set((doc.bells || []).map((b) => b.period));
  const subjects = new Set((doc.subjects || []).map((s) => s.id));
  return (doc.lessons || []).some((l) => bells.has(l.period) && subjects.has(l.subjectId));
}

export function holidayOn(doc, dateKey) {
  for (const h of doc.holidays || []) {
    if (h && h.from && h.to && dateKey >= h.from && dateKey <= h.to) return h;
  }
  return null;
}

function viewOf(lesson, bell, endBell, subject) {
  const startMin = parseTime(bell.start);
  const endMin = parseTime(endBell.end);
  return {
    day: lesson.day,
    period: lesson.period,
    span: endBell === bell ? 1 : 2,
    subjectId: lesson.subjectId,
    name: subject.name || '',
    short: (subject.short || '').trim(),
    color: subject.color || 'slate',
    room: lesson.room || '',
    teacher: lesson.teacher || '',
    note: lesson.note || '',
    startMin,
    endMin,
    startSec: startMin * 60,
    endSec: endMin * 60,
    start: formatHM(startMin),
    end: formatHM(endMin)
  };
}

/** A/B week letter. Anchor Monday is week A; the next Monday is week B. */
export function weekCycleLetter(dateKey, anchorKey, timeZone = DEFAULT_TZ) {
  const anchor = typeof anchorKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(anchorKey) ? anchorKey : '2026-08-31';
  const start = startOfWeek(dateKey, 'mon', timeZone);
  const origin = startOfWeek(anchor, 'mon', timeZone);
  const weeks = Math.floor(dayDiff(origin, start) / 7);
  return ((weeks % 2) + 2) % 2 === 0 ? 'a' : 'b';
}

export function anchorForLetter(dateKey, letter, timeZone = DEFAULT_TZ) {
  const monday = startOfWeek(dateKey, 'mon', timeZone);
  return letter === 'b' ? addDays(monday, -7, timeZone) : monday;
}

function lessonOnCycle(lesson, doc, dateKey, timeZone) {
  if (!dateKey || doc.cycle !== 'ab') return true;
  const letter = weekCycleLetter(dateKey, doc.cycleAnchor, timeZone);
  const mark = lesson.weekCycle || 'all';
  return mark === 'all' || mark === letter;
}

function blockFromBell(bell, fields) {
  const startMin = parseTime(bell.start);
  const endMin = parseTime(bell.end);
  return {
    day: fields.day,
    period: bell.period,
    span: 1,
    subjectId: fields.subjectId || '',
    name: fields.name || '',
    short: fields.short || '',
    color: fields.color || 'slate',
    room: fields.room || '',
    teacher: fields.teacher || '',
    note: fields.note || '',
    override: fields.override || null,
    weekCycle: fields.weekCycle || 'all',
    startMin,
    endMin,
    startSec: startMin * 60,
    endSec: endMin * 60,
    start: formatHM(startMin),
    end: formatHM(endMin)
  };
}

function freeFrom(bells, blocks) {
  const covered = new Set();
  for (const b of blocks) {
    covered.add(b.period);
    if (b.span === 2) {
      const i = bells.findIndex((bell) => bell.period === b.period);
      if (i >= 0 && bells[i + 1]) covered.add(bells[i + 1].period);
    }
  }
  const free = [];
  for (const bell of bells) {
    if (covered.has(bell.period)) continue;
    const startMin = parseTime(bell.start);
    const endMin = parseTime(bell.end);
    if (startMin == null || endMin == null) continue;
    free.push({
      type: 'gap',
      period: bell.period,
      startMin,
      endMin,
      startSec: startMin * 60,
      endSec: endMin * 60,
      start: formatHM(startMin),
      end: formatHM(endMin)
    });
  }
  return free;
}

function applyOverrides(doc, weekday, dateKey, bells, blocks) {
  const list = (doc.overrides || []).filter((o) => o && o.date === dateKey);
  if (!list.length) return blocks;
  const byPeriod = new Map(bells.map((b) => [b.period, b]));
  const subjects = subjectMap(doc);
  let next = blocks.map((b) => ({ ...b }));
  for (const o of list) {
    next = next.filter((b) => {
      if (b.period === o.period) return false;
      if (b.span === 2) {
        const i = bells.findIndex((bell) => bell.period === b.period);
        const follower = bells[i + 1];
        if (follower && follower.period === o.period) {
          const bell = byPeriod.get(b.period);
          b.endMin = parseTime(bell.end);
          b.endSec = b.endMin * 60;
          b.end = formatHM(b.endMin);
          b.span = 1;
        }
      }
      return true;
    });
    if (o.type === 'cancelled') continue;
    const dest = o.type === 'moved' ? o.toPeriod : o.period;
    const bell = byPeriod.get(dest);
    if (!bell) continue;
    next = next.filter((b) => b.period !== dest);
    const sourceLesson = (doc.lessons || []).find((l) => l.day === weekday && l.period === o.period);
    const sourceSubject = sourceLesson ? subjects.get(sourceLesson.subjectId) : null;
    const named = (o.subject || '').trim();
    next.push(blockFromBell(bell, {
      day: weekday,
      subjectId: sourceLesson ? sourceLesson.subjectId : '',
      name: named || (sourceSubject ? sourceSubject.name : ''),
      short: named ? named.slice(0, 4) : (sourceSubject ? sourceSubject.short : ''),
      color: sourceSubject ? sourceSubject.color : 'slate',
      room: o.room != null && String(o.room).trim() !== '' ? String(o.room) : (sourceLesson ? sourceLesson.room : ''),
      teacher: o.teacher != null && String(o.teacher).trim() !== '' ? String(o.teacher) : (sourceLesson ? sourceLesson.teacher : ''),
      note: o.note || '',
      override: o.type,
      weekCycle: sourceLesson ? (sourceLesson.weekCycle || 'all') : 'all'
    }));
  }
  next.sort((a, b) => a.startMin - b.startMin);
  return next;
}

/**
 * Lesson blocks for one weekday. A span of 2 runs from the first bell's start
 * to the next bell's end, including the gap, so a double lesson is not a break.
 * Pass dateKey to apply A/B weeks and one-date overrides.
 */
export function dayPlan(doc, weekday, dateKey) {
  const bells = orderedBells(doc);
  const valid = validateBells(bells);
  if (!valid.ok) return { ok: false, blocks: [], free: [], bells, letter: null };
  const timeZone = tzOf(doc);
  const byPeriod = new Map(bells.map((b) => [b.period, b]));
  const subjects = subjectMap(doc);
  const letter = dateKey ? weekCycleLetter(dateKey, doc.cycleAnchor, timeZone) : null;
  const lessons = lessonsForWeekday(doc, weekday)
    .filter((lesson) => lessonOnCycle(lesson, doc, dateKey, timeZone))
    .slice()
    .sort((a, b) => a.period - b.period);
  const covered = new Set();
  const blocks = [];
  for (const lesson of lessons) {
    if (covered.has(lesson.period)) continue;
    const bell = byPeriod.get(lesson.period);
    const subject = subjects.get(lesson.subjectId);
    if (!bell || !subject) continue;
    let endBell = bell;
    if (lesson.span === 2) {
      const idx = bells.findIndex((b) => b.period === lesson.period);
      const next = bells[idx + 1];
      const taken = lessons.some((l) => l !== lesson && l.period === (next && next.period));
      if (next && !taken) {
        endBell = next;
        covered.add(next.period);
      }
    }
    covered.add(lesson.period);
    const view = viewOf(lesson, bell, endBell, subject);
    if (view.startMin == null || view.endMin == null) continue;
    view.weekCycle = lesson.weekCycle || 'all';
    view.override = null;
    blocks.push(view);
  }
  blocks.sort((a, b) => a.startMin - b.startMin);
  const planned = dateKey ? applyOverrides(doc, weekday, dateKey, bells, blocks) : blocks;
  return { ok: true, blocks: planned, free: freeFrom(bells, planned), bells, letter };
}

export function interleave(blocks, free) {
  const items = [];
  for (let i = 0; i < blocks.length; i++) {
    items.push({ type: 'lesson', block: blocks[i] });
    const nxt = blocks[i + 1];
    if (!nxt) break;
    const between = (free || []).filter((g) => g.startMin >= blocks[i].endMin && g.endMin <= nxt.startMin);
    if (between.length) {
      if (between[0].startMin > blocks[i].endMin) {
        items.push({ type: 'break', minutes: between[0].startMin - blocks[i].endMin });
      }
      for (const g of between) items.push({ type: 'gap', slot: g });
      const last = between[between.length - 1];
      if (nxt.startMin > last.endMin) items.push({ type: 'break', minutes: nxt.startMin - last.endMin });
    } else if (nxt.startMin > blocks[i].endMin) {
      items.push({ type: 'break', minutes: nxt.startMin - blocks[i].endMin });
    }
  }
  return items;
}

function nextSchool(doc, fromKey, timeZone) {
  for (let i = 1; i <= 370; i++) {
    const dateKey = addDays(fromKey, i, timeZone);
    const weekday = zonedParts(dateKeyToUtcNoon(dateKey), timeZone).weekday;
    if (holidayOn(doc, dateKey)) continue;
    const plan = dayPlan(doc, weekday, dateKey);
    if (!plan.ok || !plan.blocks.length) continue;
    return { dateKey, weekday, blocks: plan.blocks, free: plan.free };
  }
  return null;
}

function progress(nowSec, startSec, endSec) {
  if (endSec <= startSec) return 0;
  return Math.min(1, Math.max(0, (nowSec - startSec) / (endSec - startSec)));
}

/**
 * Today state machine.
 * kind: empty | invalid | off | before | now | break | after
 */
export function computeDay(doc, date) {
  const timeZone = tzOf(doc);
  const parts = zonedParts(date, timeZone);
  const base = {
    kind: 'empty',
    parts,
    timeZone,
    weekday: parts.weekday,
    dateKey: parts.dateKey,
    holiday: null,
    offReason: null,
    daysUntil: null,
    nextSchool: null,
    blocks: [],
    free: [],
    current: null,
    next: null,
    later: [],
    past: [],
    progress: null,
    countdownSec: 0,
    nextInSec: 0,
    summary: null,
    freeNow: null,
    letter: null
  };
  if (!hasAnyLesson(doc)) return base;

  const plan = dayPlan(doc, parts.weekday, parts.dateKey);
  if (!plan.ok) return { ...base, kind: 'invalid', letter: null };

  const holiday = holidayOn(doc, parts.dateKey);
  if (holiday || !plan.blocks.length) {
    const upcoming = nextSchool(doc, parts.dateKey, timeZone);
    const unfiltered = lessonsForWeekday(doc, parts.weekday);
    let offReason = holiday ? 'holiday' : 'no-lessons';
    if (!holiday && unfiltered.length && doc.cycle === 'ab') offReason = 'cycle';
    else if (!holiday && unfiltered.length && (doc.overrides || []).some((o) => o.date === parts.dateKey)) offReason = 'cancelled';
    return {
      ...base,
      kind: 'off',
      holiday,
      offReason,
      letter: plan.letter,
      daysUntil: upcoming ? dayDiff(parts.dateKey, upcoming.dateKey) : null,
      nextSchool: upcoming,
      blocks: plan.blocks,
      free: plan.free
    };
  }

  const nowSec = parts.seconds;
  const blocks = plan.blocks;
  const first = blocks[0];
  const last = blocks[blocks.length - 1];
  const firstBell = plan.bells[0];
  const firstBellStart = firstBell ? parseTime(firstBell.start) * 60 : first.startSec;
  const summary = { count: blocks.length, end: last.end, endMin: last.endMin };

  const finish = (partial) => ({
    ...base,
    blocks,
    free: plan.free,
    summary,
    letter: plan.letter,
    ...partial
  });

  if (nowSec >= last.endSec) {
    const upcoming = nextSchool(doc, parts.dateKey, timeZone);
    return finish({
      kind: 'after',
      daysUntil: upcoming ? dayDiff(parts.dateKey, upcoming.dateKey) : null,
      nextSchool: upcoming,
      past: blocks,
      next: upcoming ? upcoming.blocks[0] : null,
      later: upcoming ? upcoming.blocks.slice(1) : []
    });
  }

  if (nowSec < first.startSec && nowSec < firstBellStart) {
    const window = 60 * 60;
    return finish({
      kind: 'before',
      next: first,
      later: blocks.slice(1),
      countdownSec: first.startSec - nowSec,
      nextInSec: first.startSec - nowSec,
      progress: {
        ratio: progress(nowSec, first.startSec - window, first.startSec),
        start: formatHM(Math.max(0, Math.floor((first.startSec - window) / 60))),
        end: first.start
      }
    });
  }

  const current = blocks.find((b) => nowSec >= b.startSec && nowSec < b.endSec);
  if (current) {
    const next = blocks.find((b) => b.startSec >= current.endSec) || null;
    return finish({
      kind: 'now',
      current,
      next,
      later: next ? blocks.filter((b) => b.startSec > next.startSec) : [],
      past: blocks.filter((b) => b.endSec <= nowSec),
      countdownSec: current.endSec - nowSec,
      nextInSec: next ? next.startSec - nowSec : 0,
      progress: { ratio: progress(nowSec, current.startSec, current.endSec), start: current.start, end: current.end }
    });
  }

  /* Break, or a free period after the bells have started. */
  const prev = [...blocks].reverse().find((b) => b.endSec <= nowSec) || null;
  const next = blocks.find((b) => b.startSec > nowSec);
  const winStart = prev ? prev.endSec : firstBellStart;
  const winEnd = next ? next.startSec : last.endSec;
  const freeNow = plan.free.find((g) => nowSec >= g.startSec && nowSec < g.endSec) || null;
  const later = next ? blocks.filter((b) => b.startSec > next.startSec) : [];
  return finish({
    kind: 'break',
    next,
    later,
    past: blocks.filter((b) => b.endSec <= nowSec),
    countdownSec: Math.max(0, winEnd - nowSec),
    nextInSec: next ? next.startSec - nowSec : 0,
    progress: {
      ratio: progress(nowSec, winStart, winEnd),
      start: formatHM(Math.floor(winStart / 60)),
      end: formatHM(Math.floor(winEnd / 60))
    },
    freeNow
  });
}
