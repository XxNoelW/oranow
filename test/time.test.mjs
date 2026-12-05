import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addDays,
  anchorForLetter,
  computeDay,
  dayDiff,
  formatCountdown,
  formatHM,
  parseTime,
  startOfWeek,
  validateBells,
  weekCycleLetter,
  zonedParts
} from '../js/time.js';
import { hungarianBells } from '../js/model.js';

function subjects() {
  return ['hun', 'math', 'hist', 'eng', 'bio', 'pe', 'form', 'phys'].map((id) => ({
    id, name: id, short: id.slice(0, 3), color: 'slate', room: '', teacher: ''
  }));
}

function lesson(day, period, subjectId, extra) {
  return { day, period, subjectId, room: '12', teacher: 'Nagy', note: '', span: 1, weekCycle: 'all', ...extra };
}

function timetable(extra) {
  return {
    timezone: 'Europe/Budapest',
    showSaturday: false,
    cycle: 'weekly',
    cycleAnchor: '2026-08-31',
    bells: hungarianBells(),
    subjects: subjects(),
    lessons: [
      lesson(3, 1, 'hun'), lesson(3, 2, 'math'), lesson(3, 3, 'hist'), lesson(3, 4, 'eng'),
      lesson(3, 5, 'bio'), lesson(3, 6, 'pe'), lesson(3, 7, 'form'),
      lesson(4, 1, 'phys'),
      lesson(1, 1, 'math'), lesson(1, 2, 'hun'), lesson(1, 3, 'eng')
    ],
    holidays: [{ id: 'h', label: 'Téli szünet', from: '2026-12-21', to: '2027-01-03' }],
    overrides: [],
    ...extra
  };
}

describe('clock', () => {
  it('parses and formats 24-hour times without a leading hour zero', () => {
    assert.equal(parseTime('08:05'), 485);
    assert.equal(parseTime('8:05'), 485);
    assert.equal(parseTime('8:5'), null);
    assert.equal(parseTime('24:00'), null);
    assert.equal(formatHM(485), '8:05');
    assert.equal(formatCountdown(1340), '22:20');
    assert.equal(formatCountdown(400), '06:40');
  });

  it('reads Europe/Budapest wall time across DST, not the host zone', () => {
    const winter = zonedParts(new Date('2026-12-09T09:12:40Z'));
    assert.equal(winter.hour, 10);
    assert.equal(winter.minute, 12);
    assert.equal(winter.second, 40);
    assert.equal(winter.weekday, 3);
    assert.equal(winter.dateKey, '2026-12-09');
    const summer = zonedParts(new Date('2026-06-15T08:00:00Z'));
    assert.equal(summer.hour, 10);
    assert.equal(summer.dateKey, '2026-06-15');
    const winterTen = zonedParts(new Date('2026-12-09T09:00:00Z'));
    assert.equal(winterTen.minutes, summer.minutes);
  });

  it('keeps week math on calendar dates', () => {
    assert.equal(startOfWeek('2026-12-09', 'mon'), '2026-12-07');
    assert.equal(startOfWeek('2026-12-09', 'sun'), '2026-12-06');
    assert.equal(dayDiff('2026-12-23', '2027-01-04'), 12);
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  });
});

describe('bells', () => {
  it('accepts the template and flags an end before the start or an overlap', () => {
    assert.equal(validateBells(hungarianBells()).ok, true);
    const bad = hungarianBells().map((b) => ({ ...b }));
    bad[4] = { ...bad[4], end: '11:35' };
    const end = validateBells(bad);
    assert.equal(end.ok, false);
    assert.equal(end.rows[4].endBeforeStart, true);
    const overlap = hungarianBells().map((b) => ({ ...b }));
    overlap[1] = { ...overlap[1], start: '08:40' };
    assert.equal(validateBells(overlap).rows[1].overlap, true);
  });
});

describe('today state', () => {
  const doc = timetable();

  it('matches the design clock during history', () => {
    const state = computeDay(doc, new Date('2026-12-09T09:12:40Z'));
    assert.equal(state.kind, 'now');
    assert.equal(state.current.subjectId, 'hist');
    assert.equal(formatCountdown(state.countdownSec), '22:20');
    assert.ok(Math.abs(state.progress.ratio - 1360 / 2700) < 0.001);
    assert.equal(Math.ceil(state.nextInSec / 60), 33);
    assert.equal(state.next.subjectId, 'eng');
    assert.equal(state.past.length, 2);
    assert.equal(state.summary.count, 7);
    assert.equal(state.summary.end, '14:15');
  });

  it('is a break between history and English', () => {
    const state = computeDay(doc, new Date('2026-12-09T09:38:20Z'));
    assert.equal(state.kind, 'break');
    assert.equal(formatCountdown(state.countdownSec), '06:40');
    assert.ok(Math.abs(state.progress.ratio - 1 / 3) < 0.001);
    assert.equal(state.next.room, '12');
  });

  it('is before school, then after school with tomorrow', () => {
    const before = computeDay(doc, new Date('2026-12-09T06:30:00Z'));
    assert.equal(before.kind, 'before');
    assert.equal(before.next.subjectId, 'hun');
    assert.equal(formatCountdown(before.countdownSec), '30:00');
    const after = computeDay(doc, new Date('2026-12-09T14:20:00Z'));
    assert.equal(after.kind, 'after');
    assert.equal(after.nextSchool.dateKey, '2026-12-10');
    assert.equal(after.next.subjectId, 'phys');
  });

  it('uses the holiday range and counts days until the next real school day', () => {
    const state = computeDay(doc, new Date('2026-12-23T09:00:00Z'));
    assert.equal(state.kind, 'off');
    assert.equal(state.offReason, 'holiday');
    assert.equal(state.holiday.label, 'Téli szünet');
    assert.equal(state.daysUntil, 12);
    assert.equal(state.nextSchool.dateKey, '2027-01-04');
    assert.equal(state.nextSchool.weekday, 1);
  });

  it('treats a weekday with no lessons as no school, and an empty timetable as first run', () => {
    const saturday = computeDay(doc, new Date('2026-12-05T09:00:00Z'));
    assert.equal(saturday.kind, 'off');
    assert.equal(saturday.offReason, 'no-lessons');
    assert.equal(saturday.nextSchool.dateKey, '2026-12-07');
    const empty = computeDay(timetable({ lessons: [] }), new Date('2026-12-09T09:12:40Z'));
    assert.equal(empty.kind, 'empty');
  });

  it('refuses to pretend a class is running when the bells are invalid', () => {
    const bells = hungarianBells().map((b) => ({ ...b }));
    bells[4] = { ...bells[4], end: '11:35' };
    const state = computeDay(timetable({ bells }), new Date('2026-12-09T09:12:40Z'));
    assert.equal(state.kind, 'invalid');
  });

  it('keeps a double lesson going through the gap, and treats a hole as a break', () => {
    const lessons = [
      lesson(3, 3, 'hist', { span: 2 }),
      lesson(3, 5, 'bio')
    ];
    const doubled = computeDay(timetable({ lessons }), new Date('2026-12-09T09:38:20Z'));
    assert.equal(doubled.kind, 'now');
    assert.equal(doubled.current.span, 2);
    assert.equal(doubled.current.end, '11:30');
    const hole = computeDay(timetable({
      lessons: [lesson(3, 2, 'math'), lesson(3, 4, 'eng')]
    }), new Date('2026-12-09T09:00:00Z'));
    assert.equal(hole.kind, 'break');
    assert.equal(hole.freeNow.period, 3);
    assert.equal(hole.next.subjectId, 'eng');
  });
});

describe('A/B weeks and exceptions', () => {
  it('shows only the current letter, and can anchor this week as B', () => {
    const doc = timetable({
      cycle: 'ab',
      cycleAnchor: '2026-08-31',
      lessons: [
        lesson(3, 1, 'math', { weekCycle: 'a' }),
        lesson(3, 1, 'hist', { weekCycle: 'b' })
      ]
    });
    const letter = weekCycleLetter('2026-12-09', '2026-08-31');
    const state = computeDay(doc, new Date('2026-12-09T06:30:00Z'));
    assert.equal(state.kind, 'before');
    assert.equal(state.letter, letter);
    assert.equal(state.next.subjectId, letter === 'a' ? 'math' : 'hist');
    const flipped = letter === 'a' ? 'b' : 'a';
    const other = timetable({ ...doc, cycleAnchor: anchorForLetter('2026-12-09', flipped) });
    assert.equal(computeDay(other, new Date('2026-12-09T06:30:00Z')).next.subjectId, flipped === 'a' ? 'math' : 'hist');
  });

  it('cancels or substitutes a single date without changing the stored week', () => {
    const doc = timetable({
      overrides: [{ id: 'o', date: '2026-12-09', period: 3, type: 'substitute', subject: 'Múzeum', room: 'aula', teacher: '', note: '' }]
    });
    const state = computeDay(doc, new Date('2026-12-09T09:12:40Z'));
    assert.equal(state.current.name, 'Múzeum');
    assert.equal(state.current.room, 'aula');
    assert.equal(state.current.override, 'substitute');
    const cancelled = timetable({
      overrides: [3, 1, 2, 4, 5, 6, 7].map((period) => ({ id: 'c' + period, date: '2026-12-09', period, type: 'cancelled' }))
    });
    const off = computeDay(cancelled, new Date('2026-12-09T09:12:40Z'));
    assert.equal(off.kind, 'off');
    assert.equal(off.offReason, 'cancelled');
  });
});
