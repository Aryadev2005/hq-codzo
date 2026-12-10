import { put, get, list, del } from '@vercel/blob';

export const MEMBERS = (process.env.MEMBERS || 'Aryadev,Kalyan,Yash,Shamith,Sathish,Aditya')
  .split(',').map(s => s.trim()).filter(Boolean);

// Lanes: owners = who is accountable, target = new outreach per day per person.
// Founders manage lanes on the Lanes page; they are stored in crm/lanes.json.
// DEFAULT_LANES is only the starting list, used until the first lane is saved.
export const DEFAULT_LANES = [
  { id: 'local', channel: 'whatsapp',        name: 'Local Business — Websites + AEO/SEO', owners: [{ name: 'Aryadev', target: 30 }, { name: 'Yash', target: 30 }] },
  { id: 'reactivation', channel: 'whatsapp', name: 'UK Reactivation — Trades, Salons, Padel (WhatsApp)', owners: [{ name: 'Aryadev', target: 40 }] },
  { id: 'aussie', channel: 'email',       name: 'Australia Tradies — Reactivation (Email)', owners: [{ name: 'Aryadev', target: 64 }] },
  { id: 'portugal', channel: 'whatsapp',     name: 'Villa Managers — Portugal & Spain (WhatsApp + Email)', owners: [{ name: 'Aryadev', target: 20 }] },
  { id: 'cornwall', channel: 'instagram',     name: 'Cornwall Holiday Homes (Instagram DM)', owners: [] },
  { id: 'pilates', channel: 'whatsapp',      name: 'Reformer Pilates Studios',            owners: [] },
  { id: 'nurseries', channel: 'whatsapp',    name: 'UK Nurseries',                        owners: [] },
  { id: 'hearing', channel: 'whatsapp',      name: 'Hearing Aid Clinics',                 owners: [{ name: 'Sathish', target: 60 }] },
  { id: 'instivera', channel: 'email',    name: 'Instivera — Schools & Colleges',      owners: [{ name: 'Aryadev', target: 20 }] },
  { id: 'courtwise', channel: 'whatsapp',    name: 'CourtWise — Padel Clubs',             owners: [{ name: 'Kalyan', target: 20 }] },
  { id: 'branding', channel: 'instagram',     name: 'Personal Branding',                   owners: [{ name: 'Shamith', target: 10 }, { name: 'Aditya', target: 30 }] },
  { id: 'industrial', channel: 'whatsapp',   name: 'Kuwait & Paint Manufacturers',        owners: [{ name: 'Aryadev', target: 30 }, { name: 'Yash', target: 30 }] },
  { id: 'followup', channel: 'whatsapp',     name: 'Follow-ups only (any lane)',          owners: [] },
];


let LANE_CACHE = { at: 0, lanes: DEFAULT_LANES };
// Load the saved lanes (cached for 20 s per function instance). Call at the start of every handler.
export async function loadLanes(force = false) {
  if (!force && LANE_CACHE.at && Date.now() - LANE_CACHE.at < 20e3) return LANE_CACHE.lanes;
  try {
    const hit = (await list({ prefix: 'crm/lanes.json', limit: 1 })).blobs.find(b => b.pathname === 'crm/lanes.json');
    const saved = hit ? await readJSON(hit.url) : null;
    LANE_CACHE = { at: Date.now(), lanes: saved && Array.isArray(saved.lanes) && saved.lanes.length ? saved.lanes : DEFAULT_LANES };
  } catch { LANE_CACHE = { at: Date.now(), lanes: LANE_CACHE.lanes }; }
  return LANE_CACHE.lanes;
}
export async function saveLanes(lanes) {
  await putJSON('crm/lanes.json', { lanes, updated: new Date().toISOString() }, true);
  LANE_CACHE = { at: Date.now(), lanes };
}
export const getLanes = () => LANE_CACHE.lanes;

export const CHANNELS = ['email', 'whatsapp', 'linkedin', 'instagram', 'messenger', 'call', 'walkin', 'other'];
// Channels a single lead can be sent on from the send queue.
export const SEND_CHANNELS = ['whatsapp', 'email', 'instagram', 'messenger'];
export const sendChannel = c => {
  const v = String(c || '').toLowerCase();
  const m = { wa: 'whatsapp', mail: 'email', ig: 'instagram', fb: 'messenger', facebook: 'messenger' }[v] || v;
  return SEND_CHANNELS.includes(m) ? m : undefined;
};
export const igHandle = v => { v = String(v || '').trim(); const m = v.match(/instagram\.com\/([A-Za-z0-9._]+)/i); return (m ? m[1] : v.replace(/^@/, '')).replace(/[^A-Za-z0-9._]/g, '').slice(0, 60); };
export const fbHandle = v => { v = String(v || '').trim(); const id = v.match(/[?&]id=(\d+)/); if (id) return id[1]; const m = v.match(/(?:facebook|fb)\.com\/(?:pg\/)?([A-Za-z0-9.\-]+)/i); if (m && !/^(profile\.php|pages|people|groups|share)$/i.test(m[1])) return m[1]; return /\s|\//.test(v) ? '' : v.replace(/^@/, '').slice(0, 80); };

export const STATUSES = ['To send', 'Sent', 'Follow-up 1', 'Follow-up 2', 'Replied', 'Call booked', 'Won', 'Not interested', 'Skip'];
export const STATUS_CODE = { 'To send': 'todo', 'Sent': 'sent', 'Follow-up 1': 'fu1', 'Follow-up 2': 'fu2', 'Replied': 'replied', 'Call booked': 'call', 'Won': 'won', 'Not interested': 'no', 'Skip': 'skip' };
export const CODE_STATUS = Object.fromEntries(Object.entries(STATUS_CODE).map(([k, v]) => [v, k]));

// People and access. PASSCODES is a JSON map {"Name": "passcode"}; FOUNDERS see everything.
export const FOUNDERS = (process.env.FOUNDERS || 'Aryadev,Yash,Kalyan').split(',').map(s => s.trim()).filter(Boolean);
function passcodes() {
  try { return JSON.parse(process.env.PASSCODES || '{}'); } catch { return {}; }
}
// Lanes a person may see: founders all; everyone else only lanes they own.
export function lanesFor(user) {
  if (!user) return [];
  if (user.founder) return getLanes().map(l => l.id);
  return getLanes().filter(l => !l.archived && l.owners.some(o => o.name === user.name)).map(l => l.id);
}
// Returns the signed-in user ({ name, founder, hook? }) or sends 401 and returns null.
// opts.hook: also accept the write-only automation key (HQ_HOOK_KEY) used by scheduled tasks.
export function auth(req, res, opts = {}) {
  const pass = String(req.headers['x-pass'] || req.query.key || '');
  // The automation key may arrive as x-hook, x-api-key or Authorization (with or without "Bearer ").
  // Every candidate header is checked, so one blank or stale header can't hide a good one.
  const clean = v => { v = String(v || '').trim().replace(/^["']|["']$/g, ''); while (/^Bearer\s+/i.test(v)) v = v.replace(/^Bearer\s+/i, '').trim(); return v; };
  const sent = ['x-hook', 'x-api-key', 'authorization'].filter(h => req.headers[h] != null);
  const key = process.env.HQ_HOOK_KEY;
  if (opts.hook && key && sent.some(h => clean(req.headers[h]) === key)) return { name: 'automation', founder: true, hook: true };
  if (pass) {
    for (const [name, code] of Object.entries(passcodes())) {
      if (code && pass === code && MEMBERS.includes(name)) return { name, founder: FOUNDERS.includes(name) };
    }
  }
  // Say which key headers arrived and how long they were (never their values), so a misconfigured
  // automation can tell "no key sent" from "wrong key sent".
  const hint = opts.hook ? { key_headers_received: sent.map(h => ({ header: h, length: clean(req.headers[h]).length })), expected_length: key ? key.length : 0 } : undefined;
  res.status(401).json({ error: 'Wrong passcode', ...hint });
  return null;
}
export function foundersOnly(user, res) {
  if (user && user.founder) return true;
  res.status(403).json({ error: 'Only founders can do this' });
  return false;
}

export const slug = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'x';
export const num = v => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 0 ? Math.min(n, 10_000_000) : 0; };
export const istDate = (t = Date.now()) => new Date(t + 5.5 * 3600e3).toISOString().slice(0, 10);
export const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export const laneOk = l => getLanes().some(x => x.id === l);
export const memberOk = m => MEMBERS.includes(m);

// The store may be private or public; detect once and remember.
let ACCESS = process.env.BLOB_ACCESS || null;
async function withAccess(fn) {
  if (ACCESS) return fn(ACCESS);
  try { const r = await fn('private'); ACCESS = 'private'; return r; }
  catch (e) {
    if (!/access|private|public/i.test(String(e && e.message))) throw e;
    const r = await fn('public'); ACCESS = 'public'; return r;
  }
}
export async function putJSON(pathname, obj, overwrite = false) {
  return withAccess(access => put(pathname, JSON.stringify(obj), {
    access, contentType: 'application/json', addRandomSuffix: false, allowOverwrite: overwrite,
  }));
}
export async function readJSON(pathnameOrUrl) {
  return withAccess(async access => {
    if (access === 'public' && /^https?:/.test(pathnameOrUrl)) {
      const r = await fetch(pathnameOrUrl, { cache: 'no-store' }); return r.ok ? r.json() : null;
    }
    const r = await get(pathnameOrUrl, { access, useCache: false });
    if (!r || !r.stream) return null;
    return JSON.parse(await new Response(r.stream).text());
  });
}
export async function listAll(prefix) {
  const out = []; let cursor;
  do {
    const r = await list({ prefix, cursor, limit: 1000 });
    out.push(...r.blobs);
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor);
  return out;
}
export { del };

// One log entry = one immutable blob; numbers live in the pathname.
// logs/<date>/<member>/<id>~<lane>~<channel>~<sent>~<followups>~<replies>~<meetings>~<won>~<value>.json
export async function writeLog({ date, member, lane, channel, sent = 0, followups = 0, replies = 0, meetings = 0, won = 0, value = 0, notes = '', source = 'manual', lead = null }) {
  const id = (source === 'manual' ? 'm' : source === 'crm' ? 'q' : 'w') + rid();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : istDate();
  const path = `logs/${d}/${slug(member)}/${id}~${lane}~${channel}~${num(sent)}~${num(followups)}~${num(replies)}~${num(meetings)}~${num(won)}~${num(value)}.json`;
  await putJSON(path, { member, notes: String(notes || '').slice(0, 2000), source, lead, at: new Date().toISOString() });
  return id;
}
export function parseLog(blob) {
  const parts = blob.pathname.split('/');
  if (parts.length !== 4) return null;
  const [, date, member, file] = parts;
  const f = file.replace(/\.json$/, '').split('~');
  if (f.length !== 9) return null;
  const [id, lane, channel, sent, followups, replies, meetings, won, value] = f;
  const m = MEMBERS.find(x => slug(x) === member) || member;
  return {
    id, date, member: m, lane, channel, path: blob.pathname, url: blob.url, at: new Date(blob.uploadedAt).toISOString(),
    source: id[0] === 'q' ? 'crm' : id[0] === 'w' ? 'webhook' : 'manual',
    sent: +sent, followups: +followups, replies: +replies, meetings: +meetings, won: +won, value: +value,
  };
}

export async function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch { return {}; } }
  return {};
}
