import { loadLanes, auth, CHANNELS, num, listAll, parseLog, writeLog, readJSON, del, body, laneOk, memberOk, istDate, lanesFor } from './_lib.js';

export default async function handler(req, res) {
  const user = auth(req, res);
  if (!user) return;
  await loadLanes();
  const mine = lanesFor(user);
  // Founders see every entry; others see their own lanes and their own entries.
  const canSee = e => user.founder || e.member === user.name || mine.includes(e.lane);
  try {
    if (req.method === 'GET') {
      const days = Math.min(120, num(req.query.days) || 30);
      const since = istDate(Date.now() - days * 86400e3);
      const entries = (await listAll('logs/')).map(parseLog).filter(e => e && e.date >= since && canSee(e))
        .sort((a, b) => b.at.localeCompare(a.at));
      // notes for the newest manual/webhook entries (feed)
      const withNotes = entries.filter(e => e.source !== 'crm').slice(0, 30);
      await Promise.all(withNotes.map(async e => { try { const j = await readJSON(e.url); e.notes = j && j.notes || ''; } catch { e.notes = ''; } }));
      return res.status(200).json({ entries, today: istDate() });
    }
    if (req.method === 'POST') {
      const b = await body(req);
      if (!memberOk(b.member)) return res.status(400).json({ error: 'Unknown member' });
      if (!user.founder && b.member !== user.name) return res.status(403).json({ error: 'You can only log your own outreach' });
      if (!laneOk(b.lane)) return res.status(400).json({ error: 'Unknown lane' });
      if (!mine.includes(b.lane)) return res.status(403).json({ error: 'Not your lane' });
      if (!CHANNELS.includes(b.channel)) return res.status(400).json({ error: 'Unknown channel' });
      const id = await writeLog({ ...b, source: 'manual' });
      return res.status(200).json({ ok: true, id });
    }
    if (req.method === 'DELETE') {
      const id = String(req.query.id || '');
      if (!id) return res.status(400).json({ error: 'id required' });
      const hit = (await listAll('logs/')).find(b => b.pathname.split('/').pop().startsWith(id + '~'));
      if (!hit) return res.status(404).json({ error: 'Not found' });
      const e = parseLog(hit);
      if (!user.founder && (!e || e.member !== user.name)) return res.status(403).json({ error: 'You can only delete your own entries' });
      await del(hit.url);
      return res.status(200).json({ ok: true });
    }
    res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    res.status(500).json({ error: String(e && e.message || e) });
  }
}
