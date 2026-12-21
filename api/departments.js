import crypto from 'node:crypto';
import { currentUser, USERS, SALT, json, redis, sign, b64, requestBody, safeOrigin, configReady } from './qa-hub.js';

const ADMIN = 'm.elbanna@tawasul-eg.com';
const MANAGERS = [ADMIN, 'k.alaadine@tawasul-eg.com'];
const C = 'qa_dept_session';
const K = n => `tawasul:dept:${n}`;
const same = (x, y) => x.length === y.length && crypto.timingSafeEqual(Buffer.from(x), Buffer.from(y));
const hash = (p, salt) => crypto.scryptSync(p, salt, 32).toString('hex');
const all = async n => {
  const r = await redis(['HGETALL', K(n)]) || [];
  return r.filter((_, i) => i % 2).map(v => JSON.parse(v));
};
const put = (n, id, v) => redis(['HSET', K(n), id, JSON.stringify(v)]);
async function find(email) {
  const base = USERS.find(u => u.email === email);
  if (base) return { email, base, role: base.role, canAudit: base.canEdit };
  const raw = await redis(['HGET', K('users'), email]);
  return raw ? JSON.parse(raw) : null;
}
async function session(req) {
  const jar = (req.headers.cookie || '').split(';').map(x => x.trim());
  const t = jar.find(x => x.startsWith(C + '='))?.slice(C.length + 1);
  const [p, s] = (t || '').split('.');
  let own = null;
  if (p && s && same(s, sign('dept.' + p))) {
    try {
      const d = JSON.parse(Buffer.from(p, 'base64url'));
      if (d.exp > Date.now()) own = await find(d.email);
    } catch {}
  }
  const hub = await currentUser(req);
  const viaHub = hub ? await find(hub.email) : null;
  return [own, viaHub].find(u => u && MANAGERS.includes(u.email)) || own || viaHub;
}

const SEED = {
  Sales: ['Esraa Essam','Mennat-Allah Assem','Khloud Waleed','Catreen Ayad','Haidy Taha','Ahmed Mohamed','Karim Ahmed','Hadi Abdellatif','Saeed Ashraf','Ziad Farid'],
  Concierge: ['Mariam Kamel','Aya Abdelwahab','John Gerges','Mohammed Deeb','Hend Abdelmaged','Karim Ahmed'],
  'E-commerce': ['Mohammed Elaraby','Ali Adel','Yehia Zakareya','Omar Abdelaty','Michael Ibrahim','Abdallah Khaled'],
};
async function seed() {
  if (await redis(['GET', K('seeded:v2')])) return;
  for (const [dept, names] of Object.entries(SEED))
    for (const name of names) {
      const id = `${dept}:${name}`;
      await put('staff', id, { id, name, dept, title: 'Agent' });
    }
  await redis(['SET', K('seeded:v2'), '1']);
}

const LEADERS = ['Karim Alaadine', 'Mahmoud Elbanna'];
async function seedLeaders() {
  if (await redis(['GET', K('seeded:leaders:v1')])) return;
  for (const dept of ['Sales', 'E-commerce', 'Concierge'])
    for (const name of LEADERS) {
      const id = `${dept}:leader:${name}`;
      await put('staff', id, { id, name, dept, title: 'Team Leader' });
    }
  await redis(['SET', K('seeded:leaders:v1'), '1']);
}

export default async function handler(req, res) {
  if (!configReady()) return json(res, 503, { error: 'Storage is not configured.' });
  if (!safeOrigin(req)) return json(res, 403, { error: 'Rejected.' });
  try {
    const b = requestBody(req);
    if (b.action === 'login') {
      const email = String(b.email || '').trim().toLowerCase();
      const tries = await redis(['INCR', K('try:' + email)]);
      if (tries === 1) await redis(['EXPIRE', K('try:' + email), 900]);
      if (tries > 10) return json(res, 429, { error: 'Too many attempts. Wait 15 minutes.' });
      const u = await find(email), pw = String(b.password || '');
      const ok = u && (u.base
        ? same(crypto.createHash('sha256').update(`${SALT}${email}|${pw}`).digest('hex'), u.base.hash)
        : same(hash(pw, u.salt), u.hash));
      if (!ok) return json(res, 401, { error: 'Email or password is incorrect.' });
      const p = b64(JSON.stringify({ email, exp: Date.now() + 864e5 }));
      res.setHeader('Set-Cookie', `${C}=${p}.${sign('dept.' + p)}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=86400`);
      return json(res, 200, { ok: true });
    }
    if (b.action === 'logout') {
      res.setHeader('Set-Cookie', `${C}=; Path=/; Max-Age=0`);
      return json(res, 200, { ok: true });
    }
    const me = await session(req);
    if (!me) return json(res, 401, { error: 'Please sign in.' });
    const admin = MANAGERS.includes(me.email);
    if (req.method === 'POST') {
      const d = b.data || {};
      if (b.action === 'delete-audit') {
        const raw = await redis(['HGET', K('audits'), String(d.id)]);
        const au = raw ? JSON.parse(raw) : null;
        if (!au) return json(res, 404, { error: 'Audit not found.' });
        if (!admin && au.by !== me.email) return json(res, 403, { error: 'You can delete only audits you created.' });
        await redis(['HDEL', K('audits'), String(d.id)]);
      } else if (b.action === 'save-audit') {
        if (!me.canAudit) return json(res, 403, { error: 'This account cannot audit.' });
        if (!d.agent || !d.ref || !['E-commerce', 'Concierge'].includes(d.dept)) return json(res, 400, { error: 'Agent and reference are required.' });
        const id = crypto.randomUUID();
        await put('audits', id, { ...d, id, by: me.email, at: new Date().toISOString() });
      } else if (b.action === 'update-audit') {
        const raw = await redis(['HGET', K('audits'), String(d.id)]);
        const au = raw ? JSON.parse(raw) : null;
        if (!au) return json(res, 404, { error: 'Audit not found.' });
        if (!me.canAudit || (!admin && au.by !== me.email)) return json(res, 403, { error: 'You can edit only audits you created.' });
        if (!d.agent || !d.ref) return json(res, 400, { error: 'Agent and reference are required.' });
        await put('audits', au.id, { ...au, ...d, id: au.id, dept: au.dept, by: au.by, at: au.at, editedBy: me.email, editedAt: new Date().toISOString() });
      } else {
        if (!admin) return json(res, 403, { error: 'Admin only.' });
        if (b.action === 'save-staff') {
          if (!['Sales', 'E-commerce', 'Concierge'].includes(d.dept)) return json(res, 400, { error: 'Unknown department.' });
          if (!String(d.name || '').trim()) return json(res, 400, { error: 'Name is required.' });
          const id = d.id || crypto.randomUUID();
          await put('staff', id, { id, name: String(d.name).trim(), dept: d.dept, title: d.title });
        } else if (b.action === 'delete-staff') await redis(['HDEL', K('staff'), String(d.id)]);
        else if (b.action === 'save-user') {
          const email = String(d.email || '').trim().toLowerCase();
          if (!email.includes('@') || String(d.password || '').length < 10) return json(res, 400, { error: 'Valid email and a password of 10+ characters are required.' });
          if (USERS.some(u => u.email === email)) return json(res, 400, { error: 'This is a built-in account.' });
          if (MANAGERS.includes(email) && me.email !== ADMIN) return json(res, 403, { error: 'Only the main admin can change this account.' });
          const salt = crypto.randomBytes(16).toString('hex');
          await put('users', email, { email, role: d.role, canAudit: !!d.canAudit, salt, hash: hash(d.password, salt) });
        } else if (b.action === 'delete-user') {
          if (MANAGERS.includes(String(d.email)) && me.email !== ADMIN) return json(res, 403, { error: 'Only the main admin can change this account.' });
          await redis(['HDEL', K('users'), String(d.email)]);
        }
        else return json(res, 400, { error: 'Unknown action.' });
      }
    }
    await seed();
    await seedLeaders();
    return json(res, 200, {
      me: { email: me.email, role: me.role, canAudit: me.canAudit, admin },
      staff: await all('staff'), audits: await all('audits'),
      users: admin ? (await all('users')).map(({ email, role, canAudit }) => ({ email, role, canAudit })) : [],
    });
  } catch (e) {
    console.error(e);
    return json(res, 500, { error: 'Server error.' });
  }
}
