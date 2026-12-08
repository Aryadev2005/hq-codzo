import { auth, MEMBERS, getLanes, loadLanes, CHANNELS, SEND_CHANNELS, STATUSES, lanesFor } from './_lib.js';
export default async function handler(req, res) {
  const user = auth(req, res);
  if (!user) return;
  await loadLanes();
  const mine = lanesFor(user);
  res.status(200).json({
    user,
    members: user.founder ? MEMBERS : [user.name],
    lanes: getLanes().filter(l => mine.includes(l.id)).map(l => user.founder ? l : { ...l, owners: l.owners.filter(o => o.name === user.name) }),
    channels: CHANNELS, sendChannels: SEND_CHANNELS, statuses: STATUSES,
  });
}
