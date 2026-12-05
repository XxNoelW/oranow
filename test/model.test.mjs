import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  activeTimetable,
  addTimetable,
  applyTemplate,
  createDefault,
  hungarianBells,
  moveBell,
  removeBell,
  upsertDue,
  upsertLesson,
  validateImport
} from '../js/model.js';

function flat(extra) {
  return {
    version: 1,
    timetable: { name: '8.B', timezone: 'Europe/Budapest', weekStart: 'mon', showSaturday: false },
    bells: hungarianBells(),
    subjects: [{ id: 'math', name: 'Matematika', short: 'Mat', color: 'sky', room: '12', teacher: 'Nagy' }],
    lessons: [{ day: 1, period: 1, subjectId: 'math', room: '12', teacher: 'Nagy', note: 'könyv', span: 1 }],
    holidays: [],
    settings: { lang: 'hu', theme: 'auto' },
    ...extra
  };
}

describe('import', () => {
  it('wraps a phase-1 document and keeps typed names', () => {
    const result = validateImport(flat());
    assert.equal(result.ok, true);
    assert.equal(result.doc.version, 2);
    const tt = activeTimetable(result.doc);
    assert.equal(tt.name, '8.B');
    assert.equal(tt.lessons[0].note, 'könyv');
    assert.equal(tt.bells[0].start, '08:00');
    assert.equal(result.doc.settings.sync, false);
  });

  it('rejects a broken file and accepts a second timetable plus homework', () => {
    assert.equal(validateImport({ version: 1, bells: [] }).ok, false);
    assert.equal(validateImport({ version: 9 }).ok, false);
    const base = validateImport(flat()).doc;
    const second = activeTimetable(createDefault());
    second.id = 'other';
    second.name = 'Második';
    second.dueItems = [{ id: 'd1', title: 'Fogalmazás', subjectId: 'math', due: '2026-12-09', kind: 'homework', done: false, note: '' }];
    base.timetables.push(second);
    base.activeId = 'other';
    const again = validateImport(base);
    assert.equal(again.ok, true);
    assert.equal(again.doc.timetables.length, 2);
    assert.equal(again.doc.activeId, 'other');
    assert.equal(again.doc.timetables[1].dueItems[0].title, 'Fogalmazás');
  });

  it('rejects a lesson that points at an unknown subject', () => {
    const bad = flat({ lessons: [{ day: 1, period: 1, subjectId: 'nope', room: '', teacher: '', note: '', span: 1 }] });
    assert.equal(validateImport(bad).ok, false);
  });
});

describe('edits', () => {
  it('moves a bell and takes its lesson with it', () => {
    const tt = activeTimetable(validateImport(flat()).doc);
    assert.equal(moveBell(tt, 2, -1), true);
    assert.equal(tt.bells[0].start, '08:55');
    assert.equal(tt.lessons.find((l) => l.subjectId === 'math').period, 2);
  });

  it('removes a period and renumbers the rest', () => {
    const tt = activeTimetable(validateImport(flat()).doc);
    removeBell(tt, 1);
    assert.equal(tt.bells[0].period, 1);
    assert.equal(tt.bells[0].start, '08:55');
    assert.equal(tt.lessons.length, 0);
  });

  it('stores a due item and caps timetables at two', () => {
    const env = createDefault();
    const tt = activeTimetable(env);
    const due = upsertDue(tt, { title: 'Szódolgozat', due: '2026-12-10', kind: 'test' });
    assert.equal(due.ok, true);
    assert.equal(tt.dueItems[0].kind, 'test');
    assert.equal(addTimetable(env).ok, true);
    assert.equal(addTimetable(env).ok, false);
    assert.equal(env.timetables.length, 2);
  });

  it('places an A-week and a B-week lesson in the same slot', () => {
    const tt = activeTimetable(createDefault());
    tt.subjects.push({ id: 'math', name: 'Matematika', short: 'Mat', color: 'sky', room: '', teacher: '' });
    tt.subjects.push({ id: 'hist', name: 'Történelem', short: 'Tör', color: 'orange', room: '', teacher: '' });
    assert.equal(upsertLesson(tt, { day: 1, period: 1, subjectId: 'math', weekCycle: 'a' }).ok, true);
    assert.equal(upsertLesson(tt, { day: 1, period: 1, subjectId: 'hist', weekCycle: 'b' }).ok, true);
    assert.equal(tt.lessons.length, 2);
  });

  it('labels the shortened template as 35-minute periods', () => {
    const tt = activeTimetable(createDefault());
    applyTemplate(tt, 'short');
    assert.equal(tt.bells.length, 7);
    assert.equal(tt.bells[0].end, '08:35');
    applyTemplate(tt, 'empty');
    assert.equal(tt.bells.length, 0);
  });
});
