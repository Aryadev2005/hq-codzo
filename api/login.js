import { auth, MEMBERS, LANES, CHANNELS, STATUSES, lanesFor } from './_lib.js';
export default function handler(req, res) {
  const user = auth(req, res);
  if (!user) return;
  const lanes = lanesFor(user);
  res.status(200).json({
    user,
    members: user.founder ? MEMBERS : [user.name],
    lanes: LANES.filter(l => lanes.includes(l.id)).map(l => user.founder ? l : { ...l, owners: l.owners.filter(o => o.name === user.name) }),
    channels: CHANNELS, statuses: STATUSES,
  });
}
