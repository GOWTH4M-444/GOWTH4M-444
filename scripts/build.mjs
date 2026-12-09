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
const DISP = "'Orbitron', 'Segoe UI', Verdana, sans-serif";                      // titles, names, numbers
const BODY = "'Exo 2', 'Segoe UI', -apple-system, Helvetica, Arial, sans-serif";  // everything else
// Fonts are embedded as base64 so they also work inside README images (web fonts cannot load there).
const b64 = (f) => fs.readFileSync(path.join(ROOT, 'assets/fonts', f)).toString('base64');
const FONT_CSS = `@font-face{font-family:'Orbitron';font-weight:700;src:url(data:font/woff2;base64,${b64('orbitron-700.woff2')}) format('woff2')}@font-face{font-family:'Exo 2';font-weight:500;src:url(data:font/woff2;base64,${b64('exo2-500.woff2')}) format('woff2')}`;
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
const svg = (w, h, body, title) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="${BODY}" font-weight="500" role="img" aria-label="${esc(title)}"><title>${esc(title)}</title><style>${FONT_CSS}</style>${body}</svg>\n`;
const label = (x, y, s, extra = '') => `<text x="${x}" y="${y}" font-family="${BODY}" font-size="12" font-weight="700" letter-spacing="1.6" fill="${C.sun}" ${extra}>${esc(s)}</text>`;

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
${langs.map((l, i) => `<radialGradient id="h${i}"><stop offset="0" stop-color="${colorOf(l.name)}" stop-opacity=".6"/><stop offset="1" stop-color="${colorOf(l.name)}" stop-opacity="0"/></radialGradient>`).join("")}
<clipPath id="av"><circle cx="${cx}" cy="${cy}" r="30"/></clipPath><clipPath id="frame"><rect width="${W}" height="${H}" rx="16"/></clipPath></defs>
<g clip-path="url(#frame)"><rect width="${W}" height="${H}" fill="url(#bg)"/>`;

  for (let i = 0; i < 90; i++) {
    const x = r() * W, y = r() * H, rad = [0.6, 0.9, 1.3][Math.floor(r() * 3)], dur = (2 + r() * 4).toFixed(1), off = (r() * 5).toFixed(1);
    s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${rad}" fill="#cfd8ff" opacity=".5"><animate attributeName="opacity" values=".15;.95;.15" dur="${dur}s" begin="-${off}s" repeatCount="indefinite"/></circle>`;
  }

  const rings = langs.map((_, i) => ({ rx: 120 + i * 72, ry: 50 + i * 30 }));
rings.forEach((o) => { s += `<ellipse cx="${cx}" cy="${cy}" rx="${o.rx}" ry="${o.ry}" fill="none" stroke="#fff" stroke-opacity=".16" stroke-dasharray="2 7"><animate attributeName="stroke-dashoffset" values="0;9" dur="2.5s" repeatCount="indefinite"/></ellipse>`; });

  // orbit trails: a fading comet-tail that follows each planet along its orbit
  const phase = [0.08, 0.46, 0.78, 0.3, 0.62, 0.9, 0.2];
  const durOf = (i) => 20 + i * 12, beginOf = (i) => `-${(durOf(i) * phase[i % 7]).toFixed(1)}s`;
  langs.forEach((l, i) => {
    const { rx, ry } = rings[i], d = `M ${cx - rx},${cy} A ${rx},${ry} 0 1 0 ${cx + rx},${cy} A ${rx},${ry} 0 1 0 ${cx - rx},${cy}`;
    [[16, 0.12, 2.2], [10, 0.26, 2.4], [4.5, 0.5, 2.6]].forEach(([L, op, sw]) => {
      s += `<path d="${d}" pathLength="100" fill="none" stroke="${colorOf(l.name)}" stroke-opacity="${op}" stroke-width="${sw}" stroke-linecap="round" stroke-dasharray="${L} ${100 - L}"><animate attributeName="stroke-dashoffset" values="${L};${L - 100}" dur="${durOf(i)}s" begin="${beginOf(i)}" repeatCount="indefinite"/></path>`;
    });
  });

  // sun
  s += `<circle cx="${cx}" cy="${cy}" r="60" fill="url(#glow)"><animate attributeName="r" values="54;68;54" dur="4.5s" repeatCount="indefinite"/></circle>
<circle cx="${cx}" cy="${cy}" r="35" fill="#1a1405" stroke="${C.sun}" stroke-width="2.5"/>
<image xlink:href="${avatar}" x="${cx - 30}" y="${cy - 30}" width="60" height="60" clip-path="url(#av)" preserveAspectRatio="xMidYMid slice"/>
<text x="${cx}" y="${cy + 54}" text-anchor="middle" font-family="${BODY}" font-size="11.5" fill="${C.sun}" stroke="${C.bg}" stroke-width="3" paint-order="stroke">${esc(d.login.toLowerCase())}</text>`;

  // planets (+ moons = repos of that language), each with a pulsing glow; every other planet has rings
  langs.forEach((l, i) => {
    const { rx, ry } = rings[i], pr = 9 + 11 * Math.sqrt(l.n / maxN), dur = durOf(i), col = colorOf(l.name);
    const path = `M ${cx - rx},${cy} A ${rx},${ry} 0 1 0 ${cx + rx},${cy} A ${rx},${ry} 0 1 0 ${cx - rx},${cy} Z`;
    const moons = Math.min(l.n, 3), ringed = i % 2 === 0, rrx = (pr * 1.9).toFixed(1), rry = (pr * 0.55).toFixed(1);
    const wobble = (inner) => `<g transform="rotate(-20)"><animateTransform attributeName="transform" type="rotate" values="-26;-14;-26" dur="${7 + i}s" repeatCount="indefinite"/>${inner}</g>`;
    const gd = (3 + i * 0.7).toFixed(1);
    s += `<g><animateMotion dur="${dur}s" begin="${beginOf(i)}" repeatCount="indefinite" path="${path}"/>
<circle r="${(pr * 2.3).toFixed(1)}" fill="url(#h${i})"><animate attributeName="r" values="${(pr * 2).toFixed(1)};${(pr * 2.8).toFixed(1)};${(pr * 2).toFixed(1)}" dur="${gd}s" repeatCount="indefinite"/><animate attributeName="opacity" values=".55;1;.55" dur="${gd}s" repeatCount="indefinite"/></circle>`;
    if (ringed) s += wobble(`<ellipse rx="${rrx}" ry="${rry}" fill="none" stroke="${col}" stroke-opacity=".6" stroke-width="2"/>`);
    s += `<circle r="${pr.toFixed(1)}" fill="${col}"/><circle r="${pr.toFixed(1)}" fill="url(#shade)"/>`;
    if (ringed) s += wobble(`<path d="M -${rrx},0 A ${rrx},${rry} 0 0 0 ${rrx},0" fill="none" stroke="${col}" stroke-width="2.2"/>`);
    for (let j = 0; j < moons; j++) {
      const mr = (pr + 8 + j * 4.5).toFixed(1);
      s += `<circle r="1.9" fill="#dfe5ff"><animateMotion dur="${(4 + j * 1.9).toFixed(1)}s" repeatCount="indefinite" path="M ${mr},0 A ${mr},${mr} 0 1 1 -${mr},0 A ${mr},${mr} 0 1 1 ${mr},0 Z"/></circle>`;
    }
    s += `<text y="${(pr + 28).toFixed(1)}" text-anchor="middle" font-family="${BODY}" font-size="12" fill="${C.text}" stroke="${C.bg}" stroke-width="3" paint-order="stroke">${esc(l.name)} ${l.n}</text></g>`;
  });

  // comet = most recently pushed repo
  const cp = 'M 1010,64 Q 560,-34 -90,176';
  s += `<g><animateMotion dur="18s" begin="-6s" repeatCount="indefinite" rotate="auto" path="${cp}"/>
<path d="M0,0 L-90,-3 L-90,3 Z" fill="url(#tail)"/><circle r="3.4" fill="#f4f8ff"/><circle r="7" fill="#9fb4ff" opacity=".25"/></g>
<g><animateMotion dur="18s" begin="-6s" repeatCount="indefinite" path="${cp}"/>
<text x="12" y="-10" font-family="${BODY}" font-size="12" fill="#cfe0ff" stroke="${C.bg}" stroke-width="3" paint-order="stroke">${esc(clip(comet, 26))}</text></g>`;

  s += `</g><rect x=".75" y=".75" width="${W - 1.5}" height="${H - 1.5}" rx="15.5" fill="none" stroke="${C.line}" stroke-width="1.5"/>
${label(28, 36, 'SOLAR SYSTEM · ' + d.login.toUpperCase())}
<text x="28" y="${H - 22}" font-family="${BODY}" font-size="11.5" fill="${C.dim}">github.com/${esc(d.login)}</text>
<text x="${W - 28}" y="${H - 22}" text-anchor="end" font-family="${BODY}" font-size="11.5" fill="${C.dim}">planets = languages · moons = repos · comets = recent pushes</text>`;
  return svg(W, H, s, `Animated solar system of ${d.login}: languages orbit as planets`);
}

// ---------- shared animation helpers ----------
const TAIL = '<linearGradient id="tl" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#9fb4ff" stop-opacity="0"/><stop offset="1" stop-color="#eef3ff" stop-opacity=".9"/></linearGradient>';
// A small rocket (nose points right, about 19px long) with a flickering flame.
const rocket = (tf = '') => `<g transform="${tf}"><g transform="translate(-8 0)"><path d="M0,-2.3 Q-12,0 0,2.3Z" fill="#ff9f1c"><animateTransform attributeName="transform" type="scale" values="1 1;1.5 1;.85 1;1.35 1;1 1" dur=".4s" repeatCount="indefinite"/></path><path d="M0,-1.2 Q-6.5,0 0,1.2Z" fill="#fff3b0"><animateTransform attributeName="transform" type="scale" values="1 1;1.3 1;.8 1;1.2 1;1 1" dur=".4s" repeatCount="indefinite"/></path></g><path d="M-4,-3.4 L-9.5,-7.4 L-9.5,-2.6Z M-4,3.4 L-9.5,7.4 L-9.5,2.6Z" fill="#ff5d73"/><path d="M9.5,0 C5.5,-4.6 -3,-4.6 -8,-3.6 L-8,3.6 C-3,4.6 5.5,4.6 9.5,0Z" fill="#eef1ff"/><path d="M9.5,0 C7.8,-2 6.3,-3 4.8,-3.35 L4.8,3.35 C6.3,3 7.8,2 9.5,0Z" fill="#ff5d73"/><circle cx="-.5" r="2.1" fill="#59b8ff" stroke="#1b2350" stroke-width=".8"/></g>`;
const stars = (W, H, n, seed) => { const r = rng(seed); let o = ''; for (let i = 0; i < n; i++) o += `<circle cx="${(14 + r() * (W - 28)).toFixed(0)}" cy="${(12 + r() * (H - 24)).toFixed(0)}" r="${(0.6 + r() * 0.6).toFixed(1)}" fill="#cfd8ff" opacity=".4"><animate attributeName="opacity" values=".08;.7;.08" dur="${(2 + r() * 4).toFixed(1)}s" begin="-${(r() * 5).toFixed(1)}s" repeatCount="indefinite"/></circle>`; return o; };
// A shooting star that crosses the card, then rests off-screen until the next loop.
const shoot = (W, H, seed, dur, begin) => { const r = rng(seed), y0 = 10 + r() * H * 0.35, y1 = y0 + H * (0.35 + r() * 0.3); return `<g><animateMotion dur="${dur}s" begin="${begin}" repeatCount="indefinite" rotate="auto" path="M -60,${y0.toFixed(0)} L ${W + 60},${y1.toFixed(0)}" keyPoints="0;1;1" keyTimes="0;.22;1" calcMode="linear"/><path d="M0,0 L-46,-1.8 L-46,1.8Z" fill="url(#tl)"/><circle r="1.8" fill="#fff"/></g>`; };
const frame = (W, H, i) => `<rect x=".75" y=".75" width="${W - 1.5}" height="${H - 1.5}" rx="14" fill="${C.card}" stroke="${C.line}" stroke-width="1.5"><animate attributeName="stroke" values="${C.line};#33449f;${C.line}" dur="${(5 + i * 0.8).toFixed(1)}s" begin="-${i}s" repeatCount="indefinite"/></rect>`;

// ---------- profile card ----------
function profile(d, name, bio, avatar) {
  const W = 960, H = 176;
  const stats = [plural(d.followers, 'follower'), plural(d.repoCount, 'repository', 'repositories')];
  if (cfg.location) stats.unshift(cfg.location);
  let s = `<defs>${TAIL}<linearGradient id="nm" gradientUnits="userSpaceOnUse" x1="32" y1="0" x2="332" y2="0" spreadMethod="repeat"><stop offset="0" stop-color="#e8ecff"/><stop offset=".5" stop-color="#ffd666"/><stop offset="1" stop-color="#e8ecff"/><animateTransform attributeName="gradientTransform" type="translate" values="0 0;300 0" dur="5s" repeatCount="indefinite"/></linearGradient><radialGradient id="g" cx="100%" cy="50%" r="60%"><stop offset="0" stop-color="${C.sun}" stop-opacity=".16"/><stop offset="1" stop-color="${C.sun}" stop-opacity="0"/></radialGradient><clipPath id="av"><circle cx="868" cy="88" r="50"/></clipPath></defs>
${frame(W, H, 0)}<rect width="${W}" height="${H}" rx="14" fill="url(#g)"/>${stars(W, H, 22, 11)}${shoot(W, H, 3, 12, '3s')}
${label(32, 38, 'THE SUN')}
<text x="32" y="82" font-family="${DISP}" font-size="27" font-weight="700" letter-spacing="1" fill="url(#nm)">${esc(name)}</text>`;
  wrap(bio, 88, 2).forEach((ln, i) => { s += `<text x="32" y="${108 + i * 20}" font-family="${BODY}" font-size="15" fill="#b4bce6">${esc(ln)}</text>`; });
  s += `<text x="32" y="152" font-family="${BODY}" font-size="12.5" fill="${C.dim}">${esc(stats.join('  ·  '))}</text>
<circle cx="868" cy="88" r="72" fill="none" stroke="#fff" stroke-opacity=".12" stroke-dasharray="2 6"/>
<circle cx="868" cy="88" r="62" fill="${C.sun}" opacity=".12"><animate attributeName="r" values="58;68;58" dur="4s" repeatCount="indefinite"/><animate attributeName="opacity" values=".08;.22;.08" dur="4s" repeatCount="indefinite"/></circle>
<circle cx="868" cy="88" r="53" fill="none" stroke="${C.sun}" stroke-width="3"/>
<image xlink:href="${avatar}" x="818" y="38" width="100" height="100" clip-path="url(#av)" preserveAspectRatio="xMidYMid slice"/>
<g><animateMotion dur="9s" repeatCount="indefinite" rotate="auto" path="M 940,88 A 72,72 0 1 1 796,88 A 72,72 0 1 1 940,88 Z"/>${rocket('scale(.85)')}</g>`;
  return svg(W, H, s, `${name}, ${bio}`);
}

// ---------- repo ("moon") card ----------
function repoCard(rp, i) {
  const W = 472, H = 150, col = colorOf(rp.lang), D = (8 + i * 0.9).toFixed(1);
  let s = `<defs>${TAIL}</defs>${frame(W, H, i + 1)}${stars(W, H, 9, 20 + i)}${shoot(W, H, 40 + i, (10 + i * 1.3).toFixed(1), `${2 + i * 2.5}s`)}
${label(22, 30, 'MOON 0' + (i + 1))}
<circle cx="438" cy="26" r="11" fill="${col}" opacity=".18"><animate attributeName="r" values="9;15;9" dur="3.6s" repeatCount="indefinite"/></circle>
<ellipse cx="438" cy="26" rx="13" ry="5" fill="none" stroke="${col}" stroke-opacity=".5" transform="rotate(-18 438 26)"/><circle cx="438" cy="26" r="6.5" fill="${col}"/><circle cx="438" cy="26" r="6.5" fill="#fff" opacity=".12"/>
<g transform="rotate(-18 438 26)"><circle r="2" fill="#dfe5ff"><animateMotion dur="3.4s" repeatCount="indefinite" path="M 451,26 A 13,5 0 1 1 425,26 A 13,5 0 1 1 451,26 Z"/></circle></g>
<text x="22" y="64" font-family="${DISP}" font-size="14" font-weight="700" letter-spacing=".6" fill="${C.text}">${esc(clip(rp.name, 28))}</text>`;
  wrap(rp.desc || 'No description yet.', 62, 2).forEach((ln, k) => { s += `<text x="22" y="${86 + k * 17}" font-family="${BODY}" font-size="13" fill="#a9b1dc">${esc(ln)}</text>`; });
  const star = '<path d="M0,-6 L1.8,-1.9 L6.3,-1.9 L2.7,0.9 L4,5.3 L0,2.7 L-4,5.3 L-2.7,0.9 L-6.3,-1.9 L-1.8,-1.9 Z" fill="none" stroke="#8791c4" stroke-width="1.2" stroke-linejoin="round"/>';
  const fork = '<g fill="none" stroke="#8791c4" stroke-width="1.2"><circle cx="-3" cy="-4" r="1.8"/><circle cx="3" cy="-4" r="1.8"/><circle cx="0" cy="4.5" r="1.8"/><path d="M-3,-2.2 V0 Q-3,1.8 0,2.5 Q3,1.8 3,0 V-2.2 M0,2.5 V2.7"/></g>';
  s += `<g transform="translate(28,128)">${star}</g><text x="40" y="132" font-family="${BODY}" font-size="13" fill="${C.dim}">${rp.stars || 0}</text>
<g transform="translate(78,128)">${fork}</g><text x="90" y="132" font-family="${BODY}" font-size="13" fill="${C.dim}">${rp.forks || 0}</text>`;
  if (rp.lang) s += `<circle cx="132" cy="128" r="5" fill="${col}"/><text x="143" y="132" font-family="${BODY}" font-size="13" fill="${C.dim}">${esc(rp.lang)}</text>`;
  // a rocket on the pad that launches every few seconds
  s += `<g transform="translate(455 124)"><animateTransform attributeName="transform" type="translate" values="455 124;455 124;455 54;455 124;455 124" keyTimes="0;.72;.86;.87;1" dur="${D}s" begin="${(i * 1.7).toFixed(1)}s" repeatCount="indefinite"/>
<g><animate attributeName="opacity" values="1;1;0;0;1" keyTimes="0;.72;.86;.93;1" dur="${D}s" begin="${(i * 1.7).toFixed(1)}s" repeatCount="indefinite"/><animateTransform attributeName="transform" type="translate" values="0 -1;0 1;0 -1" dur="1.8s" repeatCount="indefinite"/>${rocket('rotate(-90) scale(.8)')}</g></g>`;
  return svg(W, H, s, `${rp.name}: ${rp.desc || ''}`);
}

// ---------- planets (language bars, each led by a rocket) ----------
function planets(langs, total) {
  const W = 960, H = 84 + langs.length * 38, max = langs[0]?.n || 1, BAR = 520, x0 = 230;
  let s = `<defs>${TAIL}<linearGradient id="sh" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
${frame(W, H, 2)}${stars(W, H, 20, 5)}${shoot(W, H, 9, 14, '5s')}
${label(32, 38, 'PLANETS')}<text x="${W - 32}" y="38" text-anchor="end" font-family="${BODY}" font-size="12" fill="${C.dim}">primary language of each original repository</text>`;
  langs.forEach((l, i) => {
    const y = 70 + i * 38, w = Math.max(10, Math.round(BAR * l.n / max)), col = colorOf(l.name);
    const D = (1.5 + i * 0.2).toFixed(2), h = ((i * 0.2) / (1.5 + i * 0.2)).toFixed(3), ease = 'calcMode="spline" keySplines="0 0 1 1;.2 .7 .2 1"';
    s += `<circle cx="40" cy="${y + 9}" r="7" fill="${col}"/>
<text x="58" y="${y + 13}" font-family="${BODY}" font-size="12.5" font-weight="700" fill="${C.text}">${esc(l.name)}</text>
<rect x="${x0}" y="${y + 3}" width="${BAR}" height="12" rx="6" fill="${C.track}"/>
<rect x="${x0}" y="${y + 3}" width="${w}" height="12" rx="6" fill="${col}"><animate attributeName="width" values="0;0;${w}" keyTimes="0;${h};1" ${ease} dur="${D}s" fill="freeze"/></rect>
<clipPath id="b${i}"><rect x="${x0}" y="${y + 3}" width="${w}" height="12" rx="6"/></clipPath>
<g clip-path="url(#b${i})"><rect x="${x0 - 60}" y="${y + 3}" width="60" height="12" fill="url(#sh)" opacity=".5"><animateTransform attributeName="transform" type="translate" values="0 0;${w + 60} 0;${w + 60} 0" keyTimes="0;.4;1" dur="${(5 + i * 0.6).toFixed(1)}s" begin="${(2.2 + i * 0.3).toFixed(1)}s" repeatCount="indefinite"/></rect></g>
<g transform="translate(${x0} ${y + 9})"><animateTransform attributeName="transform" type="translate" values="${x0} ${y + 9};${x0} ${y + 9};${x0 + w} ${y + 9}" keyTimes="0;${h};1" ${ease} dur="${D}s" fill="freeze"/><g><animateTransform attributeName="transform" type="translate" values="0 -1.6;0 1.6;0 -1.6" dur="${(1.6 + i * 0.2).toFixed(1)}s" repeatCount="indefinite"/>${rocket('scale(.9)')}</g></g>
<text x="${W - 32}" y="${y + 13}" text-anchor="end" font-family="${BODY}" font-size="13" fill="${C.dim}">${plural(l.n, 'repo')} · ${Math.round(100 * l.n / total)}%</text>`;
  });
  return svg(W, H, s, 'Languages by number of repositories');
}

// ---------- orbit log (contribution heatmap + launch scene) ----------
function orbit(d) {
  const W = 960, H = 236, WEEKS = 26, cell = 14, pitch = 18, gx = 32, gy = 64;
  const day = (s) => new Date(s + 'T00:00:00Z');
  const weeks = new Map();
  for (const x of d.days) { const t = day(x.date), k = new Date(t - t.getUTCDay() * 864e5).toISOString().slice(0, 10); (weeks.get(k) || weeks.set(k, []).get(k)).push({ ...x, dow: t.getUTCDay() }); }
  const cols = [...weeks.keys()].sort().slice(-WEEKS).map((k) => weeks.get(k));
  const peak = Math.max(1, ...cols.flat().map((x) => x.count));
  const lvl = (n) => (n === 0 ? 0 : Math.min(4, Math.ceil((4 * n) / peak)));
  const st = streaks(d.days), gw = cols.length * pitch - 4, gh = 7 * pitch - 4, pass = 11, run = gw + 50;
  const fade = `<animate attributeName="opacity" values="0;1;1;0;0" keyTimes="0;.04;.74;.8;1" dur="${pass}s" repeatCount="indefinite"/>`;
  const slide = `<animateTransform attributeName="transform" type="translate" values="0 0;${run} 0;${run} 0" keyTimes="0;.8;1" dur="${pass}s" repeatCount="indefinite"/>`;
  let s = `<defs>${TAIL}<linearGradient id="scan" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#9fb4ff" stop-opacity="0"/><stop offset=".6" stop-color="#9fb4ff" stop-opacity=".28"/><stop offset="1" stop-color="#fff" stop-opacity=".5"/></linearGradient>
<clipPath id="grid"><rect x="${gx - 2}" y="${gy - 2}" width="${gw + 4}" height="${gh + 4}" rx="4"/></clipPath><clipPath id="scene"><rect x="770" y="22" width="158" height="192" rx="12"/></clipPath></defs>
${frame(W, H, 3)}${stars(W, H, 16, 7)}${shoot(W, H, 5, 13, '4s')}${label(32, 38, 'ORBIT LOG · 26 WEEKS')}`;
  const sparks = [];
  cols.forEach((c, ci) => c.forEach((x) => {
    const l = lvl(x.count), px = gx + ci * pitch, py = gy + x.dow * pitch;
    s += `<rect x="${px}" y="${py}" width="${cell}" height="${cell}" rx="3" fill="${HEAT[l]}"><title>${x.count} on ${x.date}</title>${l ? `<animate attributeName="opacity" values="1;.5;1" dur="${(2.4 + ((ci * 7 + x.dow) % 5) * 0.7).toFixed(1)}s" begin="-${(ci + x.dow) % 4}s" repeatCount="indefinite"/>` : ''}</rect>`;
    if (l === 4) sparks.push([px + cell / 2, py + cell / 2]);
  }));
  sparks.forEach(([px, py], k) => { s += `<g transform="translate(${px} ${py})"><path d="M0,-6.5 L1.5,-1.5 L6.5,0 L1.5,1.5 L0,6.5 L-1.5,1.5 L-6.5,0 L-1.5,-1.5Z" fill="#fff"><animateTransform attributeName="transform" type="scale" values=".2;1;.2" dur="2.6s" begin="-${k * 0.9}s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;.9;0" dur="2.6s" begin="-${k * 0.9}s" repeatCount="indefinite"/></path></g>`; });
  // a rocket flies over the grid, lighting a scan beam behind its nose
  s += `<g clip-path="url(#grid)"><g>${fade}<rect x="${gx - 46}" y="${gy - 2}" width="46" height="${gh + 4}" fill="url(#scan)">${slide}</rect></g></g>
<g>${fade}<g>${slide}<g transform="translate(${gx - 6} 52)">${rocket()}</g></g></g>`;
  const ly = gy + 7 * pitch + 14;
  s += `<text x="${gx}" y="${ly + 9}" font-family="${BODY}" font-size="11.5" fill="${C.dim}">less</text>`;
  HEAT.forEach((h, i) => { s += `<rect x="${gx + 32 + i * 18}" y="${ly}" width="${cell}" height="${cell}" rx="3" fill="${h}"/>`; });
  s += `<text x="${gx + 32 + 5 * 18 + 4}" y="${ly + 9}" font-family="${BODY}" font-size="11.5" fill="${C.dim}">more</text>`;
  [['Current streak', plural(st.current, 'day')], ['Longest streak', plural(st.longest, 'day')], ['Contributions in the last year', String(d.total)]].forEach(([k, v], i) => {
    const y = 70 + i * 54;
    s += `<text x="540" y="${y}" font-family="${BODY}" font-size="12" fill="${C.dim}">${esc(k)}</text><text x="540" y="${y + 28}" font-family="${DISP}" font-size="24" font-weight="700" letter-spacing="1" fill="${C.sun}">${esc(v)}<animate attributeName="fill" values="${C.sun};#ffe9a8;${C.sun}" dur="3.2s" begin="-${i}s" repeatCount="indefinite"/></text>`;
  });
  // launch scene: the rocket holds position while stars rush past, so it looks like it is climbing
  const r = rng(77), sx = 849, sy = 104;
  s += `<g clip-path="url(#scene)"><rect x="770" y="22" width="158" height="192" fill="#070b1d"/>`;
  for (let i = 0; i < 12; i++) { const x = 780 + r() * 138, len = 8 + r() * 16; s += `<path d="M${x.toFixed(0)},0 L${x.toFixed(0)},${len.toFixed(0)}" stroke="#cfd8ff" stroke-width="1.2" stroke-linecap="round" opacity="${(0.25 + r() * 0.4).toFixed(2)}"><animateTransform attributeName="transform" type="translate" values="0 10;0 250" dur="${(1.1 + r() * 1.4).toFixed(1)}s" begin="-${(r() * 2).toFixed(1)}s" repeatCount="indefinite"/></path>`; }
  s += `<circle cx="792" cy="0" r="9" fill="#3178c6" opacity=".85"><animateTransform attributeName="transform" type="translate" values="0 -20;0 250" dur="14s" repeatCount="indefinite"/></circle>
<circle cx="${sx}" cy="${sy}" r="38" fill="${C.sun}" opacity=".08"><animate attributeName="opacity" values=".05;.14;.05" dur="2s" repeatCount="indefinite"/></circle>`;
  for (let i = 0; i < 4; i++) s += `<circle cx="${sx}" cy="${sy + 46}" r="3" fill="#ffe2b8" opacity=".5"><animate attributeName="cy" values="${sy + 44};${sy + 106}" dur="1s" begin="-${i * 0.25}s" repeatCount="indefinite"/><animate attributeName="opacity" values=".5;0" dur="1s" begin="-${i * 0.25}s" repeatCount="indefinite"/><animate attributeName="r" values="2.5;8" dur="1s" begin="-${i * 0.25}s" repeatCount="indefinite"/></circle>`;
  s += `<g><animateTransform attributeName="transform" type="translate" values="${sx} ${sy};${sx + 1.2} ${sy + 1};${sx - 0.8} ${sy - 0.8};${sx + 0.6} ${sy + 0.4};${sx} ${sy}" dur=".3s" repeatCount="indefinite"/>${rocket('rotate(-90) scale(2.6)')}</g></g>
<rect x="770.5" y="22.5" width="157" height="191" rx="12" fill="none" stroke="${C.line}"/>`;
  return svg(W, H, s, `Contribution activity for the last 26 weeks: ${st.current} day current streak, ${st.longest} day longest streak, ${d.total} contributions in the last year`);
}

// ---------- caption strips (so even the small text lines use the fancy fonts) ----------
function caption(text, seed) {
  const W = 960, H = 46;
  return svg(W, H, `<defs>${TAIL}</defs>${frame(W, H, seed)}${stars(W, H, 10, 30 + seed)}${shoot(W, H, 50 + seed, 11, `${seed * 3}s`)}<text x="${W / 2}" y="29" text-anchor="middle" font-family="${BODY}" font-size="14.5" fill="#b4bce6">${esc(text)}</text>`, text);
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
write('assets/caption-top.svg', caption('I am the sun, my languages are the planets, and my projects are their moons.', 1));
write('assets/caption-bottom.svg', caption('Planets are languages and comets are recent pushes. Refreshed automatically every 6 hours.', 2));
console.log(`Built: ${name} | ${langs.map((l) => l.name + ' ' + l.n).join(', ')} | comet ${comet} | featured ${featured.map((f) => f.name).join(', ')}`);
