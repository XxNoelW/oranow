import { activeTimetable, addBell, addTimetable, applyTemplate, createDefault, lessonOwner, moveBell, removeBell, removeDue, removeLesson, removeOverride, removeSpecial, removeSubject, removeAbsence, toggleMadeUp, upsertAbsence, removeTimetable, setZeroPeriod, SPECIAL_KINDS, touch, upsertDue, upsertLesson, upsertOverride, upsertSpecial, upsertSubject, validateImport } from './model.js';
import { anchorForLetter, canonicalTime, computeDay, parseTime } from './time.js';
import { buildIcs } from './ics.js';
import { applyStatic, getLang, setLang, t } from './i18n.js';
import { applyTheme, isDark, watchSystem } from './theme.js';
import { current, replace, save } from './store.js';
import { accountBox, renderPage, sideNext, slotFields } from './views.js';
import { SYNC_URL } from './config.js';
import { createShare, eduwFinish, eduwStart, getToken, listShares, logout, openShare, revokeShare, saveShare, setToken, syncDocument } from './sync.js';
import { enableNotifications, maybeNotify } from './notify.js';

const ui = {
  weekOffset: 0,
  editDay: 1,
  sel: null,
  subjectId: null,
  pastOpen: false,
  flash: null,
  cycleFilter: 'auto',
  slotCycle: 'all',
  sharePerm: 'view',
  user: null,
  shares: [],
  calTest: 0,
  calSpecial: 0,
  hwDoneOpen: false,
  testPastOpen: false,
  spPastOpen: false,
  dueEdit: null,
  spEdit: null
};

let shared = null;
let syncTimer = 0;
let lastSig = '';

function envNow() {
  return shared ? shared.env : current();
}

function ttNow() {
  return activeTimetable(envNow());
}

function readOnly() {
  return !!(shared && shared.permission !== 'edit');
}

function route() {
  const parts = (location.hash || '#/today').replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'share' && parts[1]) return { name: 'share', code: decodeURIComponent(parts.slice(1).join('/')) };
  if (parts[0] === 'edit') return { name: 'edit', step: parts[1] === 'slots' ? 'slots' : 'bells' };
  if (parts[0] === 'planner') return { name: 'planner', tab: parts[1] === 'tests' ? 'tests' : parts[1] === 'absences' ? 'absences' : 'homework' };
  if (parts[0] === 'week' || parts[0] === 'settings') return { name: parts[0] };
  return { name: 'today' };
}

function persist() {
  const env = envNow();
  touch(env);
  if (shared) {
    if (shared.permission === 'edit') {
      saveShare(shared.code, env).then((result) => {
        if (!result.ok) flash(t('sync.err'), 'err');
      });
    }
    return;
  }
  save();
  scheduleSync();
}

function scheduleSync() {
  const env = current();
  if (shared || !env.settings.sync || !getToken()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => runSync(false), 700);
}

async function runSync(manual) {
  const env = current();
  if (!getToken()) {
    if (manual) flash(t('sync.need'), 'err');
    return;
  }
  const result = await syncDocument(env);
  if (result.replace) {
    replace(result.replace);
    flash(t('sync.pulled'));
    draw();
    return;
  }
  if (!result.ok) {
    flash(result.status === 0 ? t('sync.offline') : t('sync.err'), 'err');
    return;
  }
  if (manual) flash(t('sync.ok'));
}

function flash(text, kind) {
  ui.flash = { text, kind: kind || 'ok' };
  const live = document.getElementById('status');
  if (live) live.textContent = text;
}

function stateNow() {
  return computeDay(ttNow(), new Date());
}

function draw() {
  const env = envNow();
  const tt = activeTimetable(env);
  const state = stateNow();
  const here = route();
  const view = here.name === 'share' ? 'today' : here.name;
  document.getElementById('main').innerHTML = renderPage({
    t, route: here.name === 'share' ? { name: 'today' } : here, tt, state, ui, readOnly: readOnly(), env, shares: ui.shares, shared
  });
  lockPlusFields(document.getElementById('main'));
  const tabNav = document.querySelector('.pl-tabs');
  const tabOn = tabNav && tabNav.querySelector('[aria-current="true"]');
  if (tabOn) tabNav.scrollLeft = Math.max(0, tabOn.offsetLeft + tabOn.offsetWidth - tabNav.clientWidth + 6);
  const side = document.getElementById('side-next');
  if (side) side.innerHTML = sideNext(t, state);
  document.querySelectorAll('[data-route]').forEach((link) => {
    const name = link.getAttribute('data-route');
    const on = name === 'edit' ? view === 'edit' : name === view;
    if (on) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  const titles = { today: 't.today', week: 't.week', settings: 't.settings', planner: 't.planner' };
  const key = here.name === 'edit' ? (here.step === 'slots' ? 't.edit.slots' : 't.edit.bells') : (titles[view] || 't.today');
  document.title = 'OraNow – ' + t(key);
  const box = document.getElementById('account-box');
  if (box) box.innerHTML = accountBox(t, ui.user);
  applyStatic(document.body);
  applyTheme(env.settings.theme);
  lastSig = signature(state);
}

function signature(state) {
  return [state.kind, state.dateKey, state.current && state.current.period, state.next && state.next.period, state.past.length, state.offReason].join('|');
}

function paintLive(state) {
  const cd = document.querySelector('[data-live="cd"]');
  if (cd) cd.textContent = formatCountdownSafe(state.countdownSec);
  const bar = document.querySelector('[data-live="bar"]');
  if (bar && state.progress) {
    const pct = Math.max(0, Math.min(100, state.progress.ratio * 100));
    bar.style.width = pct.toFixed(1) + '%';
    if (bar.parentElement) bar.parentElement.setAttribute('aria-valuenow', String(Math.round(pct)));
  }
  const clock = document.querySelector('[data-live="clock"]');
  if (clock) clock.textContent = state.parts.hour + ':' + String(state.parts.minute).padStart(2, '0');
  const mins = document.querySelector('[data-live="mins"]');
  if (mins) mins.textContent = t('next.in', Math.max(0, Math.ceil(state.nextInSec / 60)));
  const env = envNow();
  maybeNotify(state, env.settings, {
    title: t('ntfy.title2'),
    body: t('ntfy.body', state.next ? state.next.name : '', state.next ? state.next.room : '', Math.max(1, Math.ceil(state.nextInSec / 60)))
  });
}

function formatCountdownSafe(seconds) {
  const sec = Math.max(0, Math.ceil(seconds || 0));
  return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
}

function tick() {
  const here = route();
  if (document.hidden) return;
  if (here.name !== 'today' && here.name !== 'share' && here.name !== 'week') return;
  const state = stateNow();
  const sig = signature(state);
  if (sig !== lastSig || here.name === 'week') {
    if (sig !== lastSig) draw();
  } else paintLive(state);
}

function formOf(target) {
  const dialog = document.getElementById('modal');
  if (dialog && dialog.open && dialog.contains(target)) return dialog;
  return target.closest('[data-slot-form]') || document.querySelector('[data-slot-form]');
}

function field(form, name) {
  return form ? form.querySelector('[data-field="' + name + '"]') : null;
}

// ---- Timetable Plus (bought on the EDUW Account page; EDUW Plus, Max and Ultra include it) ----
const PLUS_URL = 'https://eduw.knoel99-morcik.workers.dev/account/upgrade?site=oranow';
const hasPlus = () => !!(ui.user && ui.user.plus);

// Members-only features (any EDUW membership: Plus, Max or Ultra).
const MEMBER_URL = 'https://eduw.knoel99-morcik.workers.dev/account/upgrade';
function openMemberModal() {
  const note = ui.user ? '' : `<p class="muted">${t('plus.signin')}</p>`;
  const cta = ui.user
    ? `<a class="btn btn-primary" href="${MEMBER_URL}">${t('member.cta')}</a>`
    : `<button class="btn btn-primary" type="button" data-act="eduw">${t('sync.eduw')}</button>`;
  openModal(t('member.title'), `<p>${t('member.body')}</p>${note}`, `<button class="btn btn-secondary" type="button" data-act="close">${t('btn.cancel')}</button>${cta}`);
}

function openAbsenceModal(id) {
  const item = id ? (ttNow().absences || []).find((a) => a.id === id) : null;
  ui.abEdit = item ? item.id : null;
  const today = stateNow().dateKey;
  openModal(item ? t('ab.edit') : t('ab.add'), `<div class="form-grid cols-2"><div class="field"><label for="ab-from">${t('pl.sp.from')}</label><input class="input" id="ab-from" type="date" value="${escapeAttr(item ? item.from : today)}"></div><div class="field"><label for="ab-to">${t('pl.sp.to')}</label><input class="input" id="ab-to" type="date" value="${escapeAttr(item ? item.to : today)}"></div></div><div class="field"><label for="ab-note">${t('f.note')}</label><textarea class="textarea" id="ab-note" maxlength="200" placeholder="${escapeAttr(t('ab.noteph'))}">${escapeAttr(item ? item.note : '')}</textarea></div>`, `<button class="btn btn-secondary" type="button" data-act="close">${t('btn.cancel')}</button><button class="btn btn-primary" type="button" data-act="ab-save">${t('btn.save')}</button>`);
}

function saveAbsenceModal() {
  const modal = document.getElementById('modal');
  const from = modal.querySelector('#ab-from').value;
  const result = upsertAbsence(ttNow(), { id: ui.abEdit || undefined, from, to: modal.querySelector('#ab-to').value || from, note: modal.querySelector('#ab-note').value });
  if (!result.ok) { flash(t(result.code === 'range' ? 'pl.sp.badrange' : 'due.need'), 'err'); draw(); return; }
  ui.abEdit = null;
  persist();
  closeModal();
  draw();
}

function openPlusModal() {
  const note = ui.user ? '' : `<p class="muted">${t('plus.signin')}</p>`;
  const cta = ui.user
    ? `<a class="btn btn-primary" href="${PLUS_URL}">${t('plus.cta')}</a>`
    : `<button class="btn btn-primary" type="button" data-act="eduw">${t('sync.eduw')}</button>`;
  openModal(t('plus.title'), `<p>${t('plus.body')}</p>${note}`, `<button class="btn btn-secondary" type="button" data-act="close">${t('btn.cancel')}</button>${cta}`);
}

// Teacher fields are a Plus feature: shown, but locked, on the free plan.
function lockPlusFields(root) {
  if (hasPlus() || !root) return;
  root.querySelectorAll('input[id$="teacher"], input[data-field="teacher"]').forEach((input) => {
    input.disabled = true;
    input.value = '';
    input.placeholder = '★ ' + t('plus.locked');
  });
}

function openModal(title, body, foot) {
  const modal = document.getElementById('modal');
  modal.innerHTML = `<form method="dialog"><div class="modal-head"><h2 id="modal-title">${title}</h2><button class="btn btn-ghost icon-btn sm" type="button" data-act="close" aria-label="${t('a.close')}"><svg class="icon" aria-hidden="true"><use href="icons.svg#i-x"/></svg></button></div><div class="modal-body">${body}</div><div class="modal-foot">${foot || ''}</div></form>`;
  lockPlusFields(modal);
  if (typeof modal.showModal === 'function') modal.showModal();
  const first = modal.querySelector('input:not([disabled]), select, textarea, button');
  if (first) first.focus();
}

function closeModal() {
  const modal = document.getElementById('modal');
  if (modal.open) modal.close();
}

function selectedLesson() {
  const tt = ttNow();
  if (!ui.sel) return null;
  return lessonOwner(tt, ui.sel.day, ui.sel.period, ui.slotCycle === 'all' ? null : ui.slotCycle);
}

function saveSlotFrom(form) {
  const tt = ttNow();
  if (!ui.sel || !form) return;
  const subjectId = field(form, 'subject') && field(form, 'subject').value;
  if (!subjectId) {
    flash(t('ed.nosubject'), 'err');
    return;
  }
  const result = upsertLesson(tt, {
    day: ui.sel.day,
    period: ui.sel.period,
    subjectId,
    room: field(form, 'room').value,
    teacher: field(form, 'teacher').value,
    note: field(form, 'note').value,
    span: field(form, 'span').checked ? 2 : 1,
    weekCycle: ui.slotCycle === 'a' || ui.slotCycle === 'b' ? ui.slotCycle : 'all'
  });
  if (!result.ok && result.code === 'span-blocked') {
    flash(t('ed.double.blocked'), 'err');
    field(form, 'span').checked = false;
    return;
  }
  ui.subjectId = subjectId;
  persist();
  closeModal();
  draw();
}

function onClick(event) {
  const button = event.target.closest('[data-act], [data-lang-set], [data-theme-set], [data-theme-toggle]');
  if (!button) return;
  if (button.hasAttribute('data-lang-set')) {
    setLang(button.getAttribute('data-lang-set'));
    envNow().settings.lang = getLang();
    envNow().settings.langPicked = true;
    persist();
    draw();
    return;
  }
  if (button.hasAttribute('data-theme-set')) {
    envNow().settings.theme = button.getAttribute('data-theme-set');
    persist();
    draw();
    return;
  }
  if (button.hasAttribute('data-theme-toggle')) {
    const mode = envNow().settings.theme;
    envNow().settings.theme = isDark(mode) ? 'light' : 'dark';
    persist();
    draw();
    return;
  }
  const act = button.getAttribute('data-act');
  const tt = ttNow();
  if (act === 'close') { closeModal(); return; }
  if (act === 'week') {
    const dir = Number(button.getAttribute('data-dir'));
    ui.weekOffset = dir === 0 ? 0 : ui.weekOffset + dir;
    draw();
    return;
  }
  if (act === 'cycle-filter') { ui.cycleFilter = button.getAttribute('data-filter'); draw(); return; }
  if (act === 'slot-cycle' || act === 'lesson-cycle') { ui.slotCycle = button.getAttribute('data-filter'); draw(); return; }
  if (act === 'toggle-past') { ui.pastOpen = !ui.pastOpen; draw(); return; }
  if (act === 'edit-day') { ui.editDay = Number(button.getAttribute('data-day')); draw(); return; }
  if (act === 'pick-subject') { ui.subjectId = button.getAttribute('data-id'); draw(); return; }
  if (act === 'open-slot') {
    ui.sel = { day: Number(button.getAttribute('data-day')), period: Number(button.getAttribute('data-period')) };
    const existing = lessonOwner(tt, ui.sel.day, ui.sel.period, ui.slotCycle === 'all' ? null : ui.slotCycle);
    if (!existing && ui.subjectId) {
      upsertLesson(tt, { day: ui.sel.day, period: ui.sel.period, subjectId: ui.subjectId, room: (tt.subjects.find((s) => s.id === ui.subjectId) || {}).room || '', teacher: (tt.subjects.find((s) => s.id === ui.subjectId) || {}).teacher || '', note: '', span: 1, weekCycle: ui.slotCycle === 'a' || ui.slotCycle === 'b' ? ui.slotCycle : 'all' });
      persist();
    }
    draw();
    if (window.matchMedia('(max-width: 799px)').matches) openSlotModal();
    return;
  }
  if (act === 'save-slot') { saveSlotFrom(formOf(button)); return; }
  if (act === 'clear-slot') {
    if (ui.sel) removeLesson(tt, ui.sel.day, ui.sel.period, ui.slotCycle === 'all' ? null : ui.slotCycle);
    persist();
    closeModal();
    draw();
    return;
  }
  if (act === 'swatch') {
    const sub = tt.subjects.find((item) => item.id === (selectedLesson() ? selectedLesson().subjectId : ui.subjectId));
    if (sub) sub.color = button.getAttribute('data-color');
    persist();
    draw();
    return;
  }
  if (act === 'new-subject' || act === 'edit-subject') { openSubjectModal(act === 'edit-subject'); return; }
  if (act === 'save-subject') { saveSubjectModal(); return; }
  if (act === 'delete-subject') {
    if (ui.subjectId && !removeSubject(tt, ui.subjectId)) flash(t('f.subused'), 'err');
    else ui.subjectId = null;
    persist();
    closeModal();
    draw();
    return;
  }
  if (act === 'add-bell') { addBell(tt); persist(); draw(); return; }
  if (act === 'del-bell') { removeBell(tt, Number(button.getAttribute('data-period'))); persist(); draw(); return; }
  if (act === 'move-bell') {
    moveBell(tt, Number(button.getAttribute('data-period')), event.shiftKey ? 1 : -1);
    persist();
    draw();
    return;
  }
  if (act === 'template') {
    const snapshot = { bells: tt.bells.map((item) => ({ ...item })), lessons: tt.lessons.map((item) => ({ ...item })) };
    const removed = applyTemplate(tt, button.getAttribute('data-template')).removed;
    if (removed && !window.confirm(t('ed.tpl.warn'))) {
      tt.bells = snapshot.bells;
      tt.lessons = snapshot.lessons;
      draw();
      return;
    }
    persist();
    draw();
    return;
  }
  if (act === 'due-add') { openDueModal({ choose: true }); return; }
  if (act === 'hw-add') { openDueModal({ kind: 'homework' }); return; }
  if (act === 'test-add') { openDueModal({ kind: 'test' }); return; }
  if (act === 'due-edit') {
    const item = (tt.dueItems || []).find((due) => due.id === button.getAttribute('data-id'));
    if (item) openDueModal({ kind: item.kind, item });
    return;
  }
  if (act === 'save-due') { saveDueModal(); return; }
  if (act === 'del-due') {
    if (ui.dueEdit && ui.dueEdit.id && window.confirm(t('pl.delask'))) {
      removeDue(tt, ui.dueEdit.id);
      persist();
      closeModal();
      draw();
    }
    return;
  }
  if ((act === 'sp-add' || act === 'sp-edit' || act === 'override' || (act === 'set-cycle' && button.getAttribute('data-value') === 'ab') || (act === 'cal-pick' && button.getAttribute('data-cal') === 'special')) && !hasPlus() && !readOnly()) {
    openPlusModal();
    return;
  }
  if (act === 'sp-add') { openSpecialModal(null, stateNow().dateKey); return; }
  if (act === 'sp-edit') { openSpecialModal(button.getAttribute('data-id'), null); return; }
  if (act === 'save-sp') { saveSpecialModal(); return; }
  if (act === 'del-sp') {
    if (ui.spEdit && window.confirm(t('pl.delask'))) {
      removeSpecial(tt, ui.spEdit);
      persist();
      closeModal();
      draw();
    }
    return;
  }
  if (act === 'cal-month') {
    const key = button.getAttribute('data-cal') === 'special' ? 'calSpecial' : 'calTest';
    const dir = Number(button.getAttribute('data-dir'));
    ui[key] = dir === 0 ? 0 : ui[key] + dir;
    draw();
    return;
  }
  if (act === 'cal-pick') {
    if (readOnly()) return;
    const date = button.getAttribute('data-date');
    if (button.getAttribute('data-cal') === 'special') {
      const existing = (tt.specialDays || []).find((d) => d.from <= date && date <= d.to);
      openSpecialModal(existing ? existing.id : null, date);
    } else openDueModal({ kind: 'test', date });
    return;
  }
  if (act === 'hw-done') { ui.hwDoneOpen = !ui.hwDoneOpen; draw(); return; }
  if (act === 'test-past') { ui.testPastOpen = !ui.testPastOpen; draw(); return; }
  if (act === 'sp-past') { ui.spPastOpen = !ui.spPastOpen; draw(); return; }
  if (act === 'override') { openOverrideModal(Number(button.getAttribute('data-period')) || 1); return; }
  if (act === 'save-override') { saveOverrideModal(); return; }
  if (act === 'del-override') { removeOverride(tt, button.getAttribute('data-id')); persist(); draw(); return; }
  if (act === 'add-holiday') { openHolidayModal(null); return; }
  if (act === 'edit-holiday') { openHolidayModal(button.getAttribute('data-id')); return; }
  if (act === 'save-holiday') { saveHolidayModal(); return; }
  if (act === 'del-holiday') {
    tt.holidays = tt.holidays.filter((item) => item.id !== button.getAttribute('data-id'));
    persist();
    draw();
    return;
  }
  if (act === 'week-start') { tt.weekStart = button.getAttribute('data-value') === 'sun' ? 'sun' : 'mon'; persist(); draw(); return; }
  if (act === 'set-cycle') { tt.cycle = button.getAttribute('data-value') === 'ab' ? 'ab' : 'weekly'; persist(); draw(); return; }
  if (act === 'anchor') {
    tt.cycleAnchor = anchorForLetter(stateNow().dateKey, button.getAttribute('data-value'), tt.timezone);
    persist();
    draw();
    return;
  }
  if (act === 'switch-tt') { envNow().activeId = button.getAttribute('data-id'); persist(); draw(); return; }
  if (act === 'add-tt') {
    const added = addTimetable(envNow());
    if (!added.ok) flash(t('tt.limit'), 'err');
    persist();
    draw();
    return;
  }
  if (act === 'del-tt') { removeTimetable(envNow(), tt.id); persist(); draw(); return; }
  if (act === 'notify-lead') { envNow().settings.notifyLead = Number(button.getAttribute('data-value')); persist(); draw(); return; }
  if (act === 'export') { download('oranow.json', JSON.stringify(envNow(), null, 2) + '\n', 'application/json'); return; }
  if (act === 'ics') { download('oranow.ics', buildIcs(tt, new Date(), 12), 'text/calendar'); return; }
  if (act === 'import') { document.getElementById('import-file').click(); return; }
  if (act === 'delete-all') { openDeleteModal(); return; }
  if (act === 'confirm-delete') { confirmDelete(); return; }
  if (act === 'plus') { openPlusModal(); return; }
  if (act === 'member') { openMemberModal(); return; }
  if (act === 'ab-made') return; // handled on change
  if ((act === 'ab-add' || act === 'ab-edit' || act === 'ab-save') && !(ui.user && ui.user.member)) { openMemberModal(); return; }
  if (act === 'ab-add') { openAbsenceModal(null); return; }
  if (act === 'ab-edit') { openAbsenceModal(button.getAttribute('data-id')); return; }
  if (act === 'ab-save') { saveAbsenceModal(); return; }
  if (act === 'ab-del') {
    if (window.confirm(t('pl.delask'))) { removeAbsence(tt, button.getAttribute('data-id')); persist(); draw(); }
    return;
  }
  if (act === 'eduw') { button.disabled = true; eduwStart().catch(() => { button.disabled = false; flash(t('sync.eduwFailed'), 'err'); draw(); }); return; }
  if (act === 'logout') { logout(); setToken(''); ui.user = null; current().settings.sync = false; save(); draw(); return; }
  if (act === 'sync-now') { runSync(true).then(draw); return; }
  if (act === 'share-perm') { ui.sharePerm = button.getAttribute('data-value'); draw(); return; }
  if (act === 'share-create') { makeShare(); return; }
  if (act === 'revoke-share') { revokeShare(button.getAttribute('data-id')).then(() => refreshAccount()); return; }
  if (act === 'copy-code') {
    const code = button.getAttribute('data-code');
    if (navigator.clipboard) navigator.clipboard.writeText(code).catch(() => {});
    flash(t('share.copied'));
    return;
  }
}

function onChange(event) {
  const tt = ttNow();
  const env = envNow();
  if (event.target.matches('[data-act="zero"]')) {
    if (!setZeroPeriod(tt, event.target.checked)) flash(t('ed.zero.room'), 'err');
    persist();
    draw();
    return;
  }
  if (event.target.matches('[data-act="ab-made"]')) {
    toggleMadeUp(tt, event.target.getAttribute('data-id'), event.target.getAttribute('data-key'));
    persist();
    draw();
    return;
  }
  if (event.target.matches('[data-act="saturday"]')) { tt.showSaturday = event.target.checked; persist(); draw(); return; }
  if (event.target.matches('[data-act="notify"]')) {
    env.settings.notify = event.target.checked;
    persist();
    if (event.target.checked) {
      enableNotifications().then((permission) => {
        if (permission === 'denied') flash(t('ntfy.denied'), 'err');
        draw();
      });
    } else draw();
    return;
  }
  if (event.target.matches('[data-act="sync-toggle"]')) {
    env.settings.sync = event.target.checked;
    persist();
    if (event.target.checked) runSync(true).then(draw);
    else draw();
    return;
  }
  if (event.target.matches('[data-act="due-toggle"]')) {
    const item = (tt.dueItems || []).find((due) => due.id === event.target.getAttribute('data-id'));
    if (item) item.done = event.target.checked;
    persist();
    draw();
  }
}

function onInput(event) {
  const tt = ttNow();
  if (event.target.matches('[data-bell]')) {
    const bell = tt.bells.find((item) => item.period === Number(event.target.getAttribute('data-bell')));
    if (bell) bell[event.target.getAttribute('data-field')] = event.target.value.trim();
    return;
  }
  if (event.target.matches('[data-field="tt-name"]')) {
    tt.name = event.target.value.slice(0, 80);
    persist();
  }
}

function onBlur(event) {
  if (!event.target.matches('[data-bell]')) return;
  const bell = ttNow().bells.find((item) => item.period === Number(event.target.getAttribute('data-bell')));
  if (!bell) return;
  const fieldName = event.target.getAttribute('data-field');
  const mins = parseTime(bell[fieldName]);
  if (mins != null) {
    bell[fieldName] = canonicalTime(mins);
    const hour = Math.floor(mins / 60);
    event.target.value = hour + ':' + String(mins % 60).padStart(2, '0');
  }
  persist();
}

function openSlotModal() {
  const tt = ttNow();
  const owner = selectedLesson();
  const sub = owner ? tt.subjects.find((item) => item.id === owner.subjectId) : tt.subjects.find((item) => item.id === ui.subjectId);
  const bell = tt.bells.find((item) => item.period === ui.sel.period);
  openModal(t('dyn.slot', '', t('period.n', ui.sel.period)) + (bell ? ' · ' + bell.start : ''), `<div data-slot-form>${slotFields(t, tt, ui, owner, sub, 'm')}</div>`, '');
}

function openSubjectModal(editing) {
  const tt = ttNow();
  const sub = editing ? tt.subjects.find((item) => item.id === ui.subjectId) : null;
  const colors = ['coral', 'orange', 'gold', 'olive', 'teal', 'sky', 'slate', 'plum', 'pink', 'stone'].map((color) => `<button type="button" class="swatch" style="--sc:var(--ora-sc-${color})" data-act="draft-color" data-color="${color}" aria-pressed="${(sub ? sub.color : 'sky') === color ? 'true' : 'false'}" aria-label="${t('a.col.' + color)}"></button>`).join('');
  openModal(editing ? t('f.editsub') : t('f.newsub'), `<div class="field"><label for="sub-name">${t('f.name')}</label><input class="input" id="sub-name" value="${escapeAttr(sub ? sub.name : '')}"></div><div class="form-grid cols-2"><div class="field"><label for="sub-short">${t('f.short')}</label><input class="input" id="sub-short" placeholder="${t('f.shortph')}" value="${escapeAttr(sub ? sub.short : '')}"></div><div class="field"><label for="sub-room">${t('f.room')}</label><input class="input" id="sub-room" value="${escapeAttr(sub ? sub.room : '')}"></div></div><div class="field"><label for="sub-teacher">${t('f.teacher')}</label><input class="input" id="sub-teacher" value="${escapeAttr(sub ? sub.teacher : '')}"></div><div class="field"><span class="label">${t('f.color')}</span><div class="swatches" id="sub-colors">${colors}</div></div>`, `<button class="btn btn-primary" type="button" data-act="save-subject">${t('btn.save')}</button>${editing ? `<button class="btn btn-danger" type="button" data-act="delete-subject">${t('f.subdel')}</button>` : ''}`);
  ui.draftColor = sub ? sub.color : 'sky';
}

function saveSubjectModal() {
  const modal = document.getElementById('modal');
  const existing = ttNow().subjects.find((item) => item.id === ui.subjectId);
  const result = upsertSubject(ttNow(), {
    id: modal.querySelector('[data-act="delete-subject"]') ? ui.subjectId : undefined,
    name: modal.querySelector('#sub-name').value,
    short: modal.querySelector('#sub-short').value,
    room: modal.querySelector('#sub-room').value,
    teacher: modal.querySelector('#sub-teacher').value,
    color: ui.draftColor || (existing && existing.color) || 'sky'
  });
  if (!result.ok) { flash(t('ed.nosubject'), 'err'); return; }
  ui.subjectId = result.subject.id;
  persist();
  closeModal();
  draw();
}

/** Homework or test form. opts: { kind, item, date, choose } – choose shows a homework/test picker. */
function openDueModal(opts) {
  const tt = ttNow();
  const item = opts.item || null;
  const kind = item ? item.kind : (opts.kind === 'test' ? 'test' : 'homework');
  ui.dueEdit = { id: item ? item.id : null, kind, choose: !!opts.choose };
  const options = tt.subjects.map((sub) => `<option value="${escapeAttr(sub.id)}" ${item && item.subjectId === sub.id ? 'selected' : ''}>${escapeAttr(sub.name)}</option>`).join('');
  const isTest = kind === 'test';
  const date = item ? item.due : (opts.date || (isTest ? stateNow().dateKey : addDaysKey(stateNow().dateKey, 1)));
  const picker = opts.choose ? `<div class="field"><label for="due-kind">${t('due.kind')}</label><select class="select" id="due-kind"><option value="homework">${t('due.hw')}</option><option value="test">${t('due.test')}</option></select></div>` : '';
  const title = item ? t(isTest ? 'pl.test.edit' : 'pl.hw.edit') : (opts.choose ? t('due.add') : t(isTest ? 'pl.test.add' : 'pl.hw.add'));
  openModal(title, `${picker}<div class="field"><label for="due-title">${t(isTest && !opts.choose ? 'pl.test.what' : 'pl.hw.what')}</label><input class="input" id="due-title" maxlength="60" placeholder="${escapeAttr(t(isTest && !opts.choose ? 'pl.test.whatph' : 'pl.hw.whatph'))}" value="${escapeAttr(item ? item.title : '')}"></div><div class="form-grid cols-2"><div class="field"><label for="due-sub">${t('f.subject')}</label><select class="select" id="due-sub"><option value=""></option>${options}</select></div><div class="field"><label for="due-date">${t(isTest && !opts.choose ? 'pl.test.date' : 'pl.handin.label')}</label><input class="input" id="due-date" type="date" value="${escapeAttr(date)}"></div></div><div class="field"><label for="due-note">${t('f.note')}</label><textarea class="textarea" id="due-note" maxlength="200" placeholder="${escapeAttr(t(isTest ? 'pl.test.noteph' : 'pl.hw.noteph'))}">${escapeAttr(item ? item.note : '')}</textarea></div>`, `${item ? `<button class="btn btn-danger" type="button" data-act="del-due">${t('pl.delete')}</button>` : `<button class="btn btn-secondary" type="button" data-act="close">${t('btn.cancel')}</button>`}<button class="btn btn-primary" type="button" data-act="save-due">${t('btn.save')}</button>`);
}

function addDaysKey(key, days) {
  const d = new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10)) + days, 12));
  return d.toISOString().slice(0, 10);
}

function saveDueModal() {
  const modal = document.getElementById('modal');
  const tt = ttNow();
  const edit = ui.dueEdit || { kind: 'homework' };
  const old = edit.id ? (tt.dueItems || []).find((d) => d.id === edit.id) : null;
  const picked = modal.querySelector('#due-kind');
  const result = upsertDue(tt, {
    id: edit.id || undefined,
    title: modal.querySelector('#due-title').value,
    kind: picked ? picked.value : edit.kind,
    due: modal.querySelector('#due-date').value,
    subjectId: modal.querySelector('#due-sub').value,
    note: modal.querySelector('#due-note').value,
    done: old ? old.done : false
  });
  if (!result.ok) { flash(t('due.need'), 'err'); draw(); return; }
  ui.dueEdit = null;
  persist();
  closeModal();
  draw();
}

function openSpecialModal(id, date) {
  const item = id ? (ttNow().specialDays || []).find((d) => d.id === id) : null;
  ui.spEdit = item ? item.id : null;
  const kinds = SPECIAL_KINDS.map((k) => `<option value="${k}" ${(item ? item.kind : 'trip') === k ? 'selected' : ''}>${t('pl.sp.kind.' + k)}</option>`).join('');
  const from = item ? item.from : date;
  const to = item ? item.to : date;
  openModal(item ? t('pl.sp.edit') : t('pl.sp.add'), `<div class="field"><label for="sp-title">${t('pl.sp.what')}</label><input class="input" id="sp-title" maxlength="60" placeholder="${escapeAttr(t('pl.sp.whatph'))}" value="${escapeAttr(item ? item.title : '')}"></div><div class="field"><label for="sp-kind">${t('due.kind')}</label><select class="select" id="sp-kind">${kinds}</select></div><div class="form-grid cols-2"><div class="field"><label for="sp-from">${t('pl.sp.from')}</label><input class="input" id="sp-from" type="date" value="${escapeAttr(from)}"></div><div class="field"><label for="sp-to">${t('pl.sp.to')}</label><input class="input" id="sp-to" type="date" value="${escapeAttr(to)}"></div></div><div class="field"><label for="sp-note">${t('f.note')}</label><textarea class="textarea" id="sp-note" maxlength="200" placeholder="${escapeAttr(t('pl.sp.noteph'))}">${escapeAttr(item ? item.note : '')}</textarea></div>`, `${item ? `<button class="btn btn-danger" type="button" data-act="del-sp">${t('pl.delete')}</button>` : `<button class="btn btn-secondary" type="button" data-act="close">${t('btn.cancel')}</button>`}<button class="btn btn-primary" type="button" data-act="save-sp">${t('btn.save')}</button>`);
}

function saveSpecialModal() {
  const modal = document.getElementById('modal');
  const from = modal.querySelector('#sp-from').value;
  const result = upsertSpecial(ttNow(), {
    id: ui.spEdit || undefined,
    title: modal.querySelector('#sp-title').value,
    kind: modal.querySelector('#sp-kind').value,
    from,
    to: modal.querySelector('#sp-to').value || from,
    note: modal.querySelector('#sp-note').value
  });
  if (!result.ok) { flash(t(result.code === 'range' ? 'pl.sp.badrange' : 'due.need'), 'err'); draw(); return; }
  ui.spEdit = null;
  persist();
  closeModal();
  draw();
}

function openOverrideModal(period) {
  const bells = ttNow().bells.map((bell) => `<option value="${bell.period}" ${bell.period === period ? 'selected' : ''}>${t('period.n', bell.period)}</option>`).join('');
  openModal(t('ov.add'), `<div class="form-grid cols-2"><div class="field"><label for="ov-date">${t('due.when')}</label><input class="input" id="ov-date" type="date" value="${stateNow().dateKey}"></div><div class="field"><label for="ov-period">${t('ov.period')}</label><select class="select" id="ov-period">${bells}</select></div></div><div class="field"><label for="ov-type">${t('due.kind')}</label><select class="select" id="ov-type"><option value="cancelled">${t('ov.cancelled')}</option><option value="substitute">${t('ov.substitute')}</option><option value="moved">${t('ov.moved')}</option></select></div><div class="field"><label for="ov-to">${t('ov.to')}</label><select class="select" id="ov-to"><option value=""></option>${bells}</select></div><div class="field"><label for="ov-subject">${t('ov.subject')}</label><input class="input" id="ov-subject"></div><div class="form-grid cols-2"><div class="field"><label for="ov-room">${t('f.room')}</label><input class="input" id="ov-room"></div><div class="field"><label for="ov-teacher">${t('f.teacher')}</label><input class="input" id="ov-teacher"></div></div><div class="field"><label for="ov-note">${t('f.note')}</label><textarea class="textarea" id="ov-note"></textarea></div>`, `<button class="btn btn-secondary" type="button" data-act="close">${t('btn.cancel')}</button><button class="btn btn-primary" type="button" data-act="save-override">${t('btn.save')}</button>`);
}

function saveOverrideModal() {
  const modal = document.getElementById('modal');
  const result = upsertOverride(ttNow(), {
    date: modal.querySelector('#ov-date').value,
    period: Number(modal.querySelector('#ov-period').value),
    type: modal.querySelector('#ov-type').value,
    toPeriod: Number(modal.querySelector('#ov-to').value),
    subject: modal.querySelector('#ov-subject').value,
    room: modal.querySelector('#ov-room').value,
    teacher: modal.querySelector('#ov-teacher').value,
    note: modal.querySelector('#ov-note').value
  });
  if (!result.ok) { flash(t('due.need'), 'err'); return; }
  persist();
  closeModal();
  draw();
}

function openHolidayModal(id) {
  const holiday = id ? ttNow().holidays.find((item) => item.id === id) : null;
  ui.holidayId = id;
  openModal(t('set.addbreak'), `<div class="field"><label for="hol-label">${t('set.bl')}</label><input class="input" id="hol-label" placeholder="${t('set.blph')}" value="${escapeAttr(holiday ? holiday.label : '')}"></div><div class="form-grid cols-2"><div class="field"><label for="hol-from">${t('set.from')}</label><input class="input" id="hol-from" type="date" value="${holiday ? holiday.from : ''}"></div><div class="field"><label for="hol-to">${t('set.to')}</label><input class="input" id="hol-to" type="date" value="${holiday ? holiday.to : ''}"></div></div>`, `<button class="btn btn-secondary" type="button" data-act="close">${t('btn.cancel')}</button><button class="btn btn-primary" type="button" data-act="save-holiday">${t('btn.save')}</button>`);
}

function saveHolidayModal() {
  const modal = document.getElementById('modal');
  const label = modal.querySelector('#hol-label').value.trim();
  const from = modal.querySelector('#hol-from').value;
  const to = modal.querySelector('#hol-to').value || from;
  if (!label || !from || to < from) { flash(t('set.break.err'), 'err'); return; }
  const tt = ttNow();
  if (ui.holidayId) {
    const holiday = tt.holidays.find((item) => item.id === ui.holidayId);
    if (holiday) Object.assign(holiday, { label, from, to });
  } else tt.holidays.push({ id: 'h' + Date.now().toString(36), label, from, to });
  persist();
  closeModal();
  draw();
}

function openDeleteModal() {
  openModal(t('set.danger'), `<p>${t('set.confirm')}</p>`, `<button class="btn btn-secondary" type="button" data-act="close">${t('btn.cancel')}</button><button class="btn btn-danger" type="button" data-act="confirm-delete">${t('set.delete')}</button>`);
}

function confirmDelete() {
  const previous = current().settings;
  const fresh = createDefault(previous);
  fresh.settings = { ...previous, sync: false, notify: false };
  replace(fresh);
  setToken('');
  ui.user = null;
  shared = null;
  closeModal();
  flash(t('set.deleted'));
  if (location.hash !== '#/today') location.hash = '#/today';
  else draw();
}

// Back from EDUW Account with a sign-in code: start the OraNow session and turn sync on.
async function finishEduw() {
  const result = await eduwFinish();
  if (!result) return;
  if (!result.ok) {
    flash(result.status === 0 ? t('sync.offline') : (result.data && result.data.error === 'eduw-unverified' ? t('sync.eduwUnverified') : t('sync.eduwFailed')), 'err');
    draw();
    return;
  }
  setToken(result.data.token);
  ui.user = result.data.user;
  current().settings.sync = true;
  save();
  await runSync(true);
  draw();
}

async function makeShare() {
  if (!getToken()) { flash(t('sync.need'), 'err'); draw(); return; }
  const result = await createShare(ui.sharePerm);
  if (!result.ok) { flash(t('sync.err'), 'err'); draw(); return; }
  openModal(t('share.title'), `<p>${t('share.once')}</p><p class="display" style="font-size:2rem;letter-spacing:.08em">${result.data.code}</p>`, `<button class="btn btn-primary" type="button" data-act="copy-code" data-code="${result.data.code}">${t('share.copy')}</button>`);
  refreshAccount();
}

async function refreshAccount() {
  if (!getToken()) { ui.user = null; ui.shares = []; return; }
  try {
    const response = await fetch(SYNC_URL + '/api/me', { headers: { authorization: 'Bearer ' + getToken() } });
    const me = await response.json();
    ui.user = me && me.user ? me.user : null;
    const shares = await listShares();
    ui.shares = shares.ok && shares.data.shares ? shares.data.shares : [];
  } catch (e) {
    ui.user = null;
    ui.shares = [];
  }
  if (route().name === 'settings' || route().name === 'planner') draw();
}

function download(name, text, type) {
  const blob = new Blob([text], { type });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function escapeAttr(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

async function onFile(event) {
  const file = event.target.files && event.target.files[0];
  event.target.value = '';
  if (!file) return;
  let data;
  try { data = JSON.parse(await file.text()); } catch (e) { flash(t('imp.bad'), 'err'); draw(); return; }
  const result = validateImport(data);
  if (!result.ok) { flash(t('imp.bad'), 'err'); draw(); return; }
  if (!window.confirm(t('imp.confirm'))) return;
  replace(result.doc);
  flash(t('imp.ok'));
  draw();
}

async function followHash() {
  const here = route();
  if (here.name === 'share') {
    const result = await openShare(here.code);
    if (!result.ok || !result.data || !result.data.document) {
      shared = null;
      flash(t('share.missing'), 'err');
      draw();
      return;
    }
    const parsed = validateImport(result.data.document);
    if (!parsed.ok) { flash(t('imp.bad'), 'err'); draw(); return; }
    shared = { code: here.code, permission: result.data.permission, env: parsed.doc };
  } else shared = null;
  if (here.name === 'settings') await refreshAccount();
  draw();
}

function bootQuery() {
  const params = new URLSearchParams(location.search);
  const env = current();
  let changed = false;
  if (params.get('lang') === 'en' || params.get('lang') === 'hu') { env.settings.lang = params.get('lang'); env.settings.langPicked = true; changed = true; }
  if (params.get('theme') === 'dark' || params.get('theme') === 'light' || params.get('theme') === 'auto') {
    env.settings.theme = params.get('theme');
    changed = true;
  }
  setLang(env.settings.lang);
  applyTheme(env.settings.theme);
  if (changed && !shared) save();
}

function registerWorker() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

document.addEventListener('click', (event) => {
  const swatch = event.target.closest('[data-act="draft-color"]');
  if (swatch) {
    ui.draftColor = swatch.getAttribute('data-color');
    swatch.parentElement.querySelectorAll('[data-act="draft-color"]').forEach((item) => item.setAttribute('aria-pressed', item === swatch ? 'true' : 'false'));
    return;
  }
  onClick(event);
});
document.addEventListener('change', onChange);
document.addEventListener('input', onInput);
document.addEventListener('focusout', onBlur);
document.getElementById('import-file').addEventListener('change', onFile);
window.addEventListener('hashchange', () => { ui.flash = null; followHash(); });
document.addEventListener('keydown', (event) => {
  if (!event.target.matches('[data-act="move-bell"]')) return;
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
  event.preventDefault();
  moveBell(ttNow(), Number(event.target.getAttribute('data-period')), event.key === 'ArrowUp' ? -1 : 1);
  persist();
  draw();
});

bootQuery();
finishEduw();
watchSystem(() => envNow().settings.theme, () => applyTheme(envNow().settings.theme));
registerWorker();
followHash();
if (getToken()) refreshAccount(); // knows Plus / membership right after a reload
setInterval(tick, 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
