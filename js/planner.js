/* Planner: homework (hand-in dates), the test calendar, and special days (trips, events). */
import { COLORS, specialOn } from './model.js';
import { addDays, dateKeyToUtcNoon, dayDiff, dayPlan, holidayOn, zonedParts } from './time.js';
import { esc } from './views.js';

const SHORT = { 1: 'day.mon.short', 2: 'day.tue.short', 3: 'day.wed.short', 4: 'day.thu.short', 5: 'day.fri.short', 6: 'day.sat.short', 7: 'day.sun.short' };
export const SPECIAL_COLORS = { trip: 'teal', event: 'plum', noschool: 'gold', other: 'slate' };

function ico(name, cls) {
  return `<svg class="${cls || 'icon'}" aria-hidden="true"><use href="icons.svg#${name}"/></svg>`;
}

function locale() {
  return document.documentElement.lang === 'hu' ? 'hu-HU' : 'en-GB';
}

function subjectOf(tt, id) {
  return (tt.subjects || []).find((item) => item.id === id) || null;
}

function colorVar(color) {
  return `--sc:var(--ora-sc-${COLORS.includes(color) ? color : 'slate'})`;
}

/** "Mon 8 Dec" */
export function shortDate(key) {
  return new Intl.DateTimeFormat(locale(), { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(dateKeyToUtcNoon(key));
}

/** "today", "tomorrow", "in 3 days", "2 days late" */
export function relative(t, todayKey, key, late) {
  const diff = dayDiff(todayKey, key);
  if (diff === 0) return t('pl.rel.today');
  if (diff === 1) return t('pl.rel.tomorrow');
  if (diff === -1) return t(late ? 'pl.rel.late1' : 'pl.rel.yesterday');
  if (diff > 1) return t('pl.rel.in', diff);
  return t(late ? 'pl.rel.late' : 'pl.rel.ago', -diff);
}

function monthStart(todayKey, offset) {
  const [y, m] = todayKey.split('-').map(Number);
  const index = y * 12 + (m - 1) + offset;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return { year, month, key: `${year}-${String(month).padStart(2, '0')}-01` };
}

function weekdayOf(key) {
  const day = dateKeyToUtcNoon(key).getUTCDay();
  return day === 0 ? 7 : day;
}

/**
 * A month grid. marks(dateKey) returns { cls, dots: [color], label } for a day.
 * Tapping a day sends data-act="cal-pick" with the calendar's name and the date.
 */
function monthCalendar(t, opts) {
  const { name, todayKey, offset, weekStart, marks, readOnly, title, pickLabel } = opts;
  const first = monthStart(todayKey, offset);
  const days = new Date(Date.UTC(first.year, first.month, 0)).getUTCDate();
  const startDay = weekStart === 'sun' ? 7 : 1;
  const order = [];
  for (let i = 0; i < 7; i++) order.push(((startDay - 1 + i) % 7) + 1);
  const lead = (weekdayOf(first.key) - startDay + 7) % 7;
  const label = new Intl.DateTimeFormat(locale(), { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(dateKeyToUtcNoon(first.key));
  const heads = order.map((w) => `<span class="cal-wd" aria-hidden="true">${esc(t(SHORT[w]))}</span>`).join('');
  let cells = '';
  for (let i = 0; i < lead; i++) cells += '<span class="cal-blank" aria-hidden="true"></span>';
  for (let d = 1; d <= days; d++) {
    const key = addDays(first.key, d - 1, 'UTC');
    const mark = marks(key) || {};
    const dots = (mark.dots || []).slice(0, 3).map((color) => `<i style="${colorVar(color)}"></i>`).join('');
    const cls = ['cal-day', key === todayKey ? 'is-today' : '', key < todayKey ? 'is-past' : '', mark.cls || ''].filter(Boolean).join(' ');
    const aria = `${shortDate(key)}${mark.label ? ' – ' + mark.label : ''}${readOnly ? '' : '. ' + pickLabel}`;
    cells += `<button type="button" class="${cls}" ${mark.style ? `style="${mark.style}"` : ''} data-act="cal-pick" data-cal="${name}" data-date="${key}" aria-label="${esc(aria)}" ${readOnly ? 'disabled' : ''}><span class="n">${d}</span><span class="dots">${dots}</span></button>`;
  }
  return `<div class="cal" aria-label="${esc(title)}">
    <div class="cal-head"><button class="btn btn-ghost icon-btn sm" type="button" data-act="cal-month" data-cal="${name}" data-dir="-1" aria-label="${esc(t('pl.prevmonth'))}">${ico('i-arrow-left', 'icon icon-sm')}</button><b class="cal-title">${esc(label)}</b>${offset !== 0 ? `<button class="btn btn-ghost btn-sm" type="button" data-act="cal-month" data-cal="${name}" data-dir="0">${esc(t('pl.thismonth'))}</button>` : ''}<button class="btn btn-ghost icon-btn sm" type="button" data-act="cal-month" data-cal="${name}" data-dir="1" aria-label="${esc(t('pl.nextmonth'))}">${ico('i-arrow', 'icon icon-sm')}</button></div>
    <div class="cal-grid">${heads}${cells}</div>
  </div>`;
}

function subjectTag(tt, id) {
  const sub = subjectOf(tt, id);
  return sub ? `<span class="pl-sub" style="${colorVar(sub.color)}">${esc(sub.name)}</span>` : '';
}

function homeworkRow(t, tt, item, todayKey, readOnly) {
  const late = !item.done && item.due < todayKey;
  const when = `${t('pl.handin')} ${shortDate(item.due)} · ${relative(t, todayKey, item.due, !item.done)}`;
  return `<div class="pl-row${item.done ? ' is-done' : ''}${late ? ' is-late' : ''}">
    <input type="checkbox" data-act="due-toggle" data-id="${esc(item.id)}" ${item.done ? 'checked' : ''} ${readOnly ? 'disabled' : ''} aria-label="${esc(t('pl.markdone', item.title))}">
    <div class="pl-main"><b class="pl-title">${esc(item.title)}</b><div class="pl-meta">${subjectTag(tt, item.subjectId)}<span class="${late ? 'pl-late' : ''}">${esc(when)}</span></div>${item.note ? `<p class="pl-note">${esc(item.note)}</p>` : ''}</div>
    ${readOnly ? '' : `<button class="btn btn-ghost icon-btn sm" type="button" data-act="due-edit" data-id="${esc(item.id)}" aria-label="${esc(t('pl.edit', item.title))}">${ico('i-pencil', 'icon icon-sm')}</button>`}
  </div>`;
}

function homeworkTab(t, tt, todayKey, ui, readOnly) {
  const items = (tt.dueItems || []).filter((d) => d.kind !== 'test').sort((a, b) => a.due.localeCompare(b.due) || a.title.localeCompare(b.title));
  const open = items.filter((d) => !d.done);
  const late = open.filter((d) => d.due < todayKey);
  const upcoming = open.filter((d) => d.due >= todayKey);
  const done = items.filter((d) => d.done).reverse();
  const add = readOnly ? '' : `<button class="btn btn-primary" type="button" data-act="hw-add">${ico('i-plus', 'icon icon-sm')}<span>${esc(t('pl.hw.add'))}</span></button>`;
  const list = (rows) => rows.map((item) => homeworkRow(t, tt, item, todayKey, readOnly)).join('');
  let body = '';
  if (!items.length) {
    body = `<div class="pl-empty">${ico('i-book')}<b>${esc(t('pl.hw.empty'))}</b><p class="muted">${esc(t('pl.hw.emptyd'))}</p>${add}</div>`;
  } else {
    body = `${late.length ? `<h3 class="pl-group late">${esc(t('pl.hw.late'))} <span class="badge badge-live">${late.length}</span></h3>${list(late)}` : ''}
      <h3 class="pl-group">${esc(t('pl.hw.todo'))} <span class="badge badge-next">${upcoming.length}</span></h3>${upcoming.length ? list(upcoming) : `<p class="muted">${esc(t('pl.hw.alldone'))}</p>`}
      ${done.length ? `<button class="fold" type="button" data-act="hw-done" aria-expanded="${ui.hwDoneOpen ? 'true' : 'false'}"><span>${esc(t('pl.hw.done'))} <span class="badge badge-done" style="margin-left:6px">${done.length}</span></span>${ico('i-chevron-down', 'icon icon-sm')}</button>${ui.hwDoneOpen ? list(done) : ''}` : ''}`;
  }
  return `<section class="card card-pad" aria-labelledby="h-hw"><div class="card-head"><div><h2 class="card-title" id="h-hw">${esc(t('pl.hw.title'))}</h2><p class="muted pl-lead">${esc(t('pl.hw.lead'))}</p></div>${items.length ? add : ''}</div>${body}</section>`;
}

function testRow(t, tt, item, todayKey, readOnly) {
  return `<div class="pl-row${item.due < todayKey ? ' is-done' : ''}">
    <span class="pl-date"><b>${esc(String(Number(item.due.slice(8))))}</b><small>${esc(new Intl.DateTimeFormat(locale(), { timeZone: 'UTC', month: 'short' }).format(dateKeyToUtcNoon(item.due)))}</small></span>
    <div class="pl-main"><b class="pl-title">${esc(item.title)}</b><div class="pl-meta">${subjectTag(tt, item.subjectId)}<span>${esc(shortDate(item.due))} · ${esc(relative(t, todayKey, item.due, false))}</span></div>${item.note ? `<p class="pl-note">${esc(item.note)}</p>` : ''}</div>
    ${readOnly ? '' : `<button class="btn btn-ghost icon-btn sm" type="button" data-act="due-edit" data-id="${esc(item.id)}" aria-label="${esc(t('pl.edit', item.title))}">${ico('i-pencil', 'icon icon-sm')}</button>`}
  </div>`;
}

function specialRow(t, item, todayKey, readOnly) {
  const range = item.from === item.to ? shortDate(item.from) : `${shortDate(item.from)} – ${shortDate(item.to)}`;
  const when = item.from <= todayKey && todayKey <= item.to ? t('pl.sp.now') : relative(t, todayKey, item.from, false);
  return `<div class="pl-row${item.to < todayKey ? ' is-done' : ''}">
    <span class="pl-kind" style="${colorVar(SPECIAL_COLORS[item.kind])}">${ico(item.kind === 'trip' ? 'i-pin' : item.kind === 'noschool' ? 'i-coffee' : 'i-calendar', 'icon icon-sm')}</span>
    <div class="pl-main"><b class="pl-title">${esc(item.title)}</b><div class="pl-meta"><span class="pl-sub" style="${colorVar(SPECIAL_COLORS[item.kind])}">${esc(t('pl.sp.kind.' + item.kind))}</span><span>${esc(range)} · ${esc(when)}</span></div>${item.note ? `<p class="pl-note">${esc(item.note)}</p>` : ''}</div>
    ${readOnly ? '' : `<button class="btn btn-ghost icon-btn sm" type="button" data-act="sp-edit" data-id="${esc(item.id)}" aria-label="${esc(t('pl.edit', item.title))}">${ico('i-pencil', 'icon icon-sm')}</button>`}
  </div>`;
}

function testsTab(t, tt, todayKey, ui, readOnly) {
  const tests = (tt.dueItems || []).filter((d) => d.kind === 'test').sort((a, b) => a.due.localeCompare(b.due) || a.title.localeCompare(b.title));
  const coming = tests.filter((d) => d.due >= todayKey);
  const past = tests.filter((d) => d.due < todayKey).reverse();
  const testCal = monthCalendar(t, {
    name: 'test', todayKey, offset: ui.calTest || 0, weekStart: tt.weekStart, readOnly, title: t('pl.test.title'), pickLabel: t('pl.test.pick'),
    marks: (key) => {
      const day = tests.filter((d) => d.due === key);
      if (!day.length) return null;
      return { cls: 'has-test', dots: day.map((d) => (subjectOf(tt, d.subjectId) || {}).color || 'coral'), label: day.map((d) => d.title).join(', ') };
    }
  });
  const special = (tt.specialDays || []).slice().sort((a, b) => a.from.localeCompare(b.from) || a.title.localeCompare(b.title));
  const spComing = special.filter((d) => d.to >= todayKey);
  const spPast = special.filter((d) => d.to < todayKey).reverse();
  const spCal = monthCalendar(t, {
    name: 'special', todayKey, offset: ui.calSpecial || 0, weekStart: tt.weekStart, readOnly, title: t('pl.sp.title'), pickLabel: t('pl.sp.pick'),
    marks: (key) => {
      const day = specialOn(tt, key);
      if (!day.length) return null;
      return { cls: 'has-special', style: colorVar(SPECIAL_COLORS[day[0].kind]), dots: [], label: day.map((d) => d.title).join(', ') };
    }
  });
  const addTest = readOnly ? '' : `<button class="btn btn-primary btn-sm" type="button" data-act="test-add">${ico('i-plus', 'icon icon-sm')}<span>${esc(t('pl.test.add'))}</span></button>`;
  const addSp = readOnly ? '' : `<button class="btn btn-secondary btn-sm" type="button" data-act="sp-add">${ico('i-plus', 'icon icon-sm')}<span>${esc(t('pl.sp.add'))}</span></button>`;
  const fold = (act, open, label, rows) => rows.length ? `<button class="fold" type="button" data-act="${act}" aria-expanded="${open ? 'true' : 'false'}"><span>${esc(label)} <span class="badge badge-done" style="margin-left:6px">${rows.length}</span></span>${ico('i-chevron-down', 'icon icon-sm')}</button>${open ? rows.join('') : ''}` : '';
  return `<section class="card card-pad" aria-labelledby="h-tests"><div class="card-head"><div><h2 class="card-title" id="h-tests">${esc(t('pl.test.title'))}</h2><p class="muted pl-lead">${esc(t(readOnly ? 'pl.test.leadro' : 'pl.test.lead'))}</p></div>${addTest}</div>
      ${testCal}
      <h3 class="pl-group">${esc(t('pl.test.coming'))} <span class="badge badge-next">${coming.length}</span></h3>
      ${coming.length ? coming.map((d) => testRow(t, tt, d, todayKey, readOnly)).join('') : `<p class="muted">${esc(t('pl.test.none'))}</p>`}
      ${fold('test-past', ui.testPastOpen, t('pl.test.past'), past.map((d) => testRow(t, tt, d, todayKey, readOnly)))}
    </section>
    <section class="card card-pad" aria-labelledby="h-special"><div class="card-head"><div><h2 class="card-title" id="h-special">${esc(t('pl.sp.title'))}</h2><p class="muted pl-lead">${esc(t(readOnly ? 'pl.sp.leadro' : 'pl.sp.lead'))}</p></div>${addSp}</div>
      ${spCal}
      <div class="pl-legend">${Object.keys(SPECIAL_COLORS).map((k) => `<span><i style="${colorVar(SPECIAL_COLORS[k])}"></i>${esc(t('pl.sp.kind.' + k))}</span>`).join('')}</div>
      <h3 class="pl-group">${esc(t('pl.sp.coming'))} <span class="badge badge-next">${spComing.length}</span></h3>
      ${spComing.length ? spComing.map((d) => specialRow(t, d, todayKey, readOnly)).join('') : `<p class="muted">${esc(t('pl.sp.none'))}</p>`}
      ${fold('sp-past', ui.spPastOpen, t('pl.sp.past'), spPast.map((d) => specialRow(t, d, todayKey, readOnly)))}
    </section>`;
}

/** Lessons missed during an absence: one row per school day, with its lessons. */
export function missedLessons(tt, absence) {
  const days = [];
  let key = absence.from;
  for (let i = 0; i < 31 && key <= absence.to; i++, key = addDays(key, 1, 'UTC')) {
    if (holidayOn(tt, key)) continue;
    const weekday = zonedParts(dateKeyToUtcNoon(key), 'UTC').weekday;
    const plan = dayPlan(tt, weekday, key);
    const lessons = (plan.blocks || []).filter((b) => b.override !== 'cancelled').map((b) => ({ key: key + '|' + b.period, name: b.name, period: b.period }));
    if (lessons.length) days.push({ date: key, lessons });
  }
  return days;
}

function absencesTab(t, tt, todayKey, ui, readOnly) {
  if (!ui.user || !ui.user.member) {
    return `<section class="card card-pad pl-empty">${ico('i-calendar')}<b>${esc(t('ab.locked'))}</b><p class="muted">${esc(t('ab.lockedd'))}</p><button class="btn btn-primary" type="button" data-act="member">${esc(t('member.cta'))}</button></section>`;
  }
  const list = (tt.absences || []).slice().sort((a, b) => b.from.localeCompare(a.from));
  const add = readOnly ? '' : `<button class="btn btn-primary" type="button" data-act="ab-add">${ico('i-plus', 'icon icon-sm')}<span>${esc(t('ab.add'))}</span></button>`;
  if (!list.length) return `<div class="pl-empty">${ico('i-calendar')}<b>${esc(t('ab.empty'))}</b><p class="muted">${esc(t('ab.emptyd'))}</p>${add}</div>`;
  const cards = list.map((a) => {
    const days = missedLessons(tt, a);
    const total = days.reduce((n, d) => n + d.lessons.length, 0);
    const made = days.reduce((n, d) => n + d.lessons.filter((l) => a.madeUp.includes(l.key)).length, 0);
    const range = a.from === a.to ? shortDate(a.from) : shortDate(a.from) + ' – ' + shortDate(a.to);
    const rows = days.map((d) => `<div class="ab-day"><b>${esc(shortDate(d.date))}</b>${d.lessons.map((l) => `<label class="row" style="gap:8px;flex-wrap:nowrap"><input type="checkbox" data-act="ab-made" data-id="${esc(a.id)}" data-key="${esc(l.key)}" ${a.madeUp.includes(l.key) ? 'checked' : ''} ${readOnly ? 'disabled' : ''}><span${a.madeUp.includes(l.key) ? ' class="muted" style="text-decoration:line-through"' : ''}>${esc(t('period.n', l.period))} · ${esc(l.name)}</span></label>`).join('')}</div>`).join('');
    const status = total ? `<span class="badge ${made === total ? 'badge-done' : 'badge-live'}">${made} / ${total}</span>` : '';
    return `<section class="card card-pad"><div class="card-head"><h3 class="card-title">${esc(range)} ${status}</h3>${readOnly ? '' : `<div class="row" style="gap:6px"><button class="btn btn-ghost btn-sm" type="button" data-act="ab-edit" data-id="${esc(a.id)}" aria-label="${esc(t('ab.edit'))}">${esc(t('ab.editbtn'))}</button><button class="btn btn-ghost icon-btn sm" type="button" data-act="ab-del" data-id="${esc(a.id)}" aria-label="${esc(t('ab.del'))}">${ico('i-trash', 'icon icon-sm')}</button></div>`}</div>${a.note ? `<p>${esc(a.note)}</p>` : ''}${total ? `<p class="muted">${esc(t('ab.missed'))}</p>${rows}` : `<p class="muted">${esc(t('ab.none'))}</p>`}</section>`;
  }).join('');
  return `<div class="row between"><p class="muted">${esc(t('ab.sub'))}</p>${add}</div>${cards}`;
}

export function plannerPage(t, tt, state, ui, readOnly, tab) {
  const todayKey = state.dateKey;
  const hwOpen = (tt.dueItems || []).filter((d) => d.kind !== 'test' && !d.done).length;
  const testsSoon = (tt.dueItems || []).filter((d) => d.kind === 'test' && d.due >= todayKey && dayDiff(todayKey, d.due) <= 14).length;
  const abOpen = ui.user && ui.user.member ? (tt.absences || []).filter((a) => missedLessons(tt, a).some((d) => d.lessons.some((l) => !a.madeUp.includes(l.key)))).length : 0;
  const tabs = `<nav class="seg pl-tabs" aria-label="${esc(t('pl.h1'))}"><a href="#/planner/homework" ${tab === 'homework' ? 'aria-current="true"' : ''}>${ico('i-book', 'icon icon-sm')}<span>${esc(t('pl.tab.hw'))}</span>${hwOpen ? `<span class="pl-count">${hwOpen}</span>` : ''}</a><a href="#/planner/tests" ${tab === 'tests' ? 'aria-current="true"' : ''}>${ico('i-calendar', 'icon icon-sm')}<span>${esc(t('pl.tab.tests'))}</span>${testsSoon ? `<span class="pl-count">${testsSoon}</span>` : ''}</a><a href="#/planner/absences" ${tab === 'absences' ? 'aria-current="true"' : ''}>${ico('i-alert', 'icon icon-sm')}<span>${esc(t('pl.tab.ab'))}</span>${abOpen ? `<span class="pl-count">${abOpen}</span>` : ''}</a></nav>`;
  const head = `<div class="page-head"><div><div class="eyebrow">${esc(t('pl.eyebrow'))}</div><h1>${esc(t('pl.h1'))}</h1><p class="sub">${esc(t('pl.sub'))}</p></div></div>`;
  return `${head}${tabs}<div class="stack" style="margin-top:var(--ora-s-5)">${tab === 'tests' ? testsTab(t, tt, todayKey, ui, readOnly) : tab === 'absences' ? absencesTab(t, tt, todayKey, ui, readOnly) : homeworkTab(t, tt, todayKey, ui, readOnly)}</div>`;
}

/** A short notice on the Today page when today or tomorrow is a special day. */
export function specialNotice(t, tt, todayKey) {
  const today = specialOn(tt, todayKey);
  const tomorrow = specialOn(tt, addDays(todayKey, 1, 'UTC')).filter((d) => !today.includes(d));
  if (!today.length && !tomorrow.length) return '';
  const line = (label, items) => `<span><b>${esc(label)}:</b> ${items.map((d) => esc(d.title)).join(', ')}</span>`;
  return `<a class="notice pl-notice" href="#/planner/tests">${ico('i-calendar')}<span class="stack" style="gap:2px">${today.length ? line(t('pl.rel.today'), today) : ''}${tomorrow.length ? line(t('pl.rel.tomorrow'), tomorrow) : ''}</span></a>`;
}
