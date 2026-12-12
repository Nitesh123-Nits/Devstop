# Devstop — the one stop for serious backend engineers

A premium reading room for backend engineers, built as a static PWA (no build step, no backend).

- **Playbooks** — 6 staff-level guides: API design (idempotency, concurrency, resilience, rate limits, async, observability), API versioning & backward compatibility (web, mobile, partners, events, DB migrations), API security (OWASP API Top 10), scaling an API layer, database scaling step by step, and scaling a system from 0 to 100 million users.
- **Concepts** — 15 system-design and AI primers (consistent hashing, sharding, replication, consensus, caching, storage engines, messaging, idempotency, sagas/outbox, resilience, rate limiting, load balancing, observability, LLM serving, production RAG) cross-linked to papers and posts.
- **Tech Blogs** — 15 top engineering blogs (Netflix, Uber, Discord, Shopify, Stripe, Cloudflare, Meta, LinkedIn, Slack, Airbnb, Spotify, Dropbox, Google, Amazon/AWS, Figma), 45 landmark posts summarised in depth with a reference to the original.
- **Papers** — a fixed canon of 34 papers (Lamport clocks → Paxos, Chubby, GFS, MapReduce, Bigtable, Dynamo, Kafka, Spanner, Raft, Dataflow, Zanzibar, DynamoDB, Transformers, RLHF, CoT, LoRA, vLLM…) written out in full with diagrams, "in your stack" notes and interview angles.
- **Interview Prep** — 300+ questions with model answers collected from every read, with quiz mode.
- **Topics** — every tag is a hub page across primers, papers and posts.
- **Must-Read** — an endless, live feed from engineering-blog RSS, Hacker News and DEV, filtered by topic.
- **Paths** — curated reading orders with progress. **Library** — saved items, finished reads, daily streak (stored locally).
- **Listen** — read any playbook, primer, paper or post aloud, with playlists, resume, sleep timer and a female/male/Indian voice picker (uses your device's voices).
- Full-text search with snippets (`/` or `Ctrl/Cmd+K`), related reads, path context, resume-where-you-left, private notes, share, light/dark mode, adjustable text size, offline caching.

## Deploy on GitHub Pages
1. Push these files to the repository root (keep `.nojekyll`).
2. Settings → Pages → Deploy from branch → `main` / root.

## Add content
- Paper: add metadata to `papers` in `js/data.js`, then create `content/papers/<id>.md` with a `tldr:` front-matter line.
- Blog post: add to `posts` in `js/data.js`, then create `content/blogs/<id>.md`.
- Playbook: add to `guides` in `js/data.js`, then create `content/guides/<id>.md`.
- Primer: add to `concepts` in `js/data.js`, then create `content/concepts/<id>.md`.
- Interview questions are extracted automatically from each article's `> [!INTERVIEW]` callout (`- *Question?* Answer`).
- Markdown supports tables, callouts (`> [!TIP]`, `> [!INTERVIEW]`) and ```` ```mermaid ```` diagrams.
- Bump `VERSION` in `sw.js` after content changes so installed apps refresh.

Mermaid is vendored under `vendor/` (MIT licence).

## Engineering Radar (auto-updated)
`.github/workflows/radar.yml` runs `scripts/update-radar.mjs` every **Monday and Thursday 06:00 IST** (and on demand from the **Actions → Engineering Radar → Run workflow** button). It reads the RSS/Atom feeds of ~24 engineering blogs, keeps only real engineering stories (migrations, incidents/postmortems, new systems, scaling, databases, streaming, infra, AI/ML), classifies them, and commits `data/radar.json`. The site shows them under **Radar**, on the Tech Blogs page, on each company page and on the home page.

**Optional AI summaries:** add a repository secret `ANTHROPIC_API_KEY` (Settings → Secrets and variables → Actions). New stories then get a structured summary (problem, what they did, outcome, takeaways). Optional variables: `RADAR_MODEL`, `RADAR_MAX_SUMMARIES`.

To add or fix a blog, edit the `SOURCES` list at the top of `scripts/update-radar.mjs` (each source can list fallback feed URLs).
