const sent = new Set();

export async function enableNotifications() {
  if (!('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  try {
    return await Notification.requestPermission();
  } catch (e) {
    return 'denied';
  }
}

export function maybeNotify(state, settings, text) {
  if (!settings || !settings.notify) return;
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  if (!state || !state.next || state.kind === 'off' || state.kind === 'empty' || state.kind === 'after') return;
  const lead = (Number(settings.notifyLead) || 0) * 60;
  if (lead <= 0 || state.nextInSec <= 0 || state.nextInSec > lead) return;
  const tag = state.dateKey + ':' + state.next.period + ':' + state.next.start;
  if (sent.has(tag)) return;
  sent.add(tag);
  const title = text.title;
  const body = text.body;
  const controller = navigator.serviceWorker && navigator.serviceWorker.controller;
  if (controller) controller.postMessage({ type: 'notify', title, body, tag });
  else {
    try { new Notification(title, { body, tag }); } catch (e) { /* the page may be hidden */ }
  }
}
