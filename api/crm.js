import { loadLanes, MEMBERS, lanesFor, auth, listAll, readJSON, putJSON, writeLog, body, memberOk, slug, STATUS_CODE, CODE_STATUS, istDate } from './_lib.js';

let cache = { at: 0, batches: null };
export async function loadBatches(force = false) {
  if (!force && cache.batches && Date.now() - cache.at < 60e3) return cache.batches;
  const blobs = (await listAll('crm/batches/')).filter(b => b.pathname.endsWith('.json'));
  const stored = (await Promise.all(blobs.map(b => readJSON(b.url).catch(() => null)))).filter(Boolean);
  const batches = stored.sort((a, b) => String(a.updated || '').localeCompare(String(b.updated || '')));
  cache = { at: Date.now(), batches };
  return batches;
}

// crm/st/<leadId>/<ts36>~<code>~<member>.json
function parseEvent(b) {
  const p = b.pathname.split('/');
  if (p.length !== 4) return null;
  const f = p[3].replace(/\.json$/, '').split('~');
  if (f.length !== 3) return null;
  const at = parseInt(f[0], 36);
  return { lead: p[2], at, code: f[1], status: CODE_STATUS[f[1]] || f[1], member: MEMBERS.find(m => slug(m) === f[2]) || f[2], url: b.url };
}

async function events() {
  return (await listAll('crm/st/')).map(parseEvent).filter(Boolean).sort((a, b) => a.at - b.at);
}

const COUNT = { sent: { sent: 1 }, fu1: { followups: 1 }, fu2: { followups: 1 }, replied: { replies: 1 }, call: { meetings: 1 }, won: { won: 1 } };

export default async function handler(req, res) {
  const user = auth(req, res, { hook: req.method === 'POST' });
  if (!user) return;
  await loadLanes();
  const mine = lanesFor(user);
  try {
    if (req.method === 'GET') {
      const [all, allEvs] = await Promise.all([loadBatches(req.query.fresh === '1'), events()]);
      // Only the lanes this person may see: whole batches, or the visible leads inside a mixed batch.
      const batches = all.map(b => user.founder ? b : { ...b, leads: b.leads.filter(l => mine.includes(l.lane || b.lane)) }).filter(b => b.leads.length);
      const ids = new Set(batches.flatMap(b => b.leads.map(l => slug(l.id))));
      const evs = user.founder ? allEvs : allEvs.filter(e => ids.has(e.lead));
      const state = {};
      for (const e of evs) {
        const s = state[e.lead] || (state[e.lead] = { n: 0 });
        s.n++; s.status = e.status; s.code = e.code; s.at = e.at; s.by = e.member;
        if (e.code === 'sent' && !s.sentAt) { s.sentAt = e.at; s.owner = e.member; }
        if (['sent', 'fu1', 'fu2'].includes(e.code)) s.touchAt = e.at;
        if (e.code === 'fu1') s.fu1At = e.at;
        if (e.code === 'fu2') s.fu2At = e.at;
      }
      return res.status(200).json({ batches, state, recent: evs.slice(-60).reverse(), today: istDate() });
    }
    if (req.method === 'POST') {
      const b = await body(req);
      if (!memberOk(b.member)) return res.status(400).json({ error: 'Unknown member' });
      if (!user.founder && b.member !== user.name) return res.status(403).json({ error: 'You can only update leads as yourself' });
      if (Array.isArray(b.items) && !user.founder) return res.status(403).json({ error: 'Only founders can do this' });
      const index = new Map();
      const fill = bs => { index.clear(); for (const bt of bs) for (const l of bt.leads) index.set(l.id, { ...l, lane: l.lane || bt.lane, channel: l.channel || bt.channel || 'whatsapp' }); };
      fill(await loadBatches());
      // Leads added in the last minute may not be in this instance's cache yet.
      const ids = Array.isArray(b.items) ? b.items.map(it => it.leadId) : [b.leadId];
      if (ids.some(id => !index.has(id))) fill(await loadBatches(true));

      // Live bulk updates from automations: { live: true, member, items: [{ leadId, status, at? }] }.
      // Writes a status event when the status changes and adds the counts to the daily log.
      if (b.live === true && Array.isArray(b.items)) {
        const latest = {};
        for (const e of await events()) latest[e.lead] = e.code;
        const tally = {};
        let n = 0, skipped = 0;
        for (const it of b.items.slice(0, 2000)) {
          const lead = index.get(it.leadId), code = STATUS_CODE[it.status];
          if (!lead || !code || code === 'todo' || latest[slug(it.leadId)] === code) { skipped++; continue; }
          const at = Number(it.at) > 1.6e12 && Number(it.at) < Date.now() + 864e5 ? Number(it.at) : Date.now();
          await putJSON(`crm/st/${slug(lead.id)}/${at.toString(36)}~${code}~${slug(b.member)}.json`, { status: it.status, auto: true, note: String(it.note || '').slice(0, 500) });
          latest[slug(it.leadId)] = code; n++;
          if (COUNT[code]) {
            const key = `${istDate(at)}|${lead.lane}|${lead.channel || 'email'}`;
            const t = tally[key] || (tally[key] = { sent: 0, followups: 0, replies: 0, meetings: 0, won: 0 });
            for (const [k, v] of Object.entries(COUNT[code])) t[k] += v;
          }
        }
        for (const [key, t] of Object.entries(tally)) {
          const [date, lane, channel] = key.split('|');
          await writeLog({ date, member: b.member, lane, channel, ...t, notes: String(b.note || 'Automated update'), source: 'webhook' });
        }
        return res.status(200).json({ ok: true, updated: n, skipped });
      }

      // Bulk import of old queue ticks: history only, no daily-log entries.
      if (Array.isArray(b.items)) {
        const have = new Set((await events()).map(e => e.lead));
        let n = 0, skipped = 0;
        for (const it of b.items.slice(0, 2000)) {
          const code = STATUS_CODE[it.status] || it.status;
          if (!index.has(it.leadId) || !CODE_STATUS[code] || code === 'todo' || have.has(it.leadId)) { skipped++; continue; }
          const at = Number(it.at) > 1.6e12 && Number(it.at) < Date.now() + 864e5 ? Number(it.at) : Date.now();
          await putJSON(`crm/st/${slug(it.leadId)}/${at.toString(36)}~${code}~${slug(b.member)}.json`, { imported: true, status: it.status });
          n++;
        }
        return res.status(200).json({ ok: true, imported: n, skipped });
      }

      const lead = index.get(b.leadId);
      if (!lead || !mine.includes(lead.lane)) return res.status(404).json({ error: 'Unknown lead' });
      const code = STATUS_CODE[b.status];
      if (!code) return res.status(400).json({ error: 'Unknown status' });
      const now = Date.now();
      await putJSON(`crm/st/${slug(lead.id)}/${now.toString(36)}~${code}~${slug(b.member)}.json`, { status: b.status, note: String(b.note || '').slice(0, 1000) });
      let logged = false;
      if (COUNT[code] && b.log !== false) {
        await writeLog({ date: istDate(now), member: b.member, lane: lead.lane, channel: lead.channel || 'whatsapp', ...COUNT[code], value: code === 'won' ? b.value : 0, notes: `${b.status}: ${lead.name}`, source: 'crm', lead: lead.id });
        logged = true;
      }
      return res.status(200).json({ ok: true, at: now, logged });
    }
    res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    res.status(500).json({ error: String(e && e.message || e) });
  }
}
