import { auth, foundersOnly, body, slug, num, MEMBERS, SEND_CHANNELS, loadLanes, saveLanes } from './_lib.js';

// Founders create and edit lanes.
// POST { id?, name, channel, owners: [{ name, target }], archived? }
// No id (or an unknown one) creates a lane; a known id updates it. Returns the full list.
export default async function handler(req, res) {
  const user = auth(req, res);
  if (!user || !foundersOnly(user, res)) return;
  try {
    const lanes = (await loadLanes(true)).map(l => ({ ...l }));
    if (req.method === 'GET') return res.status(200).json({ lanes });
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const b = await body(req);
    const name = String(b.name || '').trim().slice(0, 90);
    if (!name) return res.status(400).json({ error: 'Give the lane a name' });
    const channel = SEND_CHANNELS.includes(b.channel) ? b.channel : 'whatsapp';
    const seen = new Set();
    const owners = (Array.isArray(b.owners) ? b.owners : [])
      .filter(o => o && MEMBERS.includes(o.name) && !seen.has(o.name) && seen.add(o.name))
      .map(o => ({ name: o.name, target: Math.min(500, num(o.target)) }));
    let lane = lanes.find(l => l.id === b.id);
    if (lane) {
      if (lanes.some(l => l.id !== lane.id && l.name.toLowerCase() === name.toLowerCase())) return res.status(400).json({ error: 'Another lane already has that name' });
      Object.assign(lane, { name, channel, owners, archived: !!b.archived, updated_by: user.name, updated_at: new Date().toISOString() });
    } else {
      if (lanes.some(l => l.name.toLowerCase() === name.toLowerCase())) return res.status(400).json({ error: 'A lane with that name already exists' });
      let id = slug(name).slice(0, 40) || 'lane', n = 2;
      while (lanes.some(l => l.id === id)) id = slug(name).slice(0, 36) + '-' + n++;
      lane = { id, name, channel, owners, archived: false, created_by: user.name, created_at: new Date().toISOString() };
      const fu = lanes.findIndex(l => l.id === 'followup');
      lanes.splice(fu < 0 ? lanes.length : fu, 0, lane);
    }
    await saveLanes(lanes);
    res.status(200).json({ ok: true, lane, lanes });
  } catch (e) {
    res.status(500).json({ error: String(e && e.message || e) });
  }
}
