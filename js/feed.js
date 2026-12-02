/* Infinite "Must-Read" feed. Pulls live, never-ending content from:
   - Hacker News (Algolia search API, CORS-enabled, paginated forever)
   - DEV Community (public articles API, paginated)
   - Engineering-blog RSS feeds (via rss2json, falls back to allorigins + DOMParser)
   Everything is filtered to backend topics: distributed systems, microservices, system design, data, AI. */
window.Feed = (function () {
  const TOPICS = {
    all: { label: 'Everything', hn: ['distributed systems', 'microservices', 'system design', 'database internals', 'kafka', 'LLM inference', 'postgres', 'consensus', 'scalability', 'how we scaled', 'event driven architecture', 'RAG retrieval'], dev: ['systemdesign', 'microservices', 'distributedsystems', 'architecture', 'kafka', 'llm', 'java', 'database'], kw: null },
    distributed: { label: 'Distributed Systems', hn: ['distributed systems', 'consensus algorithm', 'raft', 'paxos', 'replication', 'CRDT', 'distributed database'], dev: ['distributedsystems', 'systemdesign'], kw: /distribut|consensus|replica|raft|paxos|partition|crdt|clock|quorum|gossip/i },
    microservices: { label: 'Microservices', hn: ['microservices', 'monolith', 'service mesh', 'API gateway', 'modular monolith'], dev: ['microservices', 'architecture', 'kubernetes'], kw: /microservice|monolith|service|api|mesh|gateway|grpc/i },
    design: { label: 'System Design', hn: ['system design', 'scalability', 'architecture at scale', 'how we scaled', 'high availability'], dev: ['systemdesign', 'architecture', 'softwarearchitecture'], kw: /design|scal|architect|availability|load|cache/i },
    databases: { label: 'Databases', hn: ['database', 'postgres', 'sqlite', 'storage engine', 'LSM tree', 'query engine'], dev: ['database', 'postgres', 'redis', 'mongodb'], kw: /database|postgres|mysql|sql|storage|index|redis|query|shard/i },
    streaming: { label: 'Kafka & Streaming', hn: ['kafka', 'stream processing', 'event sourcing', 'flink', 'change data capture'], dev: ['kafka', 'eventdriven', 'streaming'], kw: /kafka|stream|event|queue|pub\/?sub|flink|cdc/i },
    ai: { label: 'AI & LLMs', hn: ['LLM', 'retrieval augmented generation', 'AI agents', 'transformer', 'LLM inference', 'vector database'], dev: ['ai', 'llm', 'machinelearning', 'rag'], kw: /\bai\b|llm|model|agent|rag|transformer|embedding|inference|gpt|ml\b|machine learning/i },
    java: { label: 'Java & Spring', hn: ['java', 'jvm', 'spring boot', 'virtual threads', 'garbage collector'], dev: ['java', 'springboot', 'jvm'], kw: /java|jvm|spring|kotlin|gc\b|virtual thread/i }
  };

  const RSS = [
    ['Netflix', 'https://netflixtechblog.com/feed'],
    ['Cloudflare', 'https://blog.cloudflare.com/rss/'],
    ['Meta', 'https://engineering.fb.com/feed/'],
    ['Slack', 'https://slack.engineering/feed/'],
    ['Dropbox', 'https://dropbox.tech/feed'],
    ['Stripe', 'https://stripe.com/blog/feed.rss'],
    ['Airbnb', 'https://medium.com/feed/airbnb-engineering'],
    ['Spotify', 'https://engineering.atspotify.com/feed/'],
    ['Pinterest', 'https://medium.com/feed/pinterest-engineering'],
    ['Lyft', 'https://eng.lyft.com/feed'],
    ['DoorDash', 'https://careersatdoordash.com/engineering-blog/feed/'],
    ['GitHub', 'https://github.blog/engineering/feed/'],
    ['AWS Architecture', 'https://aws.amazon.com/blogs/architecture/feed/'],
    ['Martin Fowler', 'https://martinfowler.com/feed.atom'],
    ['ByteByteGo', 'https://blog.bytebytego.com/feed'],
    ['Pragmatic Engineer', 'https://newsletter.pragmaticengineer.com/feed'],
    ['Marc Brooker', 'https://brooker.co.za/blog/rss.xml'],
    ['Murat Demirbas', 'https://muratbuffalo.blogspot.com/feeds/posts/default?alt=rss'],
    ['Hugging Face', 'https://huggingface.co/blog/feed.xml'],
    ['Google Research', 'https://research.google/blog/rss/']
  ];

  const SRC_STYLE = { hn: ['HN', '#E2671B'], dev: ['DEV', '#2B2B2B'], rss: ['ENG', '#2E6A4F'], radar: ['RAD', '#B8602F'] };
  const strip = h => (h || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
  const domain = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
  const ago = d => { const s = (Date.now() - new Date(d)) / 1000; if (isNaN(s)) return ''; if (s < 3600) return Math.max(1, Math.round(s / 60)) + 'm ago'; if (s < 86400) return Math.round(s / 3600) + 'h ago'; if (s < 86400 * 30) return Math.round(s / 86400) + 'd ago'; if (s < 86400 * 365) return Math.round(s / 86400 / 30) + 'mo ago'; return Math.round(s / 86400 / 365) + 'y ago'; };
  const timeout = (ms) => { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; };
  const getJSON = async (url) => { const r = await fetch(url, { signal: timeout(12000) }); if (!r.ok) throw new Error(r.status); return r.json(); };

  async function hnBatch(topic, n) {
    const qs = TOPICS[topic].hn; const q = qs[n % qs.length]; const page = Math.floor(n / qs.length);
    const sortByDate = page % 2 === 1; // alternate between all-time relevance and fresh
    const ep = sortByDate ? 'search_by_date' : 'search';
    const num = sortByDate ? 'points>15' : 'points>60';
    const j = await getJSON(`https://hn.algolia.com/api/v1/${ep}?query=${encodeURIComponent(q)}&tags=story&numericFilters=${encodeURIComponent(num)}&hitsPerPage=12&page=${Math.floor(page / 2)}`);
    return j.hits.filter(h => h.title).map(h => ({
      src: 'hn', title: h.title, url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
      excerpt: '', meta: [`▲ ${h.points}`, `${h.num_comments || 0} comments`, domain(h.url) || 'news.ycombinator.com', ago(h.created_at)],
      discuss: `https://news.ycombinator.com/item?id=${h.objectID}`, date: h.created_at
    }));
  }

  async function devBatch(topic, n) {
    const tags = TOPICS[topic].dev; const tag = tags[n % tags.length]; const page = Math.floor(n / tags.length) + 1;
    const j = await getJSON(`https://dev.to/api/articles?tag=${tag}&top=365&per_page=12&page=${page}`);
    return j.map(a => ({
      src: 'dev', title: a.title, url: a.url, excerpt: a.description || '',
      meta: [a.user && a.user.name, `${a.reading_time_minutes || 3} min read`, `♥ ${a.public_reactions_count || 0}`, ago(a.published_at)].filter(Boolean),
      date: a.published_at
    }));
  }

  const rssCache = {};
  async function fetchRss(name, url) {
    if (rssCache[url]) return rssCache[url];
    let items = [];
    try {
      const j = await getJSON(`https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(url)}`);
      if (j.status !== 'ok') throw new Error('rss2json');
      items = j.items.map(it => ({ title: it.title, url: it.link, excerpt: strip(it.description).slice(0, 260), date: it.pubDate }));
    } catch (e) {
      const r = await fetch(`https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`, { signal: timeout(12000) });
      const xml = new DOMParser().parseFromString(await r.text(), 'text/xml');
      items = [...xml.querySelectorAll('item, entry')].map(el => {
        const t = s => (el.querySelector(s) || {}).textContent || '';
        const linkEl = el.querySelector('link'); const link = linkEl ? (linkEl.getAttribute('href') || linkEl.textContent) : '';
        return { title: t('title'), url: link.trim(), excerpt: strip(t('description') || t('summary') || t('content')).slice(0, 260), date: t('pubDate') || t('updated') || t('published') };
      });
    }
    return (rssCache[url] = items.map(i => Object.assign(i, { src: 'rss', meta: [name, ago(i.date)].filter(Boolean) })));
  }
  async function rssBatch(topic, n) {
    // each batch = 2 feeds; cycles feeds, then stops when exhausted
    const start = n * 2; if (start >= RSS.length) return null;
    const res = await Promise.allSettled(RSS.slice(start, start + 2).map(([nm, u]) => fetchRss(nm, u)));
    let items = res.flatMap(r => r.status === 'fulfilled' ? r.value : []);
    const kw = TOPICS[topic].kw; if (kw) items = items.filter(i => kw.test(i.title + ' ' + i.excerpt));
    return items;
  }

  const SOURCES = { hn: hnBatch, dev: devBatch, rss: rssBatch };

  function create({ topic = 'all', source = 'all', query = '', onItems, onState }) {
    if (query) {
      const esc = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      TOPICS.__q = { label: query, hn: [query], dev: [query.toLowerCase().replace(/[^a-z0-9]/g, '') || 'programming'], kw: new RegExp(esc.split(/\s+/).join('|'), 'i') };
      topic = '__q';
    }
    const order = source === 'all' ? ['rss', 'hn', 'dev'] : [source];
    const cursor = { hn: 0, dev: 0, rss: 0 }; const dead = {}; const fails = {};
    const seen = new Set(); let busy = false, rot = 0, total = 0, stopped = false;

    async function more() {
      if (busy || stopped) return; busy = true; onState('loading');
      let got = [];
      for (let attempt = 0; attempt < order.length * 2 && got.length < 6; attempt++) {
        const live = order.filter(s => !dead[s]); if (!live.length) break;
        const s = live[rot++ % live.length];
        try {
          const items = await SOURCES[s](topic, cursor[s]++);
          if (items === null) { dead[s] = true; continue; }
          fails[s] = 0;
          for (const it of items) { const k = (it.url || it.title).toLowerCase(); if (!seen.has(k) && it.title) { seen.add(k); got.push(it); } }
        } catch (e) { fails[s] = (fails[s] || 0) + 1; if (fails[s] >= 3) dead[s] = true; }
      }
      busy = false; if (stopped) return;
      if (got.length) { total += got.length; onItems(got); onState('idle'); }
      else onState(total ? 'end' : 'error');
    }
    return { more, stop() { stopped = true; } };
  }

  function itemHTML(it) {
    const [tag, col] = SRC_STYLE[it.src]; const e = MD.esc;
    const saved = Store.isLinkSaved(it.url);
    return `<article class="card feed-item">
      <div class="feed-src" style="background:${col}">${tag}</div>
      <div>
        <a href="${e(it.url)}" target="_blank" rel="noopener"><h3>${e(it.title)}</h3></a>
        ${it.excerpt ? `<p>${e(it.excerpt)}</p>` : ''}
        <div class="meta">${it.meta.map(m => `<span>${e(String(m))}</span>`).join('<span>·</span>')}
          ${it.discuss && it.discuss !== it.url ? `<span>·</span><a href="${e(it.discuss)}" target="_blank" rel="noopener" class="muted">discuss</a>` : ''}
          <span>·</span><button class="linklike save-link" data-url="${e(it.url)}" data-title="${e(it.title)}" data-src="${it.src}" style="border:0;background:none;padding:0;color:var(--leaf);font-weight:600;font-size:12.5px">${saved ? 'Saved ✓' : 'Save'}</button>
        </div>
      </div>
    </article>`;
  }

  return { TOPICS, create, itemHTML, SRC_STYLE };
})();
