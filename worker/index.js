// Měření návštěvnosti fkkralovice.cz bez cookies. IP adresa se neukládá: slouží jen k dennímu otisku s náhodnou solí, která se druhý den smaže.
import { DurableObject } from 'cloudflare:workers';
const KEY_HASH = '0cf78c7e6b32a37a836de37964338ef811ea718ca862c893d53142f0b1c216a1'; // SHA-256 tajného klíče k /statistiky
const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|facebookexternalhit|whatsapp|curl|python|wget/i;
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const str = (x, n) => typeof x == 'string' ? x.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n) : '';
const num = (x, max) => Math.min(max, Math.max(0, Math.round(Number(x) || 0)));
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
const prague = t => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(t).map(x => [x.type, x.value])); return { day: `${p.year}-${p.month}-${p.day}`, hour: +p.hour }; };

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname != '/t' && url.pathname != '/t/data') return env.ASSETS.fetch(req);
    const db = env.STATS.get(env.STATS.idFromName('web'));
    if (url.pathname == '/t/data') {
      const k = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
      if (await sha(k) != KEY_HASH) return json({ error: 'key' }, 401);
      return json(await db.report(num(url.searchParams.get('days'), 400) || 7));
    }
    if (req.method != 'POST') return new Response(null, { status: 405 });
    const ua = req.headers.get('user-agent') || '', origin = req.headers.get('origin');
    if (BOT.test(ua) || !ua || !origin || new URL(origin).host != url.host) return new Response(null, { status: 204 });
    const body = await req.text();
    if (body.length > 6000) return new Response(null, { status: 413 });
    let d; try { d = JSON.parse(body); } catch { return new Response(null, { status: 400 }); }
    if (!d || !/^[a-z0-9]{12,40}$/.test(d.v || '')) return new Response(null, { status: 400 });
    await db.hit(d, req.headers.get('cf-connecting-ip') || '', ua);
    return new Response(null, { status: 204 });
  }
};

export class Stats extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.q = ctx.storage.sql;
    this.q.exec(`CREATE TABLE IF NOT EXISTS visits(id TEXT PRIMARY KEY, day TEXT, hour INT, who TEXT, ref TEXT, dev TEXT, active INT, depth INT, sections TEXT) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS vd ON visits(day);
      CREATE TABLE IF NOT EXISTS clicks(day TEXT, section TEXT, label TEXT, n INT, PRIMARY KEY(day, section, label)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS salt(day TEXT PRIMARY KEY, s TEXT) WITHOUT ROWID;`);
  }
  async hit(d, ip, ua) {
    const { day, hour } = prague(Date.now()), one = (s, ...a) => this.q.exec(s, ...a).toArray()[0];
    const secs = {};
    if (d.s && typeof d.s == 'object') for (const [k, v] of Object.entries(d.s).slice(0, 25)) if (str(k, 40) && num(v, 14400)) secs[str(k, 40)] = num(v, 14400);
    if (!one('SELECT 1 FROM visits WHERE id=?', d.v)) {
      if (one('SELECT count(*) c FROM visits WHERE day=?', day).c >= 5000) return; // pojistka proti zahlcení
      let salt = one('SELECT s FROM salt WHERE day=?', day)?.s;
      if (!salt) {
        salt = crypto.randomUUID();
        this.q.exec('DELETE FROM salt'); this.q.exec('INSERT INTO salt VALUES(?,?)', day, salt);
        const old = prague(Date.now() - 400 * 864e5).day;
        this.q.exec('DELETE FROM visits WHERE day<?', old); this.q.exec('DELETE FROM clicks WHERE day<?', old);
      }
      const who = (await sha(salt + ip + ua)).slice(0, 16);
      this.q.exec('INSERT OR IGNORE INTO visits VALUES(?,?,?,?,?,?,0,0,?)', d.v, day, hour, who, str(d.r, 60), ['mobil', 'tablet'].includes(d.d) ? d.d : 'počítač', '{}');
    }
    // klient posílá vždy celkové součty, takže opakované odeslání nic nezdvojí
    this.q.exec('UPDATE visits SET active=max(active,?), depth=max(depth,?), sections=CASE WHEN ?>=active THEN ? ELSE sections END WHERE id=?', num(d.a, 14400), num(d.p, 100), num(d.a, 14400), JSON.stringify(secs), d.v);
    if (Array.isArray(d.c)) for (const c of d.c.slice(0, 30)) {
      const se = str(c?.[0], 40), la = str(c?.[1], 80); if (!la) continue;
      if (!one('SELECT 1 FROM clicks WHERE day=? AND section=? AND label=?', day, se, la) && one('SELECT count(*) c FROM clicks WHERE day=?', day).c >= 400) continue;
      this.q.exec('INSERT INTO clicks VALUES(?,?,?,1) ON CONFLICT DO UPDATE SET n=n+1', day, se, la);
    }
  }
  report(days) {
    const from = prague(Date.now() - (days - 1) * 864e5).day, all = (s, ...a) => this.q.exec(s, ...a).toArray();
    const rows = all('SELECT day,hour,who,ref,dev,active,depth,sections FROM visits WHERE day>=?', from);
    const cnt = k => { const m = {}; rows.forEach(r => m[r[k]] = (m[r[k]] || 0) + 1); return Object.entries(m).sort((a, b) => b[1] - a[1]); };
    const people = new Set(rows.map(r => r.day + r.who)).size, act = rows.map(r => r.active).sort((a, b) => a - b), n = rows.length;
    const sec = {}; rows.forEach(r => { for (const [k, v] of Object.entries(JSON.parse(r.sections))) { const x = sec[k] ||= [0, 0]; x[0] += v; x[1]++; } });
    const byDay = {}, dayPeople = {};
    rows.forEach(r => { byDay[r.day] = (byDay[r.day] || 0) + 1; (dayPeople[r.day] ||= new Set()).add(r.who); });
    const ds = []; const start = new Date(from + 'T12:00:00Z'); const first = all('SELECT min(day) d FROM visits')[0]?.d || null;
    for (let i = 0; i < days; i++) { const d = new Date(+start + i * 864e5).toISOString().slice(0, 10); if (first && d < first && days > 31) continue; ds.push([d, byDay[d] || 0, dayPeople[d]?.size || 0]); }
    const hours = Array(24).fill(0); rows.forEach(r => hours[r.hour]++);
    return { from, first, visits: n, people, median: n ? act[Math.floor((n - 1) / 2)] : 0, avg: n ? Math.round(act.reduce((a, b) => a + b, 0) / n) : 0, depth: n ? Math.round(rows.reduce((a, r) => a + r.depth, 0) / n) : 0, quick: n ? Math.round(act.filter(x => x < 10).length / n * 100) : 0,
      days: ds, hours, sections: Object.entries(sec).map(([k, v]) => [k, v[0], v[1]]).sort((a, b) => b[1] - a[1]), refs: cnt('ref').slice(0, 12), devs: cnt('dev'),
      clicks: all('SELECT section,label,sum(n) n FROM clicks WHERE day>=? GROUP BY section,label ORDER BY n DESC LIMIT 25', from).map(r => [r.section, r.label, r.n]) };
  }
}
