import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildIcs, zonedStamp } from '../js/ics.js';
import { hungarianBells } from '../js/model.js';

describe('ics', () => {
  it('converts a Budapest winter lesson to UTC', () => {
    assert.equal(zonedStamp('2026-12-09', 8 * 60, 'Europe/Budapest'), '20261209T070000Z');
    assert.equal(zonedStamp('2026-06-15', 8 * 60, 'Europe/Budapest'), '20260615T060000Z');
  });

  it('exports a real event and skips a holiday', () => {
    const text = buildIcs({
      name: '8.B',
      timezone: 'Europe/Budapest',
      showSaturday: false,
      cycle: 'weekly',
      bells: hungarianBells(),
      subjects: [{ id: 'math', name: 'Matematika', short: 'Mat', color: 'sky', room: '12', teacher: 'Nagy' }],
      lessons: [{ day: 3, period: 1, subjectId: 'math', room: '12. terem', teacher: 'Nagy', note: '', span: 1, weekCycle: 'all' }],
      holidays: [{ id: 'h', label: 'Téli szünet', from: '2026-12-21', to: '2027-01-03' }],
      overrides: []
    }, new Date('2026-12-09T08:00:00Z'), 4);
    assert.match(text, /BEGIN:VCALENDAR/);
    assert.match(text, /SUMMARY:Matematika/);
    assert.match(text, /LOCATION:12\. terem/);
    assert.match(text, /DTSTART:20261209T070000Z/);
    assert.equal(text.includes('DTSTART:20261223T'), false);
    assert.equal(text.includes('DTSTART:20261230T'), false);
  });
});
