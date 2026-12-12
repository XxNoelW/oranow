import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { activeTimetable, createDefault, removeAbsence, toggleMadeUp, upsertAbsence, upsertLesson, upsertSubject, validateImport } from '../js/model.js';
import { missedLessons } from '../js/planner.js';

function withLessons() {
  const tt = activeTimetable(createDefault());
  const math = upsertSubject(tt, { name: 'Math', color: 'teal' }).subject;
  for (let day = 1; day <= 5; day++) upsertLesson(tt, { day, period: 1, subjectId: math.id });
  return tt;
}

describe('absences', () => {
  it('adds, edits and removes an absence', () => {
    const tt = withLessons();
    const res = upsertAbsence(tt, { from: '2026-12-07', to: '2026-12-08', note: 'sick' });
    assert.equal(res.ok, true);
    assert.equal(tt.absences.length, 1);
    upsertAbsence(tt, { id: res.item.id, from: '2026-12-07', to: '2026-12-09', note: 'flu' });
    assert.equal(tt.absences.length, 1);
    assert.equal(tt.absences[0].note, 'flu');
    removeAbsence(tt, res.item.id);
    assert.equal(tt.absences.length, 0);
  });

  it('rejects a bad date and a backwards range', () => {
    const tt = withLessons();
    assert.equal(upsertAbsence(tt, { from: 'soon' }).code, 'date');
    assert.equal(upsertAbsence(tt, { from: '2026-12-09', to: '2026-12-08' }).code, 'range');
  });

  it('lists missed lessons on school days only, and ticks them off', () => {
    const tt = withLessons();
    const a = upsertAbsence(tt, { from: '2026-12-11', to: '2026-12-14' }).item; // Fri..Mon
    const days = missedLessons(tt, a);
    assert.deepEqual(days.map((d) => d.date), ['2026-12-11', '2026-12-14']);
    assert.equal(days[0].lessons[0].name, 'Math');
    const key = days[0].lessons[0].key;
    toggleMadeUp(tt, a.id, key);
    assert.deepEqual(tt.absences[0].madeUp, [key]);
    toggleMadeUp(tt, a.id, key);
    assert.deepEqual(tt.absences[0].madeUp, []);
    toggleMadeUp(tt, a.id, 'nonsense');
    assert.deepEqual(tt.absences[0].madeUp, []);
  });

  it('drops ticks outside a shortened range', () => {
    const tt = withLessons();
    const a = upsertAbsence(tt, { from: '2026-12-07', to: '2026-12-08' }).item;
    toggleMadeUp(tt, a.id, '2026-12-08|1');
    toggleMadeUp(tt, a.id, '2026-12-07|1');
    upsertAbsence(tt, { id: a.id, from: '2026-12-07', to: '2026-12-07' });
    assert.deepEqual(tt.absences[0].madeUp, ['2026-12-07|1']);
  });

  it('survives export and import', () => {
    const env = createDefault();
    const tt = activeTimetable(env);
    upsertAbsence(tt, { from: '2026-12-07', note: 'dentist' });
    const back = validateImport(JSON.parse(JSON.stringify(env)));
    assert.equal(back.ok, true);
    assert.equal(activeTimetable(back.doc || back.value || back.data).absences[0].note, 'dentist');
  });
});
