import { auth, putJSON, body, slug, laneOk, foundersOnly, sendChannel, igHandle, fbHandle } from './_lib.js';
import { loadBatches } from './crm.js';

// Add or replace a batch of leads: { batch, lane, channel?, leads: [{id,name,place,phone,email,ig,fb,channel,subject,msg,fu[],link,web,note,tags[]}] }
// channel (per lead or per batch): whatsapp | email | instagram | messenger. A lead can carry several contacts;
// channel is the one the first message goes out on.
export default async function handler(req, res) {
  const user = auth(req, res, { hook: req.method === 'POST' });
  if (!user || !foundersOnly(user, res)) return;
  try {
    if (req.method === 'GET') {
      const b = await loadBatches(true);
      return res.status(200).json({ batches: b.map(x => ({ id: x.id, batch: x.batch, lane: x.lane, count: x.leads.length, updated: x.updated })) });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const b = await body(req);
    if (!b.batch || !laneOk(b.lane) || !Array.isArray(b.leads)) return res.status(400).json({ error: 'Need batch, a known lane and leads[]' });
    const id = slug(b.batch);
    const leads = b.leads.slice(0, 3000).map(l => ({
      id: slug(l.id || `${id}-${l.name}`), k: l.k != null ? String(l.k).slice(0, 80) : undefined, name: String(l.name || '').slice(0, 160), place: String(l.place || '').slice(0, 200),
      phone: String(l.phone || '').replace(/\D/g, ''), email: l.email ? String(l.email).slice(0, 200) : undefined,
      wa: l.wa !== false && /^\d{8,15}$/.test(String(l.phone || '').replace(/\D/g, '')),
      tags: (l.tags || []).filter(Boolean).map(String).slice(0, 6), note: String(l.note || '').slice(0, 600), link: String(l.link || ''),
      msg: String(l.msg || '').slice(0, 4000), fu: (l.fu || []).map(String).slice(0, 4), pre: l.pre || undefined,
      lane: laneOk(l.lane) ? l.lane : undefined,
      channel: sendChannel(l.channel), subject: l.subject ? String(l.subject).slice(0, 300) : undefined,
      ig: l.ig ? igHandle(l.ig) || undefined : undefined, fb: l.fb ? fbHandle(l.fb) || undefined : undefined,
      web: /^https?:\/\//.test(String(l.web || '')) ? String(l.web).slice(0, 400) : undefined,
    }));
    await putJSON(`crm/batches/${id}.json`, { id, batch: String(b.batch), source: b.source || undefined, lane: b.lane, channel: sendChannel(b.channel) || 'whatsapp', owner: b.owner || null, updated: new Date().toISOString(), leads }, true);
    await loadBatches(true);
    res.status(200).json({ ok: true, id, count: leads.length });
  } catch (e) {
    res.status(500).json({ error: String(e && e.message || e) });
  }
}
