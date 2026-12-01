# Distilled — engineering, distilled

A premium reading room for backend engineers, built as a static PWA (no build step, no backend).

- **Tech Blogs** — 15 top engineering blogs (Netflix, Uber, Discord, Shopify, Stripe, Cloudflare, Meta, LinkedIn, Slack, Airbnb, Spotify, Dropbox, Google, Amazon/AWS, Figma), 30 landmark posts summarised in depth with a reference to the original.
- **Papers** — a fixed canon of 22 papers (Lamport clocks → Paxos, GFS, MapReduce, Bigtable, Dynamo, Kafka, Spanner, Raft, Borg, Aurora, Transformers, RAG, ReAct…) written out in full with diagrams, "in your stack" notes and interview angles.
- **Must-Read** — an endless, live feed from engineering-blog RSS, Hacker News and DEV, filtered by topic.
- **Paths** — curated reading orders with progress. **Library** — saved items, finished reads, daily streak (stored locally).
- Search (`/` or `Ctrl/Cmd+K`), light/dark mode, adjustable text size, offline caching.

## Deploy on GitHub Pages
1. Push these files to the repository root (keep `.nojekyll`).
2. Settings → Pages → Deploy from branch → `main` / root.

## Add content
- Paper: add metadata to `papers` in `js/data.js`, then create `content/papers/<id>.md` with a `tldr:` front-matter line.
- Blog post: add to `posts` in `js/data.js`, then create `content/blogs/<id>.md`.
- Markdown supports tables, callouts (`> [!TIP]`, `> [!INTERVIEW]`) and ```` ```mermaid ```` diagrams.
- Bump `VERSION` in `sw.js` after content changes so installed apps refresh.

Mermaid is vendored under `vendor/` (MIT licence).
