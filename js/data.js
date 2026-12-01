/* Catalogue metadata. Article bodies live in content/papers/*.md and content/blogs/*.md */
window.DATA = (function () {
  const companies = [
    { id: 'netflix', name: 'Netflix', color: '#C9141E', blog: 'https://netflixtechblog.com', tagline: 'Resilience, streaming and chaos engineering at global scale' },
    { id: 'uber', name: 'Uber', color: '#1F1F1F', blog: 'https://www.uber.com/blog/engineering/', tagline: 'Real-time marketplaces, datastores and microservice sprawl' },
    { id: 'discord', name: 'Discord', color: '#5865F2', blog: 'https://discord.com/category/engineering', tagline: 'Messaging storage at trillions-of-rows scale' },
    { id: 'shopify', name: 'Shopify', color: '#4F7A34', blog: 'https://shopify.engineering', tagline: 'Modular monoliths and flash-sale scale' },
    { id: 'stripe', name: 'Stripe', color: '#635BFF', blog: 'https://stripe.com/blog/engineering', tagline: 'API design, payments correctness and safe migrations' },
    { id: 'cloudflare', name: 'Cloudflare', color: '#E8731A', blog: 'https://blog.cloudflare.com', tagline: 'Edge networking, proxies and honest postmortems' },
    { id: 'meta', name: 'Meta', color: '#0866FF', blog: 'https://engineering.fb.com', tagline: 'Social-graph storage and planet-scale infrastructure' },
    { id: 'linkedin', name: 'LinkedIn', color: '#0A66C2', blog: 'https://engineering.linkedin.com/blog', tagline: 'The birthplace of Kafka and log-centric data' },
    { id: 'slack', name: 'Slack', color: '#4A154B', blog: 'https://slack.engineering', tagline: 'Real-time messaging and sharded MySQL' },
    { id: 'airbnb', name: 'Airbnb', color: '#E0284F', blog: 'https://medium.com/airbnb-engineering', tagline: 'Payments correctness and the move to services' },
    { id: 'spotify', name: 'Spotify', color: '#1AA34A', blog: 'https://engineering.atspotify.com', tagline: 'Event delivery pipelines and developer platforms' },
    { id: 'dropbox', name: 'Dropbox', color: '#0061FE', blog: 'https://dropbox.tech', tagline: 'Sync engines and exabyte-scale storage' },
    { id: 'google', name: 'Google', color: '#3B78E7', blog: 'https://research.google/blog/', tagline: 'Monorepos, SRE and the origins of modern infra' },
    { id: 'amazon', name: 'Amazon / AWS', color: '#D9820B', blog: 'https://aws.amazon.com/builders-library/', tagline: 'Eventual consistency and the Builders’ Library' },
    { id: 'figma', name: 'Figma', color: '#8A4DE8', blog: 'https://www.figma.com/blog/engineering/', tagline: 'Multiplayer editing and scaling Postgres' }
  ];

  // b(id, company, title, originalTitle, year, mins, tags)
  const b = (id, company, title, original, year, mins, tags) => ({ id, company, title, original, year, mins, tags, kind: 'blog' });
  const posts = [
    b('netflix-zuul2', 'netflix', 'Zuul 2: going asynchronous and non-blocking at the edge', 'Zuul 2: The Netflix Journey to Asynchronous, Non-Blocking Systems', 2016, 9, ['API Gateway', 'Netty', 'Concurrency']),
    b('netflix-chaos', 'netflix', 'The Simian Army and the birth of chaos engineering', 'The Netflix Simian Army', 2011, 8, ['Resilience', 'Chaos Engineering']),
    b('uber-schemaless', 'uber', 'Schemaless: Uber’s append-only datastore built on MySQL', 'Designing Schemaless, Uber Engineering’s Scalable Datastore Using MySQL', 2016, 9, ['Storage', 'Sharding', 'MySQL']),
    b('uber-doma', 'uber', 'Domain-Oriented Microservice Architecture (DOMA)', 'Introducing Domain-Oriented Microservice Architecture', 2020, 10, ['Microservices', 'Architecture', 'DDD']),
    b('discord-billions', 'discord', 'How Discord stored billions of messages in Cassandra', 'How Discord Stores Billions of Messages', 2017, 9, ['Cassandra', 'Data Modeling', 'NoSQL']),
    b('discord-trillions', 'discord', 'Trillions of messages: ScyllaDB and Rust data services', 'How Discord Stores Trillions of Messages', 2023, 10, ['ScyllaDB', 'Rust', 'Hot Partitions']),
    b('shopify-monolith', 'shopify', 'Deconstructing the monolith: the modular-monolith path', 'Deconstructing the Monolith: Designing Software that Maximizes Developer Productivity', 2019, 9, ['Modular Monolith', 'Architecture']),
    b('shopify-pods', 'shopify', 'Pods: isolating shops so one flash sale can’t sink the rest', 'A Pods Architecture To Allow Shopify To Scale', 2018, 8, ['Sharding', 'Isolation', 'Multi-tenancy']),
    b('stripe-idempotency', 'stripe', 'Idempotency keys: making APIs safe to retry', 'Designing robust and predictable APIs with idempotency', 2017, 9, ['API Design', 'Idempotency', 'Payments']),
    b('stripe-migrations', 'stripe', 'Online migrations at scale with dual writes', 'Online migrations at scale', 2017, 8, ['Migrations', 'Data', 'Zero Downtime']),
    b('cloudflare-pingora', 'cloudflare', 'Pingora: why Cloudflare replaced NGINX with its own Rust proxy', 'How we built Pingora, the proxy that connects Cloudflare to the Internet', 2022, 9, ['Proxy', 'Rust', 'Performance']),
    b('cloudflare-outage-2019', 'cloudflare', 'One regex, a global outage: the July 2019 postmortem', 'Details of the Cloudflare outage on July 2, 2019', 2019, 8, ['Postmortem', 'Deployments', 'Reliability']),
    b('meta-tao', 'meta', 'TAO: the read-optimised store behind the social graph', 'TAO: The power of the graph', 2013, 9, ['Graph', 'Caching', 'Geo-replication']),
    b('meta-outage-2021', 'meta', 'When BGP took Facebook off the internet (Oct 2021)', 'More details about the October 4 outage', 2021, 8, ['Postmortem', 'Networking', 'BGP']),
    b('linkedin-log', 'linkedin', 'The Log: the unifying abstraction of real-time data', 'The Log: What every software engineer should know about real-time data’s unifying abstraction', 2013, 12, ['Kafka', 'Event Sourcing', 'Streaming']),
    b('linkedin-kafka-scale', 'linkedin', 'Running Kafka at LinkedIn scale', 'Running Kafka At Scale', 2015, 8, ['Kafka', 'Operations']),
    b('slack-vitess', 'slack', 'Why Slack moved its MySQL fleet onto Vitess', 'Scaling Datastores at Slack with Vitess', 2020, 9, ['Vitess', 'Sharding', 'MySQL']),
    b('slack-realtime', 'slack', 'Real-time messaging: channel servers and gateways', 'Real-time Messaging', 2023, 8, ['WebSockets', 'Consistent Hashing', 'Pub/Sub']),
    b('airbnb-payments', 'airbnb', 'Avoiding double payments with an idempotency framework', 'Avoiding Double Payments in a Distributed Payments System', 2019, 9, ['Payments', 'Idempotency', 'Consistency']),
    b('airbnb-soa', 'airbnb', 'Leaving the monorail: Airbnb’s migration to services', 'Building Services at Airbnb', 2020, 8, ['SOA', 'Migration', 'Microservices']),
    b('spotify-events', 'spotify', 'Event delivery at Spotify: the road to the cloud', 'Spotify’s Event Delivery – The Road to the Cloud', 2016, 9, ['Event Pipelines', 'Pub/Sub', 'Kafka']),
    b('spotify-backstage', 'spotify', 'Backstage: taming microservice sprawl with a developer portal', 'What the heck is Backstage anyway?', 2020, 7, ['Platform Engineering', 'DevEx']),
    b('dropbox-nucleus', 'dropbox', 'Rewriting the sync engine: Nucleus in Rust', 'Rewriting the heart of our sync engine', 2020, 10, ['Rewrite', 'Testing', 'Rust']),
    b('dropbox-magicpocket', 'dropbox', 'Magic Pocket: leaving S3 for exabyte-scale in-house storage', 'Inside the Magic Pocket', 2016, 9, ['Storage', 'Erasure Coding']),
    b('google-monorepo', 'google', 'Why Google keeps billions of lines in one repository', 'Why Google Stores Billions of Lines of Code in a Single Repository', 2016, 8, ['Monorepo', 'Build Systems', 'DevEx']),
    b('google-sre-errorbudgets', 'google', 'SLOs and error budgets: how Google SRE embraces risk', 'Site Reliability Engineering: Embracing Risk / Service Level Objectives', 2016, 9, ['SRE', 'SLOs', 'Reliability']),
    b('amazon-eventual', 'amazon', 'Eventually Consistent — Werner Vogels’ classic', 'Eventually Consistent - Revisited', 2008, 8, ['Consistency', 'Replication']),
    b('amazon-retries', 'amazon', 'Timeouts, retries and backoff with jitter', 'Timeouts, retries, and backoff with jitter', 2019, 9, ['Resilience', 'Retries', 'Backoff']),
    b('figma-multiplayer', 'figma', 'How Figma’s multiplayer editing works', 'How Figma’s multiplayer technology works', 2019, 9, ['CRDT', 'Real-time', 'WebSockets']),
    b('figma-sharding', 'figma', 'Scaling Postgres at Figma: vertical then horizontal sharding', 'How Figma’s databases team lived to tell the scale', 2024, 9, ['Postgres', 'Sharding'])
  ];

  // p(id, title, authors, year, venue, mins, tags, era)
  const p = (id, title, authors, year, venue, mins, tags) => ({ id, title, authors, year, venue, mins, tags, kind: 'paper' });
  const papers = [
    p('lamport-clocks', 'Time, Clocks, and the Ordering of Events in a Distributed System', 'Leslie Lamport', 1978, 'Communications of the ACM', 11, ['Foundations', 'Ordering']),
    p('end-to-end', 'End-to-End Arguments in System Design', 'Saltzer, Reed, Clark', 1984, 'ACM TOCS', 9, ['Foundations', 'Architecture']),
    p('paxos', 'Paxos Made Simple', 'Leslie Lamport', 2001, 'ACM SIGACT News', 12, ['Consensus']),
    p('cap', 'Brewer’s Conjecture and the CAP Theorem', 'Seth Gilbert, Nancy Lynch', 2002, 'ACM SIGACT News', 10, ['Foundations', 'Consistency']),
    p('gfs', 'The Google File System', 'Ghemawat, Gobioff, Leung', 2003, 'SOSP', 12, ['Storage', 'Google']),
    p('mapreduce', 'MapReduce: Simplified Data Processing on Large Clusters', 'Jeffrey Dean, Sanjay Ghemawat', 2004, 'OSDI', 11, ['Batch', 'Google']),
    p('bigtable', 'Bigtable: A Distributed Storage System for Structured Data', 'Chang et al.', 2006, 'OSDI', 12, ['Storage', 'NoSQL', 'Google']),
    p('dynamo', 'Dynamo: Amazon’s Highly Available Key-value Store', 'DeCandia et al.', 2007, 'SOSP', 13, ['Storage', 'NoSQL', 'Availability']),
    p('cassandra', 'Cassandra: A Decentralized Structured Storage System', 'Avinash Lakshman, Prashant Malik', 2009, 'LADIS', 10, ['Storage', 'NoSQL']),
    p('zookeeper', 'ZooKeeper: Wait-free Coordination for Internet-scale Systems', 'Hunt, Konar, Junqueira, Reed', 2010, 'USENIX ATC', 11, ['Coordination', 'Consensus']),
    p('dapper', 'Dapper: a Large-Scale Distributed Systems Tracing Infrastructure', 'Sigelman et al.', 2010, 'Google Technical Report', 10, ['Observability', 'Google']),
    p('kafka', 'Kafka: a Distributed Messaging System for Log Processing', 'Kreps, Narkhede, Rao', 2011, 'NetDB', 11, ['Streaming', 'Messaging']),
    p('spark', 'Resilient Distributed Datasets (Spark)', 'Zaharia et al.', 2012, 'NSDI', 11, ['Batch', 'Streaming']),
    p('spanner', 'Spanner: Google’s Globally-Distributed Database', 'Corbett et al.', 2012, 'OSDI', 13, ['Storage', 'Consistency', 'Google']),
    p('tail-at-scale', 'The Tail at Scale', 'Jeffrey Dean, Luiz André Barroso', 2013, 'Communications of the ACM', 9, ['Latency', 'Reliability']),
    p('raft', 'In Search of an Understandable Consensus Algorithm (Raft)', 'Diego Ongaro, John Ousterhout', 2014, 'USENIX ATC', 12, ['Consensus']),
    p('borg', 'Large-scale Cluster Management at Google with Borg', 'Verma et al.', 2015, 'EuroSys', 11, ['Orchestration', 'Google']),
    p('aurora', 'Amazon Aurora: Design Considerations for High Throughput Cloud-Native Relational Databases', 'Verbitski et al.', 2017, 'SIGMOD', 11, ['Storage', 'Databases', 'Cloud']),
    p('attention', 'Attention Is All You Need', 'Vaswani et al.', 2017, 'NeurIPS', 12, ['AI', 'Transformers']),
    p('scaling-laws', 'Scaling Laws for Neural Language Models', 'Kaplan et al.', 2020, 'arXiv (OpenAI)', 9, ['AI', 'LLMs']),
    p('rag', 'Retrieval-Augmented Generation for Knowledge-Intensive NLP', 'Lewis et al.', 2020, 'NeurIPS', 10, ['AI', 'RAG']),
    p('react', 'ReAct: Synergizing Reasoning and Acting in Language Models', 'Yao et al.', 2022, 'ICLR 2023', 9, ['AI', 'Agents'])
  ];

  const paths = [
    { id: 'consensus', title: 'Consensus & Coordination', blurb: 'From logical clocks to globally consistent databases — the ideas behind every leader election, lock and replicated log you rely on.', steps: ['paper:lamport-clocks', 'paper:cap', 'paper:paxos', 'paper:zookeeper', 'paper:raft', 'paper:spanner'] },
    { id: 'storage', title: 'Storage at Scale', blurb: 'How the industry learned to store petabytes: GFS to Bigtable, Dynamo to Cassandra, then what Discord, Uber and Figma did in production.', steps: ['paper:gfs', 'paper:bigtable', 'paper:dynamo', 'paper:cassandra', 'blog:discord-billions', 'blog:discord-trillions', 'blog:uber-schemaless', 'paper:aurora', 'blog:figma-sharding'] },
    { id: 'streaming', title: 'Logs, Streams & Events', blurb: 'Why the append-only log became the backbone of modern data systems, and how batch turned into streaming.', steps: ['blog:linkedin-log', 'paper:kafka', 'blog:linkedin-kafka-scale', 'paper:mapreduce', 'paper:spark', 'blog:spotify-events'] },
    { id: 'microservices', title: 'Microservices & Architecture', blurb: 'Where to put logic, how to split a monolith, and how to make service calls safe to retry.', steps: ['paper:end-to-end', 'blog:shopify-monolith', 'blog:airbnb-soa', 'blog:uber-doma', 'blog:netflix-zuul2', 'blog:stripe-idempotency', 'blog:stripe-migrations', 'blog:spotify-backstage'] },
    { id: 'reliability', title: 'Reliability & Operations', blurb: 'Tail latency, tracing, retries, error budgets — and three outages that taught the industry humility.', steps: ['paper:tail-at-scale', 'paper:dapper', 'blog:amazon-retries', 'blog:google-sre-errorbudgets', 'blog:netflix-chaos', 'paper:borg', 'blog:cloudflare-outage-2019', 'blog:meta-outage-2021'] },
    { id: 'ai', title: 'AI for Backend Engineers', blurb: 'The four papers that explain today’s LLM stack: transformers, scaling, retrieval and agents.', steps: ['paper:attention', 'paper:scaling-laws', 'paper:rag', 'paper:react'] }
  ];

  const company = id => companies.find(c => c.id === id);
  const post = id => posts.find(x => x.id === id);
  const paper = id => papers.find(x => x.id === id);
  const ref = s => { const [k, id] = s.split(':'); return k === 'paper' ? paper(id) : post(id); };
  return { companies, posts, papers, paths, company, post, paper, ref };
})();
