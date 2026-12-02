#!/usr/bin/env node
/**
 * Devstop Engineering Radar updater.
 *
 * Pulls the latest posts from top tech companies' engineering blogs (RSS/Atom),
 * keeps only real engineering stories (migrations, incidents, new systems, scaling,
 * databases, infrastructure, AI infra), classifies them, and merges them into
 * data/radar.json, which the site renders. Runs weekly in GitHub Actions.
 *
 * Optional: if ANTHROPIC_API_KEY is set, new stories get a structured summary
 * (problem / approach / outcome / lessons) written by Claude from the article text.
 *
 * No dependencies — Node 20+ (global fetch).
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

const OUT = process.env.RADAR_OUT || 'data/radar.json';
const MAX_ITEMS = 240;              // history kept in the file
const MAX_AGE_DAYS = 400;           // drop stories older than this
const FIRST_RUN_DAYS = 120;         // on an empty file, backfill this far
const MIN_SCORE = 2;                // relevance threshold
const HTML_FIRST_RUN_LIMIT = 8;     // listing-page sources: how many to take the first time (no dates)
const MAX_SUMMARIES = +(process.env.RADAR_MAX_SUMMARIES || 25);
const MODEL = process.env.RADAR_MODEL || 'claude-haiku-5-5';
const UA = 'DevstopRadar/1.0 (+https://github.com/Nitesh123-Nits/Devstop)';

// id must match js/data.js company ids where they exist (for logos/colours)
const SOURCES = [
  { id: 'netflix', name: 'Netflix', feeds: ['https://netflixtechblog.com/feed', 'https://medium.com/feed/netflix-techblog'] },
  { id: 'uber', name: 'Uber', feeds: ['https://www.uber.com/us/en/blog/engineering/feed/', 'https://www.uber.com/blog/engineering/rss/'],
    html: { url: 'https://www.uber.com/us/en/blog/engineering/', link: /\/blog\/[a-z0-9-]{8,}\/?$/i } },
  { id: 'discord', name: 'Discord', feeds: ['https://discord.com/blog/rss.xml'] },
  { id: 'shopify', name: 'Shopify', feeds: ['https://shopify.engineering/blog.atom', 'https://shopify.engineering/feed', 'https://shopify.engineering/blog/feed'] },
  { id: 'stripe', name: 'Stripe', feeds: ['https://stripe.com/blog/feed.rss'], filter: /engineer|infra|api|scal|migrat|database|reliab|latency|system|outage|incident|ledger|payments? (infra|platform)/i },
  { id: 'cloudflare', name: 'Cloudflare', feeds: ['https://blog.cloudflare.com/rss/'] },
  { id: 'meta', name: 'Meta', feeds: ['https://engineering.fb.com/feed/'] },
  { id: 'linkedin', name: 'LinkedIn', feeds: ['https://www.linkedin.com/blog/engineering/feed', 'https://engineering.linkedin.com/blog.rss.html'],
    html: { url: 'https://www.linkedin.com/blog/engineering', link: /\/blog\/engineering\/[a-z0-9-]+\/[a-z0-9-]{8,}\/?$/i } },
  { id: 'slack', name: 'Slack', feeds: ['https://slack.engineering/feed/'] },
  { id: 'airbnb', name: 'Airbnb', feeds: ['https://medium.com/feed/airbnb-engineering', 'https://airbnb.tech/feed/'] },
  { id: 'spotify', name: 'Spotify', feeds: ['https://engineering.atspotify.com/feed/', 'https://engineering.atspotify.com/feed'] },
  { id: 'dropbox', name: 'Dropbox', feeds: ['https://dropbox.tech/feed'] },
  { id: 'google', name: 'Google', feeds: ['https://research.google/blog/rss/', 'https://developers.googleblog.com/feeds/posts/default'] },
  { id: 'amazon', name: 'Amazon / AWS', merge: true, feeds: ['https://www.allthingsdistributed.com/atom.xml', 'https://aws.amazon.com/blogs/architecture/feed/'],
    exclude: /\b(on|with|using|in) (AWS|Amazon)\b|\bAmazon (Bedrock|Q|Connect|QuickSight)\b|\bpartner|\bcustomer/i },
  { id: 'figma', name: 'Figma', feeds: ['https://www.figma.com/blog/feed/atom.xml', 'https://www.figma.com/blog/feed/'] },
  // Extra engineering-heavy companies
  { id: 'pinterest', name: 'Pinterest', feeds: ['https://medium.com/feed/pinterest-engineering'] },
  { id: 'lyft', name: 'Lyft', feeds: ['https://eng.lyft.com/feed'] },
  { id: 'doordash', name: 'DoorDash', feeds: ['https://careersatdoordash.com/blog/category/engineering/feed/', 'https://careers.doordash.com/blog/category/engineering/feed/', 'https://doordash.engineering/feed/'] },
  { id: 'github', name: 'GitHub', feeds: ['https://github.blog/engineering/feed/'] },
  { id: 'grab', name: 'Grab', feeds: ['https://engineering.grab.com/feed.xml'] },
  { id: 'zalando', name: 'Zalando', feeds: ['https://engineering.zalando.com/atom.xml'] },
  { id: 'etsy', name: 'Etsy', feeds: ['https://www.etsy.com/codeascraft/rss'] },
  { id: 'instacart', name: 'Instacart', feeds: ['https://tech.instacart.com/feed'] },
  { id: 'datadog', name: 'Datadog', feeds: ['https://www.datadoghq.com/blog/engineering/index.xml'] }
];

// Story categories: [label, regex]. A story can have several.
const CATEGORIES = [
  ['Migration', /\bmigrat|\bmoved? (from|to|off)\b|\bmoving (from|to|off)\b|\breplac(e|ed|ing)\b|\bswitch(ed|ing)? (from|to)\b|\btransition(ed|ing)? (from|to)\b|\bre-?platform|\bsunset/i],
  ['Incident', /\boutage|\bincident\b|\bpost-?mortem|\broot cause|\bservice degradation|(?<!zero[- ]|no |without |minimal |near-zero )\bdowntime|\bwhat went wrong|\bcascading failure|\bavailability report|\bthundering herd/i],
  ['New System', /\bintroducing\b|\bhow we built\b|\bwe built\b|\bbuilding (a|an|our)\b|\bopen[- ]sourc|\bannouncing\b|\bunder the hood\b|\binside\b|\bnext[- ]generation|\brebuil|\brewrit|\bfrom scratch/i],
  ['Scaling', /\bscal(e|ing|ability)\b|\bperformance\b|\blatency\b|\bthroughput\b|\bfaster\b|\b(millions|billions|trillions)\b|\bat scale\b|\boptimi[sz]/i],
  ['Database', /\bdatabase|\bpostgres|\bmysql|\bcassandra|\bscylla|\bdynamo|\bmongo|\bredis|\bspanner|\bcockroach|\bsharding|\bshard|\bstorage\b|\bindex(ing)?\b|\bvitess|\btidb|\bclickhouse|\bdata ?lake|\biceberg/i],
  ['Streaming', /\bkafka|\bstream(ing)?\b|\bflink|\bpub\/?sub|\bevent[- ]driven|\bqueue|\bcdc\b|\bchange data capture/i],
  ['Infrastructure', /\bkubernetes|\bk8s\b|\bcontainer|\bservice mesh|\bnetwork|\bload balanc|\bproxy\b|\bedge\b|\bdns\b|\bcdn\b|\bcompute\b|\bcloud\b|\bobservability|\btracing|\bmonitoring|\bci\/?cd|\bbuild system|\bmonorepo|\bprofil(er|ing)\b|\bisolation\b|\befficiency\b|\bworkflow engine|\btesting at scale|\btest(ing)? (framework|infrastructure)|\bdeploy(ment)?s?\b/i],
  ['Architecture', /\bmicroservice|\bmonolith|\barchitecture|\bdistributed|\bconsisten(t|cy)\b|\breplicat|\bconsensus|\bidempoten|\bcaching|\bcache\b|\bapi\b|\bplatform\b|\bcircuit breaker|\breliab|\bresilien|\bfault[- ]toleran|\bsimulat/i],
  ['AI / ML', /\bllm|\bgenai|\bgenerative ai|\bai agents?\b|\b(machine|deep) learning|\bml\b|\binference|\bembedding|\bvector|\brag\b|\bmodel (training|serving)|\bgpu/i],
  ['Security', /\bsecurity|\bvulnerab|\bauth(entication|orization)|\bencrypt|\bzero[- ]trust|\bcve-/i]
];
// A story must touch at least one of these to count as an engineering story
const CORE = new Set(['Migration', 'Incident', 'Scaling', 'Database', 'Streaming', 'Infrastructure', 'Architecture', 'AI / ML']);
const WEIGHTS = { 'Migration': 3, 'Incident': 3, 'New System': 2, 'Scaling': 2, 'Database': 2, 'Streaming': 2, 'Infrastructure': 1, 'Architecture': 1, 'AI / ML': 1, 'Security': 1 };
// Non-engineering noise
const EXCLUDE = /\b(CTO|CEO|CPO|fireside|interview with|Q&A|AMA|now (generally )?available|generally available|release notes|what'?s new|changelog|new features?|price|hiring|we'?re hiring|careers? (fair|day)|intern(ship)?s? (program|spotlight)|diversity|inclusion|meet the team|team spotlight|employee|culture|recap|webinar|podcast|conference|summit|event recap|award|celebrat|holiday|year in review|product update|pricing|customer story|case study|partner(ship)?)\b/i;

/* ---------------- tiny RSS/Atom parser ---------------- */
const decode = s => (s || '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;|&#8217;|&rsquo;/g, "'")
  .replace(/&#8216;|&lsquo;/g, "'").replace(/&#822[01];|&[lr]dquo;/g, '"').replace(/&#8211;|&ndash;/g, '–').replace(/&#8212;|&mdash;/g, '—')
  .replace(/&nbsp;|&#160;/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');
const stripHtml = s => decode(s).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const tag = (block, name) => { const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, 'i')); return m ? m[1] : ''; };

export function parseFeed(xml) {
  const items = [];
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  for (const b of blocks) {
    const title = stripHtml(tag(b, 'title'));
    let link = decode(tag(b, 'link')).trim();
    if (!link) {
      const alt = b.match(/<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["']/i) || b.match(/<link[^>]*href=["']([^"']+)["']/i);
      link = alt ? decode(alt[1]) : '';
    }
    if (!link) { const g = decode(tag(b, 'guid')); if (/^https?:/.test(g)) link = g; }
    const date = decode(tag(b, 'pubDate') || tag(b, 'published') || tag(b, 'updated') || tag(b, 'dc:date')).trim();
    const desc = stripHtml(tag(b, 'description') || tag(b, 'summary') || tag(b, 'content:encoded') || tag(b, 'content'));
    const cats = [...b.matchAll(/<category(?:[^>]*term=["']([^"']+)["'][^>]*\/?>|[^>]*>([\s\S]*?)<\/category>)/gi)].map(m => stripHtml(m[1] || m[2] || '')).filter(Boolean);
    if (title && link) items.push({ title, link: cleanUrl(link), date, desc, cats });
  }
  return items;
}
function cleanUrl(u) {
  try { const x = new URL(u.trim()); ['utm_source', 'utm_medium', 'utm_campaign', 'source', 'sk'].forEach(k => x.searchParams.delete(k)); x.hash = ''; return x.toString(); }
  catch { return u.trim(); }
}

/* ---------------- classification ---------------- */
export function classify(item, source) {
  const text = `${item.title} ${item.title} ${item.desc.slice(0, 1500)} ${item.cats.join(' ')}`; // title weighted twice
  if (EXCLUDE.test(item.title)) return null;
  if (source.exclude && source.exclude.test(item.title)) return null;
  if (source.filter && !source.filter.test(text)) return null;
  const categories = CATEGORIES.filter(([, re]) => re.test(text)).map(([l]) => l);
  if (!categories.some(c => CORE.has(c))) return null;
  let score = categories.reduce((s, c) => s + WEIGHTS[c], 0);
  if (/\bhow we\b|\bwhy we\b|\blessons\b|\bjourney\b|\bdeep dive\b/i.test(item.title)) score += 2;
  const own = (source.name || '').split(/[\s/]/)[0];
  if (own && new RegExp(`\\b(at|inside|behind) ${own}\\b|\\b${own}['’]s\\b`, 'i').test(item.title)) score += 1; // in-house story
  if (categories.length === 0 || score < MIN_SCORE) return null;
  return { categories: categories.slice(0, 4), score };
}

/* ---------------- fetching ---------------- */
async function get(url, ms = 20000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.8, */*;q=0.5' }, redirect: 'follow', signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.text();
  } finally { clearTimeout(t); }
}
// Fallback for blogs without a working feed: read article links from the listing page.
export function parseListing(html, base, linkRe) {
  const seen = new Set(), out = [];
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let href; try { href = new URL(decode(m[1]), base).toString(); } catch { continue; }
    const path = new URL(href).pathname;
    if (!linkRe.test(path) || seen.has(href)) continue;
    const title = stripHtml(m[2]).replace(/\s*(read more|learn more)\s*$/i, '');
    if (title.length < 20 || title.length > 200) continue;
    seen.add(href); out.push({ title, link: cleanUrl(href), date: '', desc: '', cats: [], undated: true });
  }
  return out;
}
async function fetchSource(src) {
  let items = [], used = [];
  for (const url of src.feeds) {
    try {
      const got = parseFeed(await get(url));
      if (got.length) { items.push(...got); used.push(url); if (!src.merge) break; }
      else console.log(`  ${src.name}: ${url} parsed 0 items`);
    } catch (e) { console.log(`  ${src.name}: ${url} failed (${e.message})`); }
  }
  if (!items.length && src.html) {
    try {
      const got = parseListing(await get(src.html.url), src.html.url, src.html.link);
      if (got.length) { items = got; used.push(src.html.url + ' (listing page)'); }
      else console.log(`  ${src.name}: listing page had no matching links`);
    } catch (e) { console.log(`  ${src.name}: listing ${src.html.url} failed (${e.message})`); }
  }
  return { url: used.join(' + ') || null, items };
}

/* ---------------- optional AI summaries ---------------- */
async function summarise(story) {
  const key = process.env.ANTHROPIC_API_KEY; if (!key) return null;
  let article = '';
  try { article = stripHtml(await get(story.url, 25000)).slice(0, 14000); } catch { article = story.excerpt; }
  if (article.length < 400) article = `${story.excerpt}`;
  const prompt = `You write for Devstop, a reading site for senior backend engineers. Summarise this engineering blog post from ${story.company} in your own words (no long quotes). Use exactly these markdown sections, concise and specific, ~180-260 words total:

**The problem** — what challenge or limitation they faced (scale numbers if given).
**What they did** — the system, migration or technique; key design decisions and trade-offs.
**Outcome** — measurable results if stated; otherwise the qualitative result.
**Takeaways for your systems** — 2-3 bullets a Java/Spring/Kafka/Kubernetes engineer can apply.

If the text is too thin to summarise accurately, reply only with: SKIP

Title: ${story.title}
URL: ${story.url}
Article text:
${article}`;
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: MODEL, max_tokens: 700, messages: [{ role: 'user', content: prompt }] })
    });
    if (!r.ok) { console.log(`  summary failed for ${story.url}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`); return null; }
    const j = await r.json(); const text = (j.content || []).map(c => c.text || '').join('').trim();
    return text && text !== 'SKIP' ? text : null;
  } catch (e) { console.log(`  summary error: ${e.message}`); return null; }
}

/* ---------------- main ---------------- */
async function main() {
  let prev = { items: [], sources: {} };
  try { prev = JSON.parse(await readFile(OUT, 'utf8')); } catch {}
  const known = new Map((prev.items || []).map(i => [i.url, i]));
  const firstRun = known.size === 0;
  const now = Date.now();
  const horizon = now - (firstRun ? FIRST_RUN_DAYS : 45) * 864e5; // only consider recent posts from feeds
  const sourceStatus = {};
  const fresh = [];

  // Re-check stored stories against current rules, so rule improvements also clean history
  const bySrc = Object.fromEntries(SOURCES.map(s => [s.id, s]));
  for (const [u, old] of known) {
    const c = classify({ title: old.title, desc: old.excerpt || '', cats: [] }, bySrc[old.companyId] || {});
    if (!c) known.delete(u); else { old.categories = c.categories; old.score = c.score; }
  }

  const results = await Promise.all(SOURCES.map(async s => [s, await fetchSource(s)]));
  for (const [src, { url, items }] of results) {
    let kept = 0, undatedTaken = 0;
    const hadAny = [...known.values()].some(k => k.companyId === src.id);
    for (const it of items) {
      if (it.undated) { // listing-page item: date = first time we saw it
        if (known.has(it.link)) continue;
        if (!hadAny && ++undatedTaken > HTML_FIRST_RUN_LIMIT) continue;
      }
      const t = Date.parse(it.date); const ts = isNaN(t) ? now : t;
      if (ts < horizon || ts > now + 864e5) continue;
      const c = classify(it, src); if (!c) continue;
      const story = {
        id: Buffer.from(it.link).toString('base64url').slice(-16),
        company: src.name, companyId: src.id, title: it.title, url: it.link,
        date: new Date(ts).toISOString().slice(0, 10),
        excerpt: it.desc.slice(0, 420).replace(/\s+\S*$/, '') + (it.desc.length > 420 ? '…' : ''),
        categories: c.categories, score: c.score, summary: null, addedAt: new Date(now).toISOString().slice(0, 10)
      };
      if (it.undated) story.firstSeen = true;
      if (known.has(story.url)) { const old = known.get(story.url); old.categories = story.categories; old.score = story.score; continue; }
      fresh.push(story); kept++;
    }
    sourceStatus[src.id] = { name: src.name, feed: url, ok: !!url, fetched: items.length, newStories: kept };
    console.log(`${src.name.padEnd(14)} ${url ? 'ok ' : 'ERR'} fetched=${items.length} new=${kept}`);
  }

  // AI summaries for the most relevant new stories
  fresh.sort((a, b) => b.score - a.score || b.date.localeCompare(a.date));
  if (process.env.ANTHROPIC_API_KEY) {
    for (const s of fresh.slice(0, MAX_SUMMARIES)) { s.summary = await summarise(s); if (s.summary) console.log(`  summarised: ${s.title}`); }
  } else console.log('No ANTHROPIC_API_KEY — storing feed excerpts only.');

  const cutoff = new Date(now - MAX_AGE_DAYS * 864e5).toISOString().slice(0, 10);
  const all = [...fresh, ...known.values()].filter(i => i.date >= cutoff)
    .sort((a, b) => b.date.localeCompare(a.date) || b.score - a.score).slice(0, MAX_ITEMS);
  const out = { generatedAt: new Date(now).toISOString(), newThisRun: fresh.length, sources: sourceStatus, items: all };
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(out, null, 1) + '\n');
  console.log(`\nWrote ${OUT}: ${all.length} stories (${fresh.length} new). Sources ok: ${Object.values(sourceStatus).filter(s => s.ok).length}/${SOURCES.length}`);
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch(e => { console.error(e); process.exit(1); });
