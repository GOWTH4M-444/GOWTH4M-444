#!/usr/bin/env node
// Builds the "solar system" profile SVGs into /assets.
// Live data: set GITHUB_TOKEN (the Action does this). Without it, data/snapshot.json is used.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const write = (p, s) => fs.writeFileSync(path.join(ROOT, p), s);
const cfg = JSON.parse(read('config.json'));

// ---------- palette & type ----------
const C = { bg: '#05070f', card: '#0a0f24', line: '#1b2350', text: '#e8ecff', dim: '#8791c4', sun: '#f5c542', track: '#121a3f' };
const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace";
const SANS = "-apple-system, 'Segoe UI', Helvetica, Arial, sans-serif";
const LANG = { TypeScript: '#3178c6', Python: '#4b8bbe', 'Jupyter Notebook': '#e8590c', JavaScript: '#f1e05a', HTML: '#e34c26',
  CSS: '#8a63d2', Kotlin: '#a97bff', Rust: '#dea584', Java: '#e76f51', 'C++': '#f34b7d', C: '#8d99c8', Go: '#00add8', Shell: '#89e051', R: '#3b82c4' };
const colorOf = (l) => LANG[l] || '#8b93c9';
const HEAT = ['#0e1433', '#23327a', '#3f58d1', '#7a90ff', C.sun];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
function wrap(text, max, maxLines) {
  const out = []; let line = '';
  for (const w of String(text || '').split(/\s+/).filter(Boolean)) {
    if ((line + ' ' + w).trim().length > max) { out.push(line); line = w; } else line = (line + ' ' + w).trim();
  }
  if (line) out.push(line);
  if (out.length > maxLines) { out.length = maxLines; out[maxLines - 1] = clip(out[maxLines - 1] + ' …', max); }
  return out;
}
function rng(seed) { let a = seed; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const svg = (w, h, body, title) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title)}"><title>${esc(title)}</title>${body}</svg>\n`;
const label = (x, y, s, extra = '') => `<text x="${x}" y="${y}" font-family="${MONO}" font-size="10.5" font-weight="700" letter-spacing="1.6" fill="${C.sun}" ${extra}>${esc(s)}</text>`;

// ---------- data ----------
const QUERY = `query($login:String!){user(login:$login){name bio followers{totalCount}
 repositories(ownerAffiliations:OWNER,privacy:PUBLIC,first:100,orderBy:{field:PUSHED_AT,direction:DESC}){totalCount nodes{name description isFork pushedAt stargazerCount forkCount primaryLanguage{name}}}
 pinnedItems(first:6,types:REPOSITORY){nodes{... on Repository{name description stargazerCount forkCount primaryLanguage{name}}}}
 contributionsCollection{contributionCalendar{totalContributions weeks{contributionDays{date contributionCount}}}}}}`;

async function live(token) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST', headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'profile-readme' },
    body: JSON.stringify({ query: QUERY, variables: { login: cfg.login } }),
  });
  const j = await res.json();
  if (!res.ok || j.errors || !j.data?.user) throw new Error(JSON.stringify(j.errors || j.message || res.status));
  const u = j.data.user, cal = u.contributionsCollection.contributionCalendar;
  const repo = (r) => ({ name: r.name, desc: r.description, lang: r.primaryLanguage?.name || null, stars: r.stargazerCount, forks: r.forkCount });
  return {
    login: cfg.login, name: u.name, bio: u.bio, followers: u.followers.totalCount, repoCount: u.repositories.totalCount,
    repos: u.repositories.nodes.map((r) => ({ ...repo(r), pushed: r.pushedAt.slice(0, 10), fork: r.isFork })),
    pinned: u.pinnedItems.nodes.map(repo),
    days: cal.weeks.flatMap((w) => w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount }))),
    total: cal.totalContributions, fetched: new Date().toISOString().slice(0, 10),
  };
}
async function load() {
  const token = process.env.PROFILE_TOKEN || process.env.GITHUB_TOKEN;
  if (token) {
    try { const d = await live(token); write('data/snapshot.json', JSON.stringify(d, null, 1)); console.log('Using live GitHub data'); return d; }
    catch (e) { console.warn('Live fetch failed, using snapshot:', String(e).slice(0, 200)); }
  } else console.log('No token set, using data/snapshot.json');
  return JSON.parse(read('data/snapshot.json'));
}

// ---------- derived stats ----------
function streaks(days) {
  let longest = 0, run = 0;
  for (const d of days) { run = d.count > 0 ? run + 1 : 0; longest = Math.max(longest, run); }
  let i = days.length - 1; if (i >= 0 && days[i].count === 0) i--; // today may still be empty
  let current = 0; while (i >= 0 && days[i].count > 0) { current++; i--; }
  return { current, longest };
}
const plural = (n, w, pl = w + 's') => `${n} ${n === 1 ? w : pl}`;

// ---------- hero (animated) ----------
function hero(d, avatar, langs, comet) {
  const W = 960, H = 420, cx = 480, cy = 214, r = rng(444);
  const maxN = langs[0]?.n || 1;
  let s = `<defs>
<radialGradient id="bg" cx="50%" cy="52%" r="75%"><stop offset="0" stop-color="#0d1333"/><stop offset="1" stop-color="${C.bg}"/></radialGradient>
<radialGradient id="glow"><stop offset="0" stop-color="${C.sun}" stop-opacity=".5"/><stop offset="1" stop-color="${C.sun}" stop-opacity="0"/></radialGradient>
<radialGradient id="shade" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#fff" stop-opacity=".45"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".55"/></radialGradient>
<linearGradient id="tail" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#9fb4ff" stop-opacity="0"/><stop offset="1" stop-color="#eef3ff" stop-opacity=".95"/></linearGradient>
<clipPath id="av"><circle cx="${cx}" cy="${cy}" r="30"/></clipPath><clipPath id="frame"><rect width="${W}" height="${H}" rx="16"/></clipPath></defs>
<g clip-path="url(#frame)"><rect width="${W}" height="${H}" fill="url(#bg)"/>`;

  for (let i = 0; i < 90; i++) {
    const x = r() * W, y = r() * H, rad = [0.6, 0.9, 1.3][Math.floor(r() * 3)], dur = (2 + r() * 4).toFixed(1), off = (r() * 5).toFixed(1);
    s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${rad}" fill="#cfd8ff" opacity=".5"><animate attributeName="opacity" values=".15;.95;.15" dur="${dur}s" begin="-${off}s" repeatCount="indefinite"/></circle>`;
  }

  const rings = langs.map((_, i) => ({ rx: 120 + i * 72, ry: 50 + i * 30 }));
  rings.forEach((o) => { s += `<ellipse cx="${cx}" cy="${cy}" rx="${o.rx}" ry="${o.ry}" fill="none" stroke="#fff" stroke-opacity=".16" stroke-dasharray="2 7"/>`; });

  // sun
  s += `<circle cx="${cx}" cy="${cy}" r="60" fill="url(#glow)"><animate attributeName="r" values="54;66;54" dur="6s" repeatCount="indefinite"/></circle>
<circle cx="${cx}" cy="${cy}" r="35" fill="#1a1405" stroke="${C.sun}" stroke-width="2.5"/>
<image xlink:href="${avatar}" x="${cx - 30}" y="${cy - 30}" width="60" height="60" clip-path="url(#av)" preserveAspectRatio="xMidYMid slice"/>
<text x="${cx}" y="${cy + 54}" text-anchor="middle" font-family="${MONO}" font-size="10" fill="${C.sun}" stroke="${C.bg}" stroke-width="3" paint-order="stroke">${esc(d.login.toLowerCase())}</text>`;

  // planets (+ moons = repos of that language)
  const phase = [0.08, 0.46, 0.78, 0.3, 0.62, 0.9, 0.2];
  langs.forEach((l, i) => {
    const { rx, ry } = rings[i], pr = 9 + 11 * Math.sqrt(l.n / maxN), dur = 26 + i * 15;
    const path = `M ${cx - rx},${cy} A ${rx},${ry} 0 1 0 ${cx + rx},${cy} A ${rx},${ry} 0 1 0 ${cx - rx},${cy} Z`;
    const moons = Math.min(l.n, 3);
    s += `<g><animateMotion dur="${dur}s" begin="-${(dur * phase[i % 7]).toFixed(1)}s" repeatCount="indefinite" path="${path}"/>
<circle r="${pr.toFixed(1)}" fill="${colorOf(l.name)}"/><circle r="${pr.toFixed(1)}" fill="url(#shade)"/>`;
    for (let j = 0; j < moons; j++) {
      const mr = (pr + 8 + j * 4.5).toFixed(1);
      s += `<circle r="1.9" fill="#dfe5ff"><animateMotion dur="${(4.5 + j * 2.1).toFixed(1)}s" repeatCount="indefinite" path="M ${mr},0 A ${mr},${mr} 0 1 1 -${mr},0 A ${mr},${mr} 0 1 1 ${mr},0 Z"/></circle>`;
    }
    s += `<text y="${(pr + 28).toFixed(1)}" text-anchor="middle" font-family="${MONO}" font-size="10.5" fill="${C.text}" stroke="${C.bg}" stroke-width="3" paint-order="stroke">${esc(l.name)} ${l.n}</text></g>`;
  });

  // comet = most recently pushed repo
  const cp = 'M 1010,64 Q 560,-34 -90,176';
  s += `<g><animateMotion dur="22s" begin="-6s" repeatCount="indefinite" rotate="auto" path="${cp}"/>
<path d="M0,0 L-90,-3 L-90,3 Z" fill="url(#tail)"/><circle r="3.4" fill="#f4f8ff"/><circle r="7" fill="#9fb4ff" opacity=".25"/></g>
<g><animateMotion dur="22s" begin="-6s" repeatCount="indefinite" path="${cp}"/>
<text x="12" y="-10" font-family="${MONO}" font-size="10.5" fill="#cfe0ff" stroke="${C.bg}" stroke-width="3" paint-order="stroke">${esc(clip(comet, 26))}</text></g>`;

  s += `</g><rect x=".75" y=".75" width="${W - 1.5}" height="${H - 1.5}" rx="15.5" fill="none" stroke="${C.line}" stroke-width="1.5"/>
${label(28, 36, 'SOLAR SYSTEM · ' + d.login.toUpperCase())}
<text x="28" y="${H - 22}" font-family="${MONO}" font-size="10" fill="${C.dim}">github.com/${esc(d.login)}</text>
<text x="${W - 28}" y="${H - 22}" text-anchor="end" font-family="${MONO}" font-size="10" fill="${C.dim}">planets = languages · moons = repos · comets = recent pushes</text>`;
  return svg(W, H, s, `Animated solar system of ${d.login}: languages orbit as planets`);
}

// ---------- profile card ----------
function profile(d, name, bio, avatar) {
  const W = 960, H = 176;
  const stats = [plural(d.followers, 'follower'), plural(d.repoCount, 'repository', 'repositories')];
  if (cfg.location) stats.unshift(cfg.location);
  let s = `<defs><radialGradient id="g" cx="100%" cy="50%" r="60%"><stop offset="0" stop-color="${C.sun}" stop-opacity=".16"/><stop offset="1" stop-color="${C.sun}" stop-opacity="0"/></radialGradient><clipPath id="av"><circle cx="868" cy="88" r="50"/></clipPath></defs>
<rect x=".75" y=".75" width="${W - 1.5}" height="${H - 1.5}" rx="14" fill="${C.card}" stroke="${C.line}" stroke-width="1.5"/><rect width="${W}" height="${H}" rx="14" fill="url(#g)"/>
${label(32, 38, 'THE SUN')}
<text x="32" y="80" font-family="${SANS}" font-size="30" font-weight="700" fill="${C.text}">${esc(name)}</text>`;
  wrap(bio, 88, 2).forEach((ln, i) => { s += `<text x="32" y="${108 + i * 20}" font-family="${SANS}" font-size="14" fill="#b4bce6">${esc(ln)}</text>`; });
  s += `<text x="32" y="152" font-family="${MONO}" font-size="11" fill="${C.dim}">${esc(stats.join('  ·  '))}</text>
<circle cx="868" cy="88" r="62" fill="${C.sun}" opacity=".12"/><circle cx="868" cy="88" r="53" fill="none" stroke="${C.sun}" stroke-width="3"/>
<image xlink:href="${avatar}" x="818" y="38" width="100" height="100" clip-path="url(#av)" preserveAspectRatio="xMidYMid slice"/>`;
  return svg(W, H, s, `${name}, ${bio}`);
}

// ---------- repo ("moon") card ----------
function repoCard(rp, i) {
  const W = 472, H = 150, col = colorOf(rp.lang);
  let s = `<rect x=".75" y=".75" width="${W - 1.5}" height="${H - 1.5}" rx="14" fill="${C.card}" stroke="${C.line}" stroke-width="1.5"/>
${label(22, 30, 'MOON 0' + (i + 1))}
<ellipse cx="438" cy="26" rx="13" ry="5" fill="none" stroke="${col}" stroke-opacity=".5" transform="rotate(-18 438 26)"/><circle cx="438" cy="26" r="6.5" fill="${col}"/><circle cx="438" cy="26" r="6.5" fill="#fff" opacity=".12"/>
<text x="22" y="62" font-family="${SANS}" font-size="16" font-weight="700" fill="${C.text}">${esc(clip(rp.name, 36))}</text>`;
  wrap(rp.desc || 'No description yet.', 70, 2).forEach((ln, k) => { s += `<text x="22" y="${86 + k * 17}" font-family="${SANS}" font-size="12" fill="#a9b1dc">${esc(ln)}</text>`; });
  const star = '<path d="M0,-6 L1.8,-1.9 L6.3,-1.9 L2.7,0.9 L4,5.3 L0,2.7 L-4,5.3 L-2.7,0.9 L-6.3,-1.9 L-1.8,-1.9 Z" fill="none" stroke="#8791c4" stroke-width="1.2" stroke-linejoin="round"/>';
  const fork = '<g fill="none" stroke="#8791c4" stroke-width="1.2"><circle cx="-3" cy="-4" r="1.8"/><circle cx="3" cy="-4" r="1.8"/><circle cx="0" cy="4.5" r="1.8"/><path d="M-3,-2.2 V0 Q-3,1.8 0,2.5 Q3,1.8 3,0 V-2.2 M0,2.5 V2.7"/></g>';
  s += `<g transform="translate(28,128)">${star}</g><text x="40" y="132" font-family="${MONO}" font-size="11.5" fill="${C.dim}">${rp.stars || 0}</text>
<g transform="translate(78,128)">${fork}</g><text x="90" y="132" font-family="${MONO}" font-size="11.5" fill="${C.dim}">${rp.forks || 0}</text>`;
  if (rp.lang) s += `<circle cx="132" cy="128" r="5" fill="${col}"/><text x="143" y="132" font-family="${MONO}" font-size="11.5" fill="${C.dim}">${esc(rp.lang)}</text>`;
  return svg(W, H, s, `${rp.name}: ${rp.desc || ''}`);
}

// ---------- planets (language bars) ----------
function planets(langs, total) {
  const W = 960, H = 84 + langs.length * 38, max = langs[0]?.n || 1;
  let s = `<rect x=".75" y=".75" width="${W - 1.5}" height="${H - 1.5}" rx="14" fill="${C.card}" stroke="${C.line}" stroke-width="1.5"/>
${label(32, 38, 'PLANETS')}<text x="${W - 32}" y="38" text-anchor="end" font-family="${MONO}" font-size="10.5" fill="${C.dim}">primary language of each original repository</text>`;
  langs.forEach((l, i) => {
    const y = 70 + i * 38, w = Math.max(8, Math.round(540 * l.n / max)), col = colorOf(l.name);
    s += `<circle cx="40" cy="${y + 9}" r="7" fill="${col}"/>
<text x="58" y="${y + 13}" font-family="${MONO}" font-size="12.5" font-weight="700" fill="${C.text}">${esc(l.name)}</text>
<rect x="230" y="${y + 3}" width="540" height="12" rx="6" fill="${C.track}"/><rect x="230" y="${y + 3}" width="${w}" height="12" rx="6" fill="${col}"/>
<text x="${W - 32}" y="${y + 13}" text-anchor="end" font-family="${MONO}" font-size="12" fill="${C.dim}">${plural(l.n, 'repo')} · ${Math.round(100 * l.n / total)}%</text>`;
  });
  return svg(W, H, s, 'Languages by number of repositories');
}

// ---------- orbit log (contribution heatmap) ----------
function orbit(d) {
  const W = 960, H = 236, WEEKS = 26, cell = 14, pitch = 18, gx = 32, gy = 64;
  const day = (s) => new Date(s + 'T00:00:00Z');
  const weeks = new Map();
  for (const x of d.days) { const t = day(x.date), k = new Date(t - t.getUTCDay() * 864e5).toISOString().slice(0, 10); (weeks.get(k) || weeks.set(k, []).get(k)).push({ ...x, dow: t.getUTCDay() }); }
  const cols = [...weeks.keys()].sort().slice(-WEEKS).map((k) => weeks.get(k));
  const peak = Math.max(1, ...cols.flat().map((x) => x.count));
  const lvl = (n) => (n === 0 ? 0 : Math.min(4, Math.ceil((4 * n) / peak)));
  const st = streaks(d.days);
  let s = `<rect x=".75" y=".75" width="${W - 1.5}" height="${H - 1.5}" rx="14" fill="${C.card}" stroke="${C.line}" stroke-width="1.5"/>${label(32, 38, 'ORBIT LOG · 26 WEEKS')}`;
  cols.forEach((c, ci) => c.forEach((x) => { s += `<rect x="${gx + ci * pitch}" y="${gy + x.dow * pitch}" width="${cell}" height="${cell}" rx="3" fill="${HEAT[lvl(x.count)]}"><title>${x.count} on ${x.date}</title></rect>`; }));
  const ly = gy + 7 * pitch + 14;
  s += `<text x="${gx}" y="${ly + 9}" font-family="${MONO}" font-size="10" fill="${C.dim}">less</text>`;
  HEAT.forEach((h, i) => { s += `<rect x="${gx + 32 + i * 18}" y="${ly}" width="${cell}" height="${cell}" rx="3" fill="${h}"/>`; });
  s += `<text x="${gx + 32 + 5 * 18 + 4}" y="${ly + 9}" font-family="${MONO}" font-size="10" fill="${C.dim}">more</text>`;
  [['Current streak', plural(st.current, 'day')], ['Longest streak', plural(st.longest, 'day')], ['Contributions in the last year', String(d.total)]].forEach(([k, v], i) => {
    const y = 70 + i * 54;
    s += `<text x="580" y="${y}" font-family="${MONO}" font-size="10.5" fill="${C.dim}">${esc(k)}</text><text x="580" y="${y + 28}" font-family="${MONO}" font-size="26" font-weight="700" fill="${C.sun}">${esc(v)}</text>`;
  });
  return svg(W, H, s, `Contribution activity for the last 26 weeks: ${st.current} day current streak, ${st.longest} day longest streak, ${d.total} contributions in the last year`);
}

// ---------- main ----------
const d = await load();
const avatar = 'data:image/jpeg;base64,' + fs.readFileSync(path.join(ROOT, 'assets/avatar.jpg')).toString('base64');
const own = d.repos.filter((r) => !r.fork);
const tally = new Map(); for (const r of own) if (r.lang) tally.set(r.lang, (tally.get(r.lang) || 0) + 1);
const all = [...tally].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
const langs = all.slice(0, cfg.maxPlanets || 5), counted = all.reduce((a, l) => a + l.n, 0) || 1;

const byName = new Map(d.repos.map((r) => [r.name, r]));
let featured = (cfg.featured?.length ? cfg.featured.map((n) => byName.get(n)) : d.pinned).filter(Boolean);
for (const r of own) { if (featured.length >= 4) break; if (!featured.some((f) => f.name === r.name)) featured.push(r); }
featured = featured.slice(0, 4);

const name = cfg.name || d.name || d.login, bio = cfg.bio || d.bio || '';
const comet = (own[0] || d.repos[0] || { name: d.login }).name;

fs.mkdirSync(path.join(ROOT, 'assets'), { recursive: true });
write('assets/hero.svg', hero(d, avatar, langs, comet));
write('assets/profile.svg', profile(d, name, bio, avatar));
featured.forEach((r, i) => write(`assets/repo-${i + 1}.svg`, repoCard(r, i)));
write('assets/planets.svg', planets(langs, counted));
write('assets/orbit.svg', orbit(d));
console.log(`Built: ${name} | ${langs.map((l) => l.name + ' ' + l.n).join(', ')} | comet ${comet} | featured ${featured.map((f) => f.name).join(', ')}`);
