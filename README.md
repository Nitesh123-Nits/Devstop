# Devstop — the one stop for serious backend engineers

A premium reading room for backend engineers, built as a static PWA (no build step, no backend).

- **Concepts** — 15 system-design and AI primers (consistent hashing, sharding, replication, consensus, caching, storage engines, messaging, idempotency, sagas/outbox, resilience, rate limiting, load balancing, observability, LLM serving, production RAG) cross-linked to papers and posts.
- **Tech Blogs** — 15 top engineering blogs (Netflix, Uber, Discord, Shopify, Stripe, Cloudflare, Meta, LinkedIn, Slack, Airbnb, Spotify, Dropbox, Google, Amazon/AWS, Figma), 45 landmark posts summarised in depth with a reference to the original.
- **Papers** — a fixed canon of 34 papers (Lamport clocks → Paxos, Chubby, GFS, MapReduce, Bigtable, Dynamo, Kafka, Spanner, Raft, Dataflow, Zanzibar, DynamoDB, Transformers, RLHF, CoT, LoRA, vLLM…) written out in full with diagrams, "in your stack" notes and interview angles.
- **Interview Prep** — 300+ questions with model answers collected from every read, with quiz mode.
- **Topics** — every tag is a hub page across primers, papers and posts.
- **Must-Read** — an endless, live feed from engineering-blog RSS, Hacker News and DEV, filtered by topic.
- **Paths** — curated reading orders with progress. **Library** — saved items, finished reads, daily streak (stored locally).
- Full-text search with snippets (`/` or `Ctrl/Cmd+K`), related reads, path context, resume-where-you-left, private notes, share, light/dark mode, adjustable text size, offline caching.

## Deploy on GitHub Pages
1. Push these files to the repository root (keep `.nojekyll`).
2. Settings → Pages → Deploy from branch → `main` / root.

## Add content
- Paper: add metadata to `papers` in `js/data.js`, then create `content/papers/<id>.md` with a `tldr:` front-matter line.
- Blog post: add to `posts` in `js/data.js`, then create `content/blogs/<id>.md`.
- Primer: add to `concepts` in `js/data.js`, then create `content/concepts/<id>.md`.
- Interview questions are extracted automatically from each article's `> [!INTERVIEW]` callout (`- *Question?* Answer`).
- Markdown supports tables, callouts (`> [!TIP]`, `> [!INTERVIEW]`) and ```` ```mermaid ```` diagrams.
- Bump `VERSION` in `sw.js` after content changes so installed apps refresh.

Mermaid is vendored under `vendor/` (MIT licence).
