// When someone deletes their EDUW Account, OraNow forgets them too:
// their timetable, share links, logins and the account itself.
export async function forgetUser(env, userId) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM shares WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM documents WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(userId)
  ]);
}

export async function deleteByEduwId(env, eduwId) {
  if (!eduwId) return 0;
  const { results } = await env.DB.prepare('SELECT id FROM users WHERE eduw_id = ?').bind(eduwId).all();
  for (const u of results || []) await forgetUser(env, u.id);
  return (results || []).length;
}
