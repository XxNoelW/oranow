import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { activeTimetable, createDefault, removeSpecial, specialOn, upsertDue, upsertSpecial, validateImport } from '../js/model.js';

describe('special days', () => {
  it('adds, finds and removes a school trip', () => {
    const env = createDefault();
    const tt = activeTimetable(env);
    const res = upsertSpecial(tt, { title: 'School trip', from: '2026-12-10', to: '2026-12-11', kind: 'trip' });
    assert.equal(res.ok, true);
    assert.equal(specialOn(tt, '2026-12-11').length, 1);
    assert.equal(specialOn(tt, '2026-12-12').length, 0);
    removeSpecial(tt, res.item.id);
    assert.equal(tt.specialDays.length, 0);
  });

  it('rejects a missing title, a bad date and a backwards range', () => {
    const tt = activeTimetable(createDefault());
    assert.equal(upsertSpecial(tt, { title: '', from: '2026-12-10' }).code, 'title');
    assert.equal(upsertSpecial(tt, { title: 'x', from: 'soon' }).code, 'date');
    assert.equal(upsertSpecial(tt, { title: 'x', from: '2026-12-10', to: '2026-12-01' }).code, 'range');
    const one = upsertSpecial(tt, { title: 'Sports day', from: '2026-12-10', kind: 'weird' });
    assert.equal(one.item.to, '2026-12-10');
    assert.equal(one.item.kind, 'other');
  });

  it('survives a save and reload, with homework and tests kept apart', () => {
    const env = createDefault();
    const tt = activeTimetable(env);
    upsertSpecial(tt, { title: 'Museum visit', from: '2026-12-15', kind: 'event' });
    upsertDue(tt, { title: 'Workbook p. 42', due: '2026-12-08', kind: 'homework' });
    upsertDue(tt, { title: 'Fractions', due: '2026-12-09', kind: 'test' });
    const back = validateImport(JSON.parse(JSON.stringify(env)));
    assert.equal(back.ok, true);
    const again = activeTimetable(back.doc);
    assert.equal(again.specialDays[0].title, 'Museum visit');
    assert.deepEqual(again.dueItems.map((d) => d.kind).sort(), ['homework', 'test']);
  });

  it('refuses a broken special day on import', () => {
    const env = createDefault();
    env.timetables[0].specialDays = [{ title: 'x', from: '2026-12-10', to: '2026-12-01' }];
    assert.equal(validateImport(env).ok, false);
  });
});

describe('language', () => {
  it('starts in English', () => {
    assert.equal(createDefault().settings.lang, 'en');
  });

  it('moves old automatic Hungarian to English, but keeps Hungarian someone picked', () => {
    const old = createDefault();
    old.settings = { lang: 'hu', theme: 'auto' };
    assert.equal(validateImport(old).doc.settings.lang, 'en');
    const picked = createDefault();
    picked.settings = { lang: 'hu', langPicked: true, theme: 'auto' };
    assert.equal(validateImport(picked).doc.settings.lang, 'hu');
  });
});
