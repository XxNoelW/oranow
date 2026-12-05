import { COLORS, orderedBells } from './model.js';
import { plannerPage, specialNotice } from './planner.js';
import {
  addDays,
  formatClock,
  formatCountdown,
  formatHM,
  formatLongDate,
  formatWeekRange,
  holidayOn,
  parseTime,
  interleave,
  startOfWeek,
  validateBells,
  weekCycleLetter
} from './time.js';

const DAY = { 1: 'day.mon', 2: 'day.tue', 3: 'day.wed', 4: 'day.thu', 5: 'day.fri', 6: 'day.sat', 7: 'day.sun' };
const SHORT = { 1: 'day.mon.short', 2: 'day.tue.short', 3: 'day.wed.short', 4: 'day.thu.short', 5: 'day.fri.short', 6: 'day.sat.short', 7: 'day.sun.short' };

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function ico(name, cls) {
  return `<svg class="${cls || 'icon'}" aria-hidden="true"><use href="icons.svg#${name}"/></svg>`;
}

function sc(color) {
  const safe = COLORS.includes(color) ? color : 'slate';
  return `--sc:var(--ora-sc-${safe})`;
}

function subject(tt, id) {
  return (tt.subjects || []).find((item) => item.id === id) || null;
}

function shortName(sub, fallback) {
  if (!sub) return fallback || '';
  const typed = (sub.short || '').trim();
  if (typed) return typed;
  const name = (sub.name || '').trim();
  return name.length <= 4 ? name : name.slice(0, 3);
}

function shortRoom(room) {
  const text = (room || '').trim();
  if (!text) return '';
  const number = text.match(/^(\d{1,4})\b/);
  if (number) return number[1];
  return text.length <= 6 ? text : text.slice(0, 4);
}

function hm(value) {
  const mins = parseTime(value);
  return mins == null ? (value || '') : formatHM(mins);
}

function dayName(t, weekday) { return t(DAY[weekday] || 'day.mon'); }
function dayShort(t, weekday) { return t(SHORT[weekday] || 'day.mon.short'); }

export function visibleDays(tt) {
  const days = [];
  if (tt.weekStart === 'sun') days.push(7);
  for (let day = 1; day <= 5; day++) days.push(day);
  if (tt.showSaturday) days.push(6);
  return days;
}

function columnsFor(tt, todayKey, weekOffset) {
  const shifted = addDays(todayKey, (weekOffset || 0) * 7, tt.timezone);
  const start = startOfWeek(shifted, tt.weekStart === 'sun' ? 'sun' : 'mon', tt.timezone);
  return visibleDays(tt).map((weekday, index) => {
    const dateKey = addDays(start, index, tt.timezone);
    return { weekday, dateKey, dayNum: Number(dateKey.slice(8, 10)) };
  });
}

function markOf(lesson) {
  return lesson && (lesson.weekCycle === 'a' || lesson.weekCycle === 'b') ? lesson.weekCycle : 'all';
}

function covers(tt, lesson, period) {
  if (lesson.period === period) return true;
  if (lesson.span !== 2) return false;
  const bells = orderedBells(tt);
  const index = bells.findIndex((bell) => bell.period === lesson.period);
  return !!(bells[index + 1] && bells[index + 1].period === period);
}

function lessonsInCell(tt, day, period, letter) {
  return (tt.lessons || []).filter((lesson) => {
    if (lesson.day !== day || !covers(tt, lesson, period)) return false;
    if (!letter) return true;
    const mark = markOf(lesson);
    return mark === 'all' || mark === letter;
  });
}

function metaLine(room, teacher) {
  const bits = [];
  if (room) bits.push(`<span class="room">${ico('i-pin', 'icon icon-sm')}${esc(room)}</span>`);
  if (teacher) bits.push(`<span>${ico('i-user', 'icon icon-sm')}${esc(teacher)}</span>`);
  return bits.length ? `<div class="meta-line">${bits.join('')}</div>` : '';
}

function timeline(t, items) {
  return items.map((item) => {
    if (item.type === 'break') return `<div class="breakline"><span>${esc(t('tl.break', item.minutes))}</span></div>`;
    if (item.type === 'gap') {
      return `<div class="slot gap"><div class="t time">${esc(item.slot.start)}<small>${esc(item.slot.end)}</small></div><div class="body">${esc(t('gap.free'))}</div></div>`;
    }
    const block = item.block;
    const note = block.note ? `<div class="m">${esc(block.note)}</div>` : '';
    const badge = block.override ? `<span class="badge badge-break">${esc(t('ov.' + block.override))}</span>` : '';
    return `<div class="slot" style="${sc(block.color)}"><div class="t time">${esc(block.start)}<small>${esc(block.end)}</small></div><div class="body"><div class="n">${esc(block.name)} ${badge}</div><div class="m">${block.room ? `<span class="room">${ico('i-pin', 'icon icon-sm')}${esc(block.room)}</span>` : ''}${block.teacher ? `<span>${ico('i-user', 'icon icon-sm')}${esc(block.teacher)}</span>` : ''}</div>${note}</div></div>`;
  }).join('');
}

function countdown(t, label, seconds, progress, progressLabel) {
  const pct = Math.round((progress ? progress.ratio : 0) * 1000) / 10;
  return `<div class="countdown"><div class="lbl">${esc(label)}</div><div class="big time" aria-live="off"><span data-live="cd">${esc(formatCountdown(seconds))}</span><small>${esc(t('unit.mmss'))}</small></div><div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}" aria-label="${esc(progressLabel)}"><b data-live="bar" style="width:${pct}%"></b></div><div class="progress-times time"><span>${esc(progress ? progress.start : '')}</span><span>${esc(progress ? progress.end : '')}</span></div></div>`;
}

function dueCard(t, tt, todayKey, readOnly) {
  const items = (tt.dueItems || []).slice().sort((a, b) => a.due.localeCompare(b.due) || a.title.localeCompare(b.title));
  const today = items.filter((item) => item.due === todayKey);
  const overdue = items.filter((item) => item.due < todayKey && !item.done);
  if (!today.length && !overdue.length && readOnly) return '';
  const row = (item, late) => {
    const sub = subject(tt, item.subjectId);
    return `<label class="due-row"><input type="checkbox" data-act="due-toggle" data-id="${esc(item.id)}" ${item.done ? 'checked' : ''} ${readOnly ? 'disabled' : ''}><span><b ${item.done ? 'style="text-decoration:line-through;color:var(--ora-ink-2)"' : ''}>${esc(item.title)}</b><span class="muted" style="display:block;font-size:var(--ora-text-sm)">${esc(t(item.kind === 'test' ? 'due.test' : 'due.hw'))}${sub ? ' · ' + esc(sub.name) : ''}${late ? ' · ' + esc(formatLongDate(item.due, document.documentElement.lang === 'en' ? 'en' : 'hu', tt.timezone)) : ''}</span></span></label>`;
  };
  return `<section class="card card-pad" aria-labelledby="h-due"><div class="card-head"><h2 class="card-title" id="h-due">${esc(t('due.title'))}</h2><div class="row" style="gap:6px">${readOnly ? '' : `<button class="btn btn-secondary btn-sm" type="button" data-act="due-add">${ico('i-plus', 'icon icon-sm')}<span>${esc(t('due.add'))}</span></button>`}<a class="btn btn-ghost btn-sm" href="#/planner/homework">${esc(t('pl.open'))}</a></div></div>${today.length ? today.map((item) => row(item, false)).join('') : `<p class="muted">${esc(t('due.empty'))}</p>`}${overdue.length ? `<h3 class="card-title" style="margin-top:16px;font-size:var(--ora-text-base)">${esc(t('due.overdue'))}</h3>${overdue.map((item) => row(item, true)).join('')}` : ''}</section>`;
}

function rail(t, tt, state, todayKey) {
  const letter = tt.cycle === 'ab' ? weekCycleLetter(todayKey, tt.cycleAnchor, tt.timezone) : null;
  const days = [1, 2, 3, 4, 5].concat(tt.showSaturday ? [6] : []);
  const bells = orderedBells(tt);
  const cols = days.map((day) => {
    const bars = bells.map((bell) => {
      const found = lessonsInCell(tt, day, bell.period, letter);
      if (!found.length) return '<i class="e"></i>';
      return `<i style="${sc(subject(tt, found[0].subjectId)?.color)}"></i>`;
    }).join('');
    const today = day === state.weekday && state.kind !== 'off' && state.kind !== 'after' ? ' today' : '';
    return `<div class="c${today}"><b>${esc(dayShort(t, day))}</b>${bars}</div>`;
  }).join('');
  const activePeriod = state.current ? state.current.period : (state.next ? state.next.period : null);
  const bellRows = bells.map((bell) => {
    const on = bell.period === activePeriod;
    const style = on ? ' style="font-weight:700;color:var(--ora-accent-ink)"' : '';
    const start = hm(bell.start);
    const end = hm(bell.end);
    return `<div class="row between" style="padding:6px 0;border-top:1px solid var(--ora-border);flex-wrap:nowrap"><span class="${on ? '' : 'muted'}"${style}>${esc(t('period.n', bell.period))}</span><span class="time"${style}>${esc(start)}–${esc(end)}</span></div>`;
  }).join('');
  return `<div class="only-desktop"><div class="stack"><section class="card card-pad"><div class="card-head"><h2 class="card-title">${esc(t('wk.title'))}</h2><a class="btn btn-ghost btn-sm" href="#/week">${esc(t('btn.fullweek'))}</a></div><div class="mini-week ${tt.showSaturday ? 'days-6' : ''}" role="img" aria-label="${esc(t('a.miniweek'))}">${cols}</div></section><section class="card card-pad"><div class="card-head"><h2 class="card-title">${esc(t('bells.title'))}</h2><a class="btn btn-ghost btn-sm" href="#/edit/bells">${esc(t('btn.edit'))}</a></div><div style="margin-top:-8px">${bellRows}</div></section></div></div>`;
}

function todayPage(t, tt, state, ui, readOnly) {
  const lang = document.documentElement.lang === 'en' ? 'en' : 'hu';
  const head = `<div class="dayhead"><div><div class="eyebrow">${esc(t('today.eyebrow'))}</div><h1>${esc(dayName(t, state.weekday))}</h1><div class="date">${esc(formatLongDate(state.dateKey, lang, tt.timezone))}</div></div><div class="clock time" data-live="clock">${esc(formatClock(state.parts))}</div></div>`;
  if (state.kind === 'empty') return head + emptyState(t, tt);
  if (state.kind === 'invalid') {
    return `${head}<div class="notice warn">${ico('i-alert')}<span>${esc(t('ed.invalid'))}</span></div><p style="margin-top:16px"><a class="btn btn-primary" href="#/edit/bells">${esc(t('ed.h1.bells'))}</a></p>`;
  }
  if (state.kind === 'off') return head + offState(t, tt, state, lang) + rail(t, tt, state, state.dateKey);
  const summary = state.summary && state.kind !== 'after' ? `<p class="muted" style="font-size:var(--ora-text-sm);margin:-6px 0 var(--ora-s-5)">${esc(t('today.sum', state.summary.count, state.summary.end))}</p>` : '';
  let hero = '';
  if (state.kind === 'now' && state.current) {
    const block = state.current;
    hero = `<section class="now-card" style="${sc(block.color)}" aria-labelledby="now-h"><div class="top"><span class="badge badge-live">${esc(t('now.badge'))}</span><span class="eyebrow">${esc(t('period.n', block.period))} · <span class="time" style="letter-spacing:0">${esc(block.start)}–${esc(block.end)}</span></span></div><h2 class="subject" id="now-h">${esc(block.name)}</h2>${metaLine(block.room, block.teacher)}${block.note ? `<p class="muted" style="margin-top:8px">${esc(block.note)}</p>` : ''}${countdown(t, t('now.left'), state.countdownSec, state.progress, t('a.prog'))}${readOnly ? '' : `<div class="row" style="margin-top:14px"><button class="btn btn-ghost btn-sm" type="button" data-act="override" data-period="${block.period}">${esc(t('ov.add'))}</button></div>`}</section>`;
  } else if (state.kind === 'before' && state.next) {
    const block = state.next;
    hero = `<section class="now-card" style="${sc(block.color)}" aria-labelledby="now-h"><div class="top"><span class="badge badge-next">${esc(t('before.badge'))}</span><span class="eyebrow">${esc(t('period.n', block.period))} · <span class="time" style="letter-spacing:0">${esc(block.start)}–${esc(block.end)}</span></span></div><h2 class="subject" id="now-h">${esc(block.name)}</h2>${metaLine(block.room, block.teacher)}${countdown(t, t('before.left'), state.countdownSec, state.progress, t('a.prog'))}</section>`;
  } else if (state.kind === 'break') {
    const room = state.next && state.next.room ? `<div class="meta-line"><span>${esc(t('break.go'))} <b class="room">${esc(state.next.room)}</b></span></div>` : '';
    const free = state.freeNow ? `<span class="eyebrow">${esc(t('gap.free'))}</span>` : `<span class="eyebrow"><span class="time" style="letter-spacing:0">${esc(state.progress.start)}–${esc(state.progress.end)}</span></span>`;
    hero = `<section class="now-card is-break" aria-labelledby="now-h"><div class="top"><span class="badge badge-break">${ico('i-coffee', 'icon icon-sm')}<span>${esc(t('break.badge'))}</span></span>${free}</div><h2 class="subject" id="now-h">${esc(t('break.title'))}</h2>${room}${countdown(t, t('break.left'), state.countdownSec, state.progress, t('a.progb'))}</section>`;
  } else if (state.kind === 'after') {
    hero = `<section class="now-card" style="--sc:var(--ora-ok)" aria-labelledby="now-h"><div class="top"><span class="badge badge-done">${ico('i-check', 'icon icon-sm')}<span>${esc(t('after.badge'))}</span></span></div><h2 class="subject" id="now-h">${esc(t('after.title'))}</h2><div class="meta-line"><span>${esc(t('dyn.after', state.summary ? state.summary.count : 0, state.summary ? state.summary.end : ''))}</span></div></section>`;
  }
  const nextCard = state.next && state.kind !== 'before' ? nextArticle(t, state) : '';
  const laterSource = state.kind === 'after' && state.nextSchool ? state.nextSchool.blocks : [state.next, ...state.later].filter(Boolean);
  const laterFree = state.kind === 'after' && state.nextSchool ? state.nextSchool.free : state.free;
  const laterItems = interleave(laterSource, laterFree).slice(state.next && state.kind !== 'before' ? 1 : 0);
  const laterTitle = state.kind === 'after' && state.nextSchool
    ? (state.daysUntil === 1 ? t('dyn.tom.title', dayName(t, state.nextSchool.weekday)) : t('dyn.tom.later', formatLongDate(state.nextSchool.dateKey, lang, tt.timezone), dayName(t, state.nextSchool.weekday)))
    : t('sec.later');
  const later = laterItems.length ? `<section aria-labelledby="h-later"><div class="section-title"><h2 class="card-title" id="h-later">${esc(laterTitle)}</h2>${state.kind === 'after' && state.next ? `<span class="badge badge-next">${esc(t('dyn.tom.first', state.next.start))}</span>` : ''}</div><div class="timeline">${timeline(t, laterItems)}</div></section>` : '';
  const pastBtn = state.past && state.past.length && state.kind !== 'after' ? `<button class="fold" type="button" data-act="toggle-past" aria-expanded="${ui.pastOpen ? 'true' : 'false'}"><span>${esc(t('sec.past'))} <span class="badge badge-done" style="margin-left:6px">${state.past.length}</span></span>${ico('i-chevron-down', 'icon icon-sm')}</button>${ui.pastOpen ? `<div class="timeline" style="margin-top:8px">${timeline(t, interleave(state.past, state.free))}</div>` : ''}` : '';
  return `${head}${summary}<div class="today-grid"><div class="stack-lg">${hero}${nextCard}${later}${pastBtn}${dueCard(t, tt, state.dateKey, readOnly)}</div>${rail(t, tt, state, state.dateKey)}</div>`;
}

function nextArticle(t, state) {
  const block = state.next;
  const mins = Math.max(0, Math.ceil(state.nextInSec / 60));
  const when = state.kind === 'after'
    ? `<b class="time">${esc(block.start)}</b><span>${esc(state.daysUntil === 1 ? t('tom.start') : dayShort(t, state.nextSchool.weekday))}</span>`
    : `<b class="time" data-live="mins">${esc(t('next.in', mins))}</b><span>${esc(t('next.in2'))}</span>`;
  const badge = state.kind === 'now' ? `<span class="badge badge-next">${esc(t('sec.after'))}</span>` : '';
  return `<section aria-labelledby="h-next"><div class="section-title"><h2 class="card-title" id="h-next">${esc(t('sec.next'))}</h2>${badge}</div><article class="next-card" style="${sc(block.color)}"><div class="t time">${esc(block.start)}<small>${esc(t('period.n', block.period))}</small></div><div class="s">${esc(block.name)}</div><div class="m">${block.room ? `<span class="room">${ico('i-pin', 'icon icon-sm')}${esc(block.room)}</span>` : ''}${block.teacher ? `<span>${ico('i-user', 'icon icon-sm')}${esc(block.teacher)}</span>` : ''}</div><div class="in">${when}</div></article></section>`;
}

function emptyState(t, tt) {
  const bells = orderedBells(tt);
  const filled = (tt.lessons || []).filter((lesson) => lesson.day === 1).length;
  const slots = bells.map((bell) => `<div class="place"><div class="t time">${esc(hm(bell.start))}<small>${esc(hm(bell.end))}</small></div><button class="box empty" type="button" data-act="open-slot" data-day="1" data-period="${bell.period}">${ico('i-plus', 'icon icon-sm')}<span>${esc(t('add.subject'))}</span></button></div>`).join('');
  return `<div class="today-grid"><div class="stack-lg"><section class="hero-paper" aria-labelledby="h-first"><div class="lines"></div><div class="inner"><span class="badge badge-next">${esc(t('first.badge'))}</span><h2 id="h-first" style="margin-top:14px">${esc(t('first.title'))}</h2><p>${esc(t('first.lead'))}</p><div class="cta"><a class="btn btn-primary btn-lg" href="#/edit/slots">${ico('i-plus')}<span>${esc(t('first.cta'))}</span></a><a class="btn btn-secondary btn-lg" href="#/edit/bells">${esc(t('first.cta2'))}</a></div></div></section><section class="add-day" aria-labelledby="h-mon"><div class="section-title"><h2 class="card-title" id="h-mon">${esc(t('first.monday'))}</h2><span class="faint" style="font-size:var(--ora-text-sm)">${esc(t('dyn.count', filled, bells.length))}</span></div><div class="stack" style="gap:8px">${slots}</div></section></div><div class="stack"><section class="card card-pad"><h2 class="card-title" style="margin-bottom:14px">${esc(t('first.steps'))}</h2><ol class="steps-mini"><li><span class="n ok">${ico('i-check', 'icon icon-sm')}</span><span><b style="color:var(--ora-ink)">${esc(t('first.s1'))}</b><br>${esc(t('first.s1d'))}</span></li><li><span class="n">2</span><span><b style="color:var(--ora-ink)">${esc(t('first.s2'))}</b><br>${esc(t('first.s2d'))}</span></li><li><span class="n">3</span><span><b style="color:var(--ora-ink)">${esc(t('first.s3'))}</b><br>${esc(t('first.s3d'))}</span></li></ol><p class="hint" style="margin-top:12px">${esc(t('ed.tpl.note'))}</p></section></div></div>`;
}

function offState(t, tt, state, lang) {
  const holiday = state.holiday;
  const badge = holiday ? holiday.label : t(state.offReason === 'weekend' || state.weekday === 6 || state.weekday === 7 ? 'hol.badge.weekend' : 'hol.badge.day');
  let lead = t('dyn.hol.day');
  if (holiday) lead = t('dyn.hol.lead', holiday.label, formatLongDate(holiday.from, lang, tt.timezone) + ' – ' + formatLongDate(holiday.to, lang, tt.timezone));
  else if (state.offReason === 'cycle') lead = t('dyn.cycle', state.letter === 'b' ? t('cycle.b') : t('cycle.a'));
  else if (state.offReason === 'cancelled') lead = t('dyn.cancelled');
  const count = state.daysUntil == null ? '' : `<div class="hol-count"><span class="big time">${state.daysUntil}</span><span class="muted">${esc(state.daysUntil === 1 ? t('hol.days.one') : t('hol.days'))}</span></div>`;
  const upcoming = state.nextSchool;
  let preview = '';
  if (upcoming) {
    const shown = upcoming.blocks.slice(0, 3);
    const more = upcoming.blocks.length - shown.length;
    preview = `<section aria-labelledby="h-first-day"><div class="section-title"><h2 class="card-title" id="h-first-day">${esc(t('dyn.hol.first', formatLongDate(upcoming.dateKey, lang, tt.timezone) + ', ' + dayName(t, upcoming.weekday)))}</h2></div><div class="timeline">${timeline(t, shown.map((block) => ({ type: 'lesson', block })))}</div>${more > 0 ? `<p class="faint" style="font-size:var(--ora-text-sm);margin-top:var(--ora-s-3)">${esc(t('dyn.hol.more', more))}</p>` : ''}</section>`;
  } else preview = `<p class="muted">${esc(t('hol.none'))}</p>`;
  return `<div class="today-grid"><div class="stack-lg"><section class="hero-paper" aria-labelledby="h-hol"><div class="lines"></div><div class="inner"><div class="sun-badge">${ico(holiday ? 'i-flake' : 'i-sun')}</div><span class="badge badge-break">${esc(badge)}</span><h2 id="h-hol" style="margin-top:14px">${esc(t('hol.title'))}</h2><p>${esc(lead)}</p>${count}<div class="cta"><a class="btn btn-primary" href="#/week">${esc(t('hol.cta'))}</a><a class="btn btn-secondary" href="#/settings">${esc(t('hol.cta2'))}</a></div></div></section>${preview}</div></div>`;
}

function weekPage(t, tt, state, ui) {
  const lang = document.documentElement.lang === 'en' ? 'en' : 'hu';
  const columns = columnsFor(tt, state.dateKey, ui.weekOffset);
  const letter = tt.cycle === 'ab' ? (ui.cycleFilter === 'a' || ui.cycleFilter === 'b' ? ui.cycleFilter : (ui.cycleFilter === 'all' ? null : weekCycleLetter(columns[0].dateKey, tt.cycleAnchor, tt.timezone))) : null;
  const grid = weekGrid(t, tt, columns, { todayKey: state.dateKey, state, letter, interactive: false });
  const filter = tt.cycle === 'ab' ? `<div class="seg" role="group" aria-label="${esc(t('ed.cycle'))}"><button type="button" data-act="cycle-filter" data-filter="auto" aria-pressed="${ui.cycleFilter === 'auto' ? 'true' : 'false'}">${esc(t('wk.this'))}</button><button type="button" data-act="cycle-filter" data-filter="all" aria-pressed="${ui.cycleFilter === 'all' ? 'true' : 'false'}">${esc(t('cycle.all'))}</button><button type="button" data-act="cycle-filter" data-filter="a" aria-pressed="${ui.cycleFilter === 'a' ? 'true' : 'false'}">${esc(t('cycle.a'))}</button><button type="button" data-act="cycle-filter" data-filter="b" aria-pressed="${ui.cycleFilter === 'b' ? 'true' : 'false'}">${esc(t('cycle.b'))}</button></div>` : '';
  const legend = legendRow(t, tt);
  const sat = tt.showSaturday ? t('wk.sat.on') : t('wk.sat');
  return `<div class="page-head"><div><div class="eyebrow">${esc(t('wk.eyebrow'))}</div><h1>${esc(ui.weekOffset === 0 ? t('wk.h1') : t('wk.other'))}</h1><p class="sub">${esc(formatWeekRange(columns[0].dateKey, columns[columns.length - 1].dateKey, lang, tt.timezone))}</p></div><div class="row">${filter}<div class="seg" role="group" aria-label="${esc(t('a.weeknav'))}"><button type="button" data-act="week" data-dir="-1" aria-label="${esc(t('a.prevw'))}">${ico('i-arrow-left', 'icon icon-sm')}</button><button type="button" data-act="week" data-dir="0" aria-pressed="${ui.weekOffset === 0 ? 'true' : 'false'}">${esc(t('wk.this'))}</button><button type="button" data-act="week" data-dir="1" aria-label="${esc(t('a.nextw'))}">${ico('i-arrow', 'icon icon-sm')}</button></div><a class="btn btn-secondary" href="#/edit/slots">${ico('i-pencil', 'icon icon-sm')}<span>${esc(t('btn.edit'))}</span></a></div></div><div class="stack-lg"><div class="card card-pad wk-scroll" style="padding:var(--ora-s-3)">${grid}</div>${legend}<p class="faint" style="font-size:var(--ora-text-sm)">${ico('i-info', 'icon icon-sm')} ${esc(sat)}</p></div>`;
}

function weekGrid(t, tt, columns, opts) {
  const daysClass = columns.length === 7 ? 'days-7' : (columns.length === 6 ? 'sat' : '');
  const headers = columns.map((column) => {
    const holiday = holidayOn(tt, column.dateKey);
    const today = column.dateKey === opts.todayKey ? ' today' : '';
    return `<div class="h${today}${holiday ? ' off' : ''}">${esc(dayShort(t, column.weekday))}<span class="d time">${column.dayNum}</span></div>`;
  }).join('');
  const bells = orderedBells(tt);
  const rows = bells.map((bell) => {
    const start = hm(bell.start);
    const end = hm(bell.end);
    const label = `<div class="tm"><small class="pn">${esc(t('period.n', bell.period))}</small><b>${esc(start)}</b><small>${esc(end)}</small></div>`;
    const cells = columns.map((column) => cellHtml(t, tt, column, bell, opts)).join('');
    return label + cells;
  }).join('');
  return `<div class="wk ${daysClass}${opts.tight ? ' tight' : ''}" role="grid" aria-label="${esc(t(opts.interactive ? 'a.weekgrid.edit' : 'a.weekgrid'))}"><div></div>${headers}${rows}</div>`;
}

function cellHtml(t, tt, column, bell, opts) {
  const found = lessonsInCell(tt, column.weekday, bell.period, opts.letter);
  const holiday = holidayOn(tt, column.dateKey);
  const endMin = parseTime(bell.end);
  const ended = column.dateKey < opts.todayKey || (column.dateKey === opts.todayKey && opts.state && opts.state.parts && endMin != null && endMin * 60 <= opts.state.parts.seconds);
  const current = opts.state && opts.state.kind === 'now' && opts.state.current && column.dateKey === opts.todayKey && (opts.state.current.period === bell.period || (opts.state.current.span === 2 && covers(tt, { period: opts.state.current.period, span: 2 }, bell.period)));
  const selected = opts.selected && opts.selected.day === column.weekday && opts.selected.period === bell.period;
  if (!found.length) {
    const cls = `cell empty${column.dateKey === opts.todayKey ? ' is-today' : ''}`;
    if (!opts.interactive) return `<div class="${cls}"></div>`;
    return `<button class="${cls}" type="button" data-act="open-slot" data-day="${column.weekday}" data-period="${bell.period}" aria-label="${esc(t('a.addslot'))}">${ico('i-plus', 'icon icon-sm')}</button>`;
  }
  const first = found[0];
  const sub = subject(tt, first.subjectId);
  const color = sub ? sub.color : 'slate';
  const name = found.map((lesson) => {
    const item = subject(tt, lesson.subjectId);
    const label = item ? item.name : lesson.subjectId;
    const prefix = tt.cycle === 'ab' && markOf(lesson) !== 'all' ? markOf(lesson).toUpperCase() + ' ' : '';
    return prefix + label;
  }).join(' / ');
  const short = found.map((lesson) => shortName(subject(tt, lesson.subjectId), '?')).join('/');
  const room = first.room || (sub ? sub.room : '');
  const cls = ['cell', column.dateKey === opts.todayKey ? 'is-today' : '', ended && !opts.interactive ? 'past' : '', current && !opts.interactive ? 'is-now' : '', selected ? 'sel' : '', holiday ? 'off' : ''].filter(Boolean).join(' ');
  const inner = `<span class="n"><span class="short">${esc(short)}</span><span class="long">${esc(name)}</span></span><span class="r"><span class="short">${esc(shortRoom(room))}</span><span class="long">${esc(room)}</span></span>`;
  if (!opts.interactive) return `<div class="${cls}" style="${sc(color)}">${inner}</div>`;
  return `<button class="${cls}" type="button" style="${sc(color)};text-align:left;cursor:pointer;font:inherit;color:inherit" data-act="open-slot" data-day="${column.weekday}" data-period="${bell.period}">${inner}</button>`;
}

function legendRow(t, tt) {
  const seen = new Set();
  const bits = [];
  for (const lesson of tt.lessons || []) {
    if (seen.has(lesson.subjectId)) continue;
    seen.add(lesson.subjectId);
    const sub = subject(tt, lesson.subjectId);
    if (!sub) continue;
    bits.push(`<span><i class="dot" style="${sc(sub.color)}"></i>${esc(sub.name)}</span>`);
  }
  if (!bits.length) return '';
  return `<div class="legend-row" aria-label="${esc(t('a.legend'))}">${bits.join('')}</div>`;
}

function bellsPage(t, tt) {
  const check = validateBells(orderedBells(tt));
  const rows = orderedBells(tt).map((bell, index) => {
    const info = check.rows[index] || {};
    const startMin = parseTime(bell.start);
    const endMin = parseTime(bell.end);
    const minutes = !info.badTime && !info.endBeforeStart ? endMin - startMin : null;
    const err = info.endBeforeStart ? t('ed.err') : (info.overlap ? t('ed.err.overlap') : (info.badTime ? t('ed.err.format') : ''));
    const gap = index < orderedBells(tt).length - 1 && minutes != null && !check.rows[index + 1]?.badTime
      ? '' : '';
    return { bell, info, minutes, err, gap };
  });
  let html = '';
  rows.forEach((row, index) => {
    const bell = row.bell;
    html += `<div class="bell${row.err ? ' err' : ''}" data-bell-row="${bell.period}"><button class="grip btn btn-ghost" type="button" data-act="move-bell" data-period="${bell.period}" aria-label="${esc(t('ed.move'))}">${ico('i-grip', 'icon icon-sm')}</button><div class="lbl">${esc(t('period.n', bell.period))}<small class="${row.err ? '' : 'd'}">${esc(row.minutes == null ? t('ed.dur.err') : t('ed.dur', row.minutes))}</small></div><div><label class="sr-only" for="s${bell.period}">${esc(t('ed.start'))} ${esc(t('period.n', bell.period))}</label><input class="time-input" id="s${bell.period}" data-bell="${bell.period}" data-field="start" inputmode="numeric" value="${esc(hm(bell.start))}" ${row.info.badTime ? 'aria-invalid="true"' : ''}></div><div><label class="sr-only" for="e${bell.period}">${esc(t('ed.end'))} ${esc(t('period.n', bell.period))}</label><input class="time-input" id="e${bell.period}" data-bell="${bell.period}" data-field="end" inputmode="numeric" value="${esc(hm(bell.end))}" ${row.info.endBeforeStart || row.info.badTime ? 'aria-invalid="true"' : ''}></div><div class="dur">${row.minutes == null ? '' : esc(t('ed.dur', row.minutes))}</div><button class="btn btn-ghost icon-btn sm" type="button" data-act="del-bell" data-period="${bell.period}" aria-label="${esc(t('a.delperiod'))}">${ico('i-trash', 'icon icon-sm')}</button>${row.err ? `<div class="error-msg bell-err">${ico('i-alert', 'icon icon-sm')}<span>${esc(row.err)}</span></div>` : ''}</div>`;
    const next = rows[index + 1];
    if (next && row.minutes != null && !row.info.badTime && !next.info.badTime) {
      const nextStart = parseTime(next.bell.start);
      const endMin = parseTime(bell.end);
      const gapMin = nextStart - endMin;
      if (gapMin > 0) html += `<div class="break-gap">${ico('i-coffee', 'icon icon-sm')}<span>${esc(t('ed.gap', gapMin))}</span></div>`;
    }
  });
  const zero = tt.bells.some((bell) => bell.period === 0);
  const chips = ['hu', 'short', 'empty'].map((name, index) => {
    const key = ['ed.tpl1', 'ed.tpl2', 'ed.tpl3'][index];
    const on = (name === 'hu' && matchTemplate(tt, 'hu')) || (name === 'short' && matchTemplate(tt, 'short')) || (name === 'empty' && tt.bells.length === 0);
    return `<button class="chip" type="button" data-act="template" data-template="${name}" aria-pressed="${on ? 'true' : 'false'}">${esc(t(key))}</button>`;
  }).join('');
  return `<div class="page-head"><div><div class="eyebrow">${esc(t('ed.eyebrow'))}</div><h1>${esc(t('ed.h1.bells'))}</h1><p class="sub">${esc(t('ed.sub.bells'))}</p></div><span class="badge badge-done">${ico('i-check', 'icon icon-sm')}<span>${esc(t('ed.saved'))}</span></span></div><div class="stack-lg" style="max-width:860px">${stepper(t, 'bells')}<section class="stack"><h2 class="card-title">${esc(t('ed.tpl'))}</h2><div class="chips" role="group">${chips}</div><p class="hint">${esc(t('ed.tpl.note'))}</p></section><section><div class="section-title"><h2 class="card-title">${esc(t('ed.periods'))}</h2><label class="row" style="gap:10px;font-size:var(--ora-text-sm);flex-wrap:nowrap"><span class="muted">${esc(t('ed.zero'))}</span><span class="switch"><input type="checkbox" data-act="zero" ${zero ? 'checked' : ''}><span></span></span></label></div><div class="bell-hdr" aria-hidden="true"><span></span><span>${esc(t('ed.col.period'))}</span><span>${esc(t('ed.start'))}</span><span>${esc(t('ed.end'))}</span><span>${esc(t('ed.col.len'))}</span><span></span></div><div class="bell-list">${html}</div><div class="row" style="margin-top:var(--ora-s-4)"><button class="btn btn-secondary" type="button" data-act="add-bell">${ico('i-plus', 'icon icon-sm')}<span>${esc(t('ed.addperiod'))}</span></button></div></section><div class="notice">${ico('i-info')}<span>${esc(t('ed.tip'))}</span></div><div class="row between"><span class="faint" style="font-size:var(--ora-text-sm)">${esc(t('ed.note'))}</span><a class="btn btn-primary btn-lg" href="#/edit/slots">${esc(t('ed.next'))} ${ico('i-arrow', 'icon icon-sm')}</a></div></div>`;
}

function matchTemplate(tt, name) {
  const want = name === 'short'
    ? ['08:00-08:35', '08:40-09:15', '09:20-09:55', '10:00-10:35', '10:40-11:15', '11:20-11:55', '12:00-12:35']
    : ['08:00-08:45', '08:55-09:40', '09:50-10:35', '10:45-11:30', '11:40-12:25', '12:35-13:20', '13:30-14:15'];
  const got = orderedBells(tt).map((bell) => bell.start + '-' + bell.end);
  return got.length === want.length && got.every((value, index) => value === want[index]);
}

function stepper(t, step) {
  return `<div class="stepper" role="navigation" aria-label="${esc(t('a.steps'))}"><a class="step${step === 'slots' ? ' done' : ''}" href="#/edit/bells" ${step === 'bells' ? 'aria-current="step"' : ''}><span class="n">${step === 'slots' ? ico('i-check', 'icon icon-sm') : '1'}</span><span class="t">${esc(t('ed.step1'))}</span></a><a class="step" href="#/edit/slots" ${step === 'slots' ? 'aria-current="step"' : ''}><span class="n">2</span><span class="t">${esc(t('ed.step2'))}</span></a></div>`;
}

function slotsPage(t, tt, ui, state) {
  const lang = document.documentElement.lang === 'en' ? 'en' : 'hu';
  const chips = (tt.subjects || []).map((sub) => `<button class="chip" type="button" data-act="pick-subject" data-id="${esc(sub.id)}" aria-pressed="${ui.subjectId === sub.id ? 'true' : 'false'}"><i class="dot" style="${sc(sub.color)}"></i><span>${esc(sub.name)}</span></button>`).join('');
  const add = `<button class="chip" type="button" data-act="new-subject">${ico('i-plus', 'icon icon-sm')}<span>${esc(t('ed.newsub'))}</span></button>`;
  const columns = columnsFor(tt, state.dateKey, 0);
  const letter = ui.slotCycle === 'a' || ui.slotCycle === 'b' ? ui.slotCycle : null;
  const grid = weekGrid(t, tt, columns.filter((column) => column.weekday !== 7), { todayKey: state.dateKey, state, letter, interactive: true, selected: ui.sel, tight: true });
  const mobileDays = [1, 2, 3, 4, 5].concat(tt.showSaturday ? [6] : []);
  const tabs = mobileDays.map((day) => `<button type="button" data-act="edit-day" data-day="${day}" aria-pressed="${ui.editDay === day ? 'true' : 'false'}">${esc(dayShort(t, day))}</button>`).join('');
  const bells = orderedBells(tt);
  const places = bells.map((bell) => {
    const found = lessonsInCell(tt, ui.editDay, bell.period, letter);
    const start = hm(bell.start);
    const end = hm(bell.end);
    if (!found.length) {
      const hint = ui.subjectId ? t('dyn.place', (subject(tt, ui.subjectId) || {}).name || '') : t('dyn.place.pick');
      return `<div class="place"><div class="t time">${esc(start)}<small>${esc(end)}</small></div><button class="box empty" type="button" data-act="open-slot" data-day="${ui.editDay}" data-period="${bell.period}">${ico('i-plus', 'icon icon-sm')}<span>${esc(hint)}</span></button></div>`;
    }
    const sub = subject(tt, found[0].subjectId);
    const sel = ui.sel && ui.sel.day === ui.editDay && ui.sel.period === bell.period ? ' sel' : '';
    return `<div class="place"><div class="t time">${esc(start)}<small>${esc(end)}</small></div><button class="box${sel}" type="button" style="${sc(sub && sub.color)}" data-act="open-slot" data-day="${ui.editDay}" data-period="${bell.period}"><span class="grow"><span class="n" style="display:block">${esc(sub ? sub.name : '')}</span><span class="m">${esc(found[0].room || '')}</span></span>${ico('i-pencil', 'icon icon-sm faint')}</button></div>`;
  }).join('');
  const cycle = tt.cycle === 'ab' ? `<div class="seg" role="group" aria-label="${esc(t('ed.cycle'))}"><button type="button" data-act="slot-cycle" data-filter="all" aria-pressed="${!ui.slotCycle || ui.slotCycle === 'all' ? 'true' : 'false'}">${esc(t('cycle.all'))}</button><button type="button" data-act="slot-cycle" data-filter="a" aria-pressed="${ui.slotCycle === 'a' ? 'true' : 'false'}">${esc(t('cycle.a'))}</button><button type="button" data-act="slot-cycle" data-filter="b" aria-pressed="${ui.slotCycle === 'b' ? 'true' : 'false'}">${esc(t('cycle.b'))}</button></div>` : '';
  return `<div class="page-head"><div><div class="eyebrow">${esc(t('ed.eyebrow'))}</div><h1>${esc(t('ed.h1.slots'))}</h1><p class="sub">${esc(t('ed.sub.slots'))}</p></div><span class="badge badge-done">${ico('i-check', 'icon icon-sm')}<span>${esc(t('ed.saved'))}</span></span></div><div class="stack-lg">${stepper(t, 'slots')}<div class="editor-split"><div class="stack-lg"><section class="stack"><h2 class="card-title">${esc(t('ed.subjects'))}</h2><div class="row">${cycle}</div><div class="palette-wrap" role="group" aria-label="${esc(t('a.palette'))}">${chips}${add}</div>${ui.subjectId ? `<button class="btn btn-ghost btn-sm" type="button" data-act="edit-subject">${esc(t('f.editsub'))}</button>` : ''}</section><section class="only-mobile stack"><h2 class="card-title">${esc(t('ed.day'))}</h2><div class="daytabs" role="group" aria-label="${esc(t('a.daytabs'))}">${tabs}</div><div class="stack" style="gap:8px">${places}</div></section><section class="only-desktop card card-pad" style="padding:var(--ora-s-3)">${grid}</section></div><aside class="only-desktop panel-sticky">${ui.sel ? slotPanel(t, tt, ui, lang) : `<section class="card card-pad"><p class="muted">${esc(t('ed.sub.slots'))}</p></section>`}</aside></div><div class="row between"><a class="btn btn-ghost" href="#/edit/bells">${ico('i-arrow-left', 'icon icon-sm')}<span>${esc(t('ed.back'))}</span></a><a class="btn btn-primary btn-lg" href="#/today">${ico('i-check', 'icon icon-sm')}<span>${esc(t('ed.done'))}</span></a></div></div>`;
}

function slotPanel(t, tt, ui, lang) {
  const bell = orderedBells(tt).find((item) => item.period === ui.sel.period);
  const owner = (tt.lessons || []).find((lesson) => lesson.day === ui.sel.day && lesson.period === ui.sel.period && (ui.slotCycle === 'a' || ui.slotCycle === 'b' ? markOf(lesson) === ui.slotCycle || markOf(lesson) === 'all' : true));
  const sub = owner ? subject(tt, owner.subjectId) : subject(tt, ui.subjectId);
  const title = t('dyn.slot', dayName(t, ui.sel.day), t('period.n', ui.sel.period));
  const range = bell ? `${hm(bell.start)}–${hm(bell.end)}` : '';
  return `<section class="card card-pad" data-slot-form><div class="card-head"><h2 class="card-title">${esc(title)}</h2><span class="time muted">${esc(range)}</span></div>${slotFields(t, tt, ui, owner, sub, 'd')}</section>`;
}

export function slotFields(t, tt, ui, owner, sub, suffix) {
  const id = (name) => name + '-' + (suffix || 'd');
  const options = (tt.subjects || []).map((item) => `<option value="${esc(item.id)}" ${(sub && item.id === sub.id) ? 'selected' : ''}>${esc(item.name)}</option>`).join('');
  const color = (sub && sub.color) || 'slate';
  const swatches = COLORS.map((name) => `<button type="button" class="swatch" style="${sc(name)}" data-act="swatch" data-color="${name}" aria-pressed="${color === name ? 'true' : 'false'}" aria-label="${esc(t('a.col.' + name))}">${ico('i-check')}</button>`).join('');
  const cycle = tt.cycle === 'ab' ? `<div class="seg" role="group" aria-label="${esc(t('ed.cycle'))}">${['all', 'a', 'b'].map((mark) => `<button type="button" data-act="lesson-cycle" data-filter="${mark}" aria-pressed="${(owner ? markOf(owner) : (ui.slotCycle || 'all')) === mark ? 'true' : 'false'}">${esc(t(mark === 'all' ? 'cycle.all' : 'cycle.' + mark))}</button>`).join('')}</div>` : '';
  return `<div class="stack"><div class="field"><label for="${id('subject')}">${esc(t('f.subject'))}</label><select class="select" id="${id('subject')}" data-field="subject">${options}</select></div><div class="form-grid cols-2"><div class="field"><label for="${id('room')}">${esc(t('f.room'))}</label><input class="input" id="${id('room')}" data-field="room" value="${esc(owner ? owner.room : (sub ? sub.room : ''))}"></div><div class="field"><label for="${id('teacher')}">${esc(t('f.teacher'))} <span class="faint">(${esc(t('f.optional'))})</span></label><input class="input" id="${id('teacher')}" data-field="teacher" value="${esc(owner ? owner.teacher : (sub ? sub.teacher : ''))}"></div></div><div class="field"><span class="label">${esc(t('f.color'))}</span><div class="swatches" role="group" aria-label="${esc(t('a.colgroup'))}">${swatches}</div><span class="hint">${esc(t('f.colorhint'))}</span></div>${cycle}<div class="field"><label for="${id('note')}">${esc(t('f.note'))} <span class="faint">(${esc(t('f.optional'))})</span></label><textarea class="textarea" id="${id('note')}" data-field="note" rows="2" placeholder="${esc(t('f.noteph'))}">${esc(owner ? owner.note : '')}</textarea></div><label class="row" style="gap:12px;flex-wrap:nowrap;font-size:var(--ora-text-sm)"><span class="switch"><input type="checkbox" data-field="span" ${owner && owner.span === 2 ? 'checked' : ''}><span></span></span><span><b>${esc(t('f.double'))}</b><br><span class="muted">${esc(t('f.doublehint'))}</span></span></label><div class="row between"><button class="btn btn-danger btn-sm" type="button" data-act="clear-slot" ${owner ? '' : 'disabled'}>${ico('i-trash', 'icon icon-sm')}<span>${esc(t('btn.clear'))}</span></button><button class="btn btn-primary" type="button" data-act="save-slot">${esc(t('btn.save'))}</button></div></div>`;
}

function settingsPage(t, env, tt, shares, todayKey) {
  const lang = env.settings.lang;
  const theme = env.settings.theme;
  const holidays = (tt.holidays || []).map((holiday) => `<div class="hol-item"><span class="ic">${ico('i-calendar')}</span><div class="grow"><b>${esc(holiday.label)}</b><span>${esc(formatLongDate(holiday.from, lang, tt.timezone))}${holiday.from === holiday.to ? '' : ' – ' + esc(formatLongDate(holiday.to, lang, tt.timezone))}</span></div><button class="btn btn-ghost icon-btn sm" type="button" data-act="edit-holiday" data-id="${esc(holiday.id)}" aria-label="${esc(t('a.editbreak'))}">${ico('i-pencil', 'icon icon-sm')}</button><button class="btn btn-ghost icon-btn sm" type="button" data-act="del-holiday" data-id="${esc(holiday.id)}" aria-label="${esc(t('a.delbreak'))}">${ico('i-trash', 'icon icon-sm')}</button></div>`).join('');
  const timetables = env.timetables.map((item) => `<button type="button" data-act="switch-tt" data-id="${esc(item.id)}" aria-pressed="${item.id === env.activeId ? 'true' : 'false'}">${esc(item.name || t('tt.untitled'))}</button>`).join('');
  const overrides = (tt.overrides || []).slice().sort((a, b) => a.date.localeCompare(b.date)).map((item) => `<div class="hol-item"><span class="ic">${ico('i-alert')}</span><div class="grow"><b>${esc(formatLongDate(item.date, lang, tt.timezone))} · ${esc(t('period.n', item.period))}</b><span>${esc(t('ov.' + item.type))}${item.subject ? ' · ' + esc(item.subject) : ''}</span></div><button class="btn btn-ghost icon-btn sm" type="button" data-act="del-override" data-id="${esc(item.id)}" aria-label="${esc(t('a.delbreak'))}">${ico('i-trash', 'icon icon-sm')}</button></div>`).join('');
  const shareRows = (shares || []).filter((share) => !share.revoked_at).map((share) => `<div class="hol-item"><span class="ic">${ico('i-link')}</span><div class="grow"><b>${esc(t(share.permission === 'edit' ? 'share.edit' : 'share.view'))}</b><span>${esc(share.created_at.slice(0, 10))}</span></div><button class="btn btn-ghost btn-sm" type="button" data-act="revoke-share" data-id="${esc(share.id)}">${esc(t('share.revoke'))}</button></div>`).join('');
  return `<div class="page-head"><div><div class="eyebrow">${esc(t('nav.settings'))}</div><h1>${esc(t('set.h1'))}</h1><p class="sub">${esc(t('set.sub'))}</p></div></div><div class="stack-lg" style="max-width:800px">
  <section class="card card-pad"><h2 class="card-title" style="margin-bottom:16px">${esc(t('set.general'))}</h2>
    <div class="setting"><div class="l"><b>${esc(t('set.lang'))}</b><span>${esc(t('set.langd'))}</span></div><div class="seg" role="group" aria-label="${esc(t('a.lang'))}"><button type="button" data-lang-set="en" aria-pressed="${lang === 'en' ? 'true' : 'false'}">English</button><button type="button" data-lang-set="hu" aria-pressed="${lang === 'hu' ? 'true' : 'false'}">Magyar</button></div></div>
    <div class="setting"><div class="l"><b>${esc(t('set.theme'))}</b><span>${esc(t('set.themed'))}</span></div><div class="seg" role="group" aria-label="${esc(t('a.themegroup'))}"><button type="button" data-theme-set="auto" aria-pressed="${theme === 'auto' ? 'true' : 'false'}">${ico('i-monitor', 'icon icon-sm')}<span>${esc(t('set.auto'))}</span></button><button type="button" data-theme-set="light" aria-pressed="${theme === 'light' ? 'true' : 'false'}">${ico('i-sun', 'icon icon-sm')}<span>${esc(t('set.light'))}</span></button><button type="button" data-theme-set="dark" aria-pressed="${theme === 'dark' ? 'true' : 'false'}">${ico('i-moon', 'icon icon-sm')}<span>${esc(t('set.dark'))}</span></button></div></div>
    <div class="setting"><div class="l"><b>${esc(t('set.first'))}</b><span>${esc(t('set.firstd'))}</span></div><div class="seg" role="group" aria-label="${esc(t('a.firstday'))}"><button type="button" data-act="week-start" data-value="mon" aria-pressed="${tt.weekStart !== 'sun' ? 'true' : 'false'}">${esc(t('set.mon'))}</button><button type="button" data-act="week-start" data-value="sun" aria-pressed="${tt.weekStart === 'sun' ? 'true' : 'false'}">${esc(t('set.sun'))}</button></div></div>
    <div class="setting"><div class="l"><b>${esc(t('set.sat'))}</b><span>${esc(t('set.satd'))}</span></div><label class="switch"><span class="sr-only">${esc(t('set.sat'))}</span><input type="checkbox" data-act="saturday" ${tt.showSaturday ? 'checked' : ''}><span></span></label></div>
    <div class="setting"><div class="l"><b>${esc(t('set.name'))}</b></div><div class="field" style="flex:1 1 260px;max-width:320px"><label class="sr-only" for="tn">${esc(t('set.name'))}</label><input class="input" id="tn" data-field="tt-name" value="${esc(tt.name)}" placeholder="${esc(t('set.nameph'))}"></div></div>
    <div class="setting"><div class="l"><b>${esc(t('ed.cycle'))}</b><span>${esc(t('ed.cycle.d'))}</span></div><div class="seg" role="group"><button type="button" data-act="set-cycle" data-value="weekly" aria-pressed="${tt.cycle !== 'ab' ? 'true' : 'false'}">${esc(t('cycle.weekly'))}</button><button type="button" data-act="set-cycle" data-value="ab" aria-pressed="${tt.cycle === 'ab' ? 'true' : 'false'}">${esc(t('cycle.ab'))}</button></div></div>
    ${tt.cycle === 'ab' ? `<div class="setting"><div class="l"><b>${esc(t('ed.thisweek'))}</b></div><div class="seg" role="group"><button type="button" data-act="anchor" data-value="a" aria-pressed="${weekCycleLetter(todayKey, tt.cycleAnchor, tt.timezone) === 'a' ? 'true' : 'false'}">${esc(t('cycle.a'))}</button><button type="button" data-act="anchor" data-value="b" aria-pressed="${weekCycleLetter(todayKey, tt.cycleAnchor, tt.timezone) === 'b' ? 'true' : 'false'}">${esc(t('cycle.b'))}</button></div></div>` : ''}
  </section>
  <section class="card card-pad"><h2 class="card-title" style="margin-bottom:12px">${esc(t('tt.switch'))}</h2><div class="seg" role="group" aria-label="${esc(t('tt.switch'))}">${timetables}</div><div class="row" style="margin-top:12px">${env.timetables.length < 2 ? `<button class="btn btn-secondary" type="button" data-act="add-tt">${ico('i-plus', 'icon icon-sm')}<span>${esc(t('tt.add'))}</span></button>` : `<button class="btn btn-danger" type="button" data-act="del-tt">${esc(t('tt.remove'))}</button>`}</div></section>
  <section class="card card-pad" id="szunetek"><div class="card-head"><div><h2 class="card-title">${esc(t('set.breaks'))}</h2><p class="muted" style="font-size:var(--ora-text-sm);margin-top:4px">${esc(t('set.breaksd'))}</p></div></div>${holidays}<div style="margin-top:12px"><button class="btn btn-secondary" type="button" data-act="add-holiday">${ico('i-plus', 'icon icon-sm')}<span>${esc(t('set.addbreak'))}</span></button></div></section>
  <section class="card card-pad"><div class="card-head"><h2 class="card-title">${esc(t('ov.list'))}</h2><button class="btn btn-secondary btn-sm" type="button" data-act="override">${esc(t('ov.add'))}</button></div>${overrides || `<p class="muted">${esc(t('ov.none'))}</p>`}</section>
  <section class="card card-pad"><h2 class="card-title" style="margin-bottom:12px">${esc(t('ntfy.title'))}</h2><p class="muted" style="font-size:var(--ora-text-sm)">${esc(t('ntfy.d'))}</p><div class="setting"><div class="l"><b>${esc(t('ntfy.title'))}</b></div><label class="switch"><span class="sr-only">${esc(t('ntfy.title'))}</span><input type="checkbox" data-act="notify" ${env.settings.notify ? 'checked' : ''}><span></span></label></div><div class="setting"><div class="l"><b>${esc(t('ntfy.lead'))}</b></div><div class="seg" role="group">${[5, 10, 15].map((min) => `<button type="button" data-act="notify-lead" data-value="${min}" aria-pressed="${env.settings.notifyLead === min ? 'true' : 'false'}">${esc(t('ntfy.min', min))}</button>`).join('')}</div></div><div class="setting"><div class="l"><b>${esc(t('ics.btn'))}</b><span>${esc(t('ics.d'))}</span></div><button class="btn btn-secondary" type="button" data-act="ics">${ico('i-download', 'icon icon-sm')}<span>${esc(t('ics.btn'))}</span></button></div></section>
  <section class="card card-pad" id="account"><h2 class="card-title" style="margin-bottom:8px">${esc(t('sync.title'))}</h2><p class="muted" style="font-size:var(--ora-text-sm);margin-bottom:12px">${esc(t('sync.lead'))}</p>
    <div id="account-box"></div>
    <div class="setting"><div class="l"><b>${esc(t('sync.on'))}</b><span>${esc(t('sync.ond'))}</span></div><label class="switch"><span class="sr-only">${esc(t('sync.on'))}</span><input type="checkbox" data-act="sync-toggle" ${env.settings.sync ? 'checked' : ''}><span></span></label></div>
    <div class="row"><button class="btn btn-secondary" type="button" data-act="sync-now">${esc(t('sync.now'))}</button></div>
    <h3 class="card-title" style="margin:18px 0 8px">${esc(t('share.title'))}</h3><p class="muted" style="font-size:var(--ora-text-sm)">${esc(t('share.lead'))}</p>
    <div class="row" style="margin:12px 0"><div class="seg" role="group" aria-label="${esc(t('share.title'))}"><button type="button" data-act="share-perm" data-value="view" aria-pressed="true">${esc(t('share.view'))}</button><button type="button" data-act="share-perm" data-value="edit" aria-pressed="false">${esc(t('share.edit'))}</button></div><button class="btn btn-primary" type="button" data-act="share-create">${esc(t('share.create'))}</button></div>
    ${shareRows}
  </section>
  <section class="card card-pad"><h2 class="card-title" style="margin-bottom:16px">${esc(t('set.data'))}</h2><div class="notice ok" style="margin-bottom:16px">${ico('i-shield')}<span>${esc(t('set.privacy'))}</span></div>
    <div class="setting"><div class="l"><b>${esc(t('set.export'))}</b><span>${esc(t('set.exportd'))}</span></div><button class="btn btn-secondary" type="button" data-act="export">${ico('i-download', 'icon icon-sm')}<span>${esc(t('set.exportbtn'))}</span></button></div>
    <div class="setting"><div class="l"><b>${esc(t('set.import'))}</b><span>${esc(t('set.importd'))}</span></div><button class="btn btn-secondary" type="button" data-act="import">${ico('i-upload', 'icon icon-sm')}<span>${esc(t('set.importbtn'))}</span></button></div>
    <div class="setting"><div class="l"><b>${esc(t('set.install'))}</b><span>${esc(t('set.installd'))}</span></div><span class="badge">${ico('i-phone', 'icon icon-sm')}<span>${esc(t('set.offline'))}</span></span></div>
  </section>
  <section class="danger-zone"><div class="row between"><div><h2 class="card-title" style="color:var(--ora-neg)">${esc(t('set.danger'))}</h2><p class="muted" style="font-size:var(--ora-text-sm);margin-top:4px">${esc(t('set.dangerd'))}</p></div><button class="btn btn-danger" type="button" data-act="delete-all">${ico('i-trash', 'icon icon-sm')}<span>${esc(t('set.delete'))}</span></button></div></section>
  <p class="footer-note">${esc(t('set.about'))}</p></div>`;
}

export function renderPage(ctx) {
  const { t, route, tt, state, ui, readOnly, env, shares } = ctx;
  const flash = ui.flash ? `<div class="notice ${ui.flash.kind === 'err' ? 'warn' : 'ok'}" role="status">${esc(ui.flash.text)}</div>` : '';
  const shared = ctx.shared ? `<div class="notice banner" role="status">${ico('i-link')}<span><b>${esc(t('share.open'))}.</b> ${esc(t(ctx.shared.permission === 'edit' ? 'share.editable' : 'share.banner'))}</span></div>` : '';
  let body = '';
  if (route.name === 'week') body = weekPage(t, tt, state, ui);
  else if (route.name === 'planner') body = plannerPage(t, tt, state, ui, readOnly, route.tab);
  else if (route.name === 'edit' && route.step === 'slots') body = readOnly ? `<div class="notice">${esc(t('share.readonly'))}</div>` : slotsPage(t, tt, ui, state);
  else if (route.name === 'edit') body = readOnly ? `<div class="notice">${esc(t('share.readonly'))}</div>` : bellsPage(t, tt);
  else if (route.name === 'settings') body = settingsPage(t, env, tt, shares, state.dateKey);
  else body = specialNotice(t, tt, state.dateKey) + todayPage(t, tt, state, ui, readOnly);
  return shared + flash + body;
}

export function accountBox(t, user) {
  if (user) {
    return `<p><b>${esc(user.email)}</b></p><button class="btn btn-ghost" type="button" data-act="logout">${esc(t('sync.logout'))}</button>`;
  }
  return `<div class="stack"><div class="form-grid cols-2"><div class="field"><label for="acc-email">${esc(t('sync.email'))}</label><input class="input" id="acc-email" type="email" autocomplete="username" data-field="acc-email"></div><div class="field"><label for="acc-name">${esc(t('sync.name'))}</label><input class="input" id="acc-name" autocomplete="name" data-field="acc-name"></div></div><div class="field"><label for="acc-pass">${esc(t('sync.password'))}</label><input class="input" id="acc-pass" type="password" autocomplete="current-password" data-field="acc-pass"></div><div class="row"><button class="btn btn-primary" type="button" data-act="login">${esc(t('sync.login'))}</button><button class="btn btn-secondary" type="button" data-act="signup">${esc(t('sync.signup'))}</button></div></div>`;
}

export function sideNext(t, state) {
  if (!state || !state.next || state.kind === 'empty' || state.kind === 'off' || state.kind === 'after') return '';
  return `<div class="side-now"><div class="eyebrow">${esc(t('side.next'))}</div><div class="display" style="font-size:1.15rem;margin-top:4px">${esc(state.next.name)}</div><div class="muted" style="font-size:var(--ora-text-sm)">${esc(state.next.room || '')}${state.next.room ? ' · ' : ''}<span class="time">${esc(state.next.start)}</span></div></div>`;
}
