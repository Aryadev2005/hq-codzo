import { loadLanes, auth, writeLog, body, memberOk, laneOk, CHANNELS, lanesFor } from './_lib.js';

// Webhook for automated senders (cron scripts, email automators).
// POST /api/events  headers: x-pass: <your passcode>  (or x-hook: <HQ_HOOK_KEY>)
// { member, lane, channel?: 'email', sent?, followups?, replies?, meetings?, won?, value?, note?, date? }
// Also works as GET with the same fields as query params plus key=<your passcode>.
export default async function handler(req, res) {
  const user = auth(req, res, { hook: req.method === 'POST' });
  if (!user) return;
  await loadLanes();
  try {
    const b = req.method === 'GET' ? req.query : await body(req);
    if (!user.founder && b.member !== user.name) return res.status(403).json({ error: 'You can only log your own outreach' });
    if (!lanesFor(user).includes(b.lane)) return res.status(403).json({ error: 'Not your lane' });
    const channel = b.channel || 'email';
    if (!memberOk(b.member)) return res.status(400).json({ error: 'Unknown member' });
    if (!laneOk(b.lane)) return res.status(400).json({ error: 'Unknown lane' });
    if (!CHANNELS.includes(channel)) return res.status(400).json({ error: 'Unknown channel' });
    const id = await writeLog({ ...b, channel, notes: b.note || b.notes || '', source: 'webhook' });
    res.status(200).json({ ok: true, id });
  } catch (e) {
    res.status(500).json({ error: String(e && e.message || e) });
  }
}
