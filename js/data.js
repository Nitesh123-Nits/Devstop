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
    b('figma-sharding', 'figma', 'Scaling Postgres at Figma: vertical then horizontal sharding', 'How Figma’s databases team lived to tell the scale', 2024, 9, ['Postgres', 'Sharding']),
    b('netflix-hystrix', 'netflix', 'Hystrix: circuit breakers, bulkheads and fallbacks at Netflix', 'Introducing Hystrix for Resilience Engineering', 2012, 8, ['Resilience', 'Circuit Breaker', 'Bulkhead']),
    b('uber-h3', 'uber', 'H3: Uber’s hexagonal grid for geospatial indexing', 'H3: Uber’s Hexagonal Hierarchical Spatial Index', 2018, 8, ['Geospatial', 'Indexing', 'Marketplace']),
    b('discord-go-rust', 'discord', 'Why Discord moved a hot service from Go to Rust', 'Why Discord is switching from Go to Rust', 2020, 8, ['Rust', 'GC', 'Latency']),
    b('shopify-semian', 'shopify', 'Semian and resiliency engineering for flash sales', 'Building and Testing Resilient Ruby on Rails Applications', 2014, 8, ['Resilience', 'Circuit Breaker', 'Bulkhead']),
    b('stripe-ratelimiters', 'stripe', 'Four rate limiters that keep Stripe’s API up', 'Scaling your API with rate limiters', 2017, 8, ['Rate Limiting', 'Load Shedding', 'API Design']),
    b('cloudflare-quicksilver', 'cloudflare', 'Quicksilver: replicating config to every edge server in seconds', 'Introducing Quicksilver: Configuration Distribution at Internet Scale', 2020, 8, ['Replication', 'Config', 'KV Store']),
    b('meta-shardmanager', 'meta', 'Shard Manager: a generic platform for sharded services', 'Scaling services with Shard Manager', 2020, 8, ['Sharding', 'Platform', 'Load Balancing']),
    b('linkedin-samza', 'linkedin', 'Samza: stateful stream processing with local state', 'Apache Samza: LinkedIn’s Real-time Stream Processing Framework', 2013, 8, ['Stream Processing', 'Kafka', 'State']),
    b('slack-outage-2021', 'slack', 'Slack’s January 4, 2021 outage: when scaling met the network', 'Slack’s Outage on January 4th 2021', 2021, 8, ['Postmortem', 'Autoscaling', 'Networking']),
    b('airbnb-minerva', 'airbnb', 'Minerva: one consistent definition for every metric', 'How Airbnb Achieved Metric Consistency at Scale', 2021, 8, ['Data Platform', 'Metrics', 'Semantic Layer']),
    b('spotify-fleet', 'spotify', 'Fleet Management: changing thousands of repos automatically', 'Spotify’s Shift to a Fleet-First Mindset', 2023, 8, ['Platform Engineering', 'Automation', 'Dependencies']),
    b('dropbox-mypy', 'dropbox', 'Type-checking 4 million lines of Python', 'Our journey to type checking 4 million lines of Python', 2019, 8, ['Type Safety', 'Migration', 'DevEx']),
    b('google-maglev', 'google', 'Maglev: Google’s software network load balancer', 'Maglev: A Fast and Reliable Software Network Load Balancer', 2016, 9, ['Load Balancing', 'Consistent Hashing', 'Networking']),
    b('amazon-static-stability', 'amazon', 'Static stability: surviving failures without making changes', 'Static stability using Availability Zones', 2020, 8, ['Resilience', 'Availability Zones', 'Architecture']),
    b('figma-livegraph', 'figma', 'LiveGraph: real-time data fetching at Figma', 'LiveGraph: real-time data fetching at Figma', 2021, 8, ['Real-time', 'CDC', 'Subscriptions'])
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
    p('react', 'ReAct: Synergizing Reasoning and Acting in Language Models', 'Yao et al.', 2022, 'ICLR 2023', 9, ['AI', 'Agents']),
    p('chubby', 'The Chubby Lock Service for Loosely-Coupled Distributed Systems', 'Mike Burrows', 2006, 'OSDI', 10, ['Coordination', 'Consensus', 'Google']),
    p('dremel', 'Dremel: Interactive Analysis of Web-Scale Datasets', 'Melnik et al.', 2010, 'VLDB', 10, ['Analytics', 'Storage', 'Google']),
    p('crdt', 'Conflict-free Replicated Data Types', 'Shapiro, Preguiça, Baquero, Zawirski', 2011, 'SSS', 10, ['Consistency', 'Replication']),
    p('memcache-fb', 'Scaling Memcache at Facebook', 'Nishtala et al.', 2013, 'NSDI', 11, ['Caching', 'Consistency']),
    p('dataflow-model', 'The Dataflow Model', 'Akidau et al.', 2015, 'VLDB', 11, ['Streaming', 'Batch', 'Google']),
    p('zanzibar', 'Zanzibar: Google’s Consistent, Global Authorization System', 'Pang et al.', 2019, 'USENIX ATC', 10, ['Security', 'Consistency', 'Google']),
    p('metastable', 'Metastable Failures in Distributed Systems', 'Bronson, Aghayev, Charapko, Zhu', 2021, 'HotOS', 9, ['Reliability', 'Latency']),
    p('lora', 'LoRA: Low-Rank Adaptation of Large Language Models', 'Hu et al.', 2021, 'ICLR 2022', 9, ['AI', 'Fine-tuning']),
    p('dynamodb-2022', 'Amazon DynamoDB: A Scalable, Predictably Performant, Fully Managed NoSQL Database', 'Elhemali et al.', 2022, 'USENIX ATC', 11, ['Storage', 'NoSQL', 'Cloud']),
    p('instructgpt', 'Training Language Models to Follow Instructions with Human Feedback', 'Ouyang et al.', 2022, 'NeurIPS', 10, ['AI', 'LLMs', 'Alignment']),
    p('chain-of-thought', 'Chain-of-Thought Prompting Elicits Reasoning in Large Language Models', 'Wei et al.', 2022, 'NeurIPS', 8, ['AI', 'Prompting']),
    p('vllm', 'Efficient Memory Management for LLM Serving with PagedAttention (vLLM)', 'Kwon et al.', 2023, 'SOSP', 10, ['AI', 'LLM Serving'])
  ];

  // c(id, title, mins, tags) — concept primers that connect papers and posts
  const c = (id, title, blurb, mins, tags) => ({ id, title, blurb, mins, tags, kind: 'concept' });
  const concepts = [
    c('consistent-hashing', 'Consistent hashing', 'Spread keys over nodes so adding a node moves only a sliver of data.', 7, ['Partitioning', 'Load Balancing']),
    c('sharding', 'Partitioning & sharding', 'Choosing shard keys, hot spots, resharding and cross-shard queries.', 8, ['Partitioning', 'Sharding', 'Databases']),
    c('replication-consistency', 'Replication & consistency models', 'Leader/follower, multi-leader, leaderless — and what each read guarantee means.', 9, ['Replication', 'Consistency']),
    c('consensus', 'Consensus & leader election', 'Why majorities, terms and fencing tokens keep one leader in charge.', 8, ['Consensus', 'Coordination']),
    c('caching', 'Caching patterns', 'Cache-aside, write-through, invalidation, stampedes and TTL strategy.', 8, ['Caching', 'Latency']),
    c('storage-engines', 'Storage engines: B-trees vs LSM trees', 'How databases lay data on disk, and why it decides your write and read costs.', 8, ['Storage', 'Databases']),
    c('messaging', 'Queues, logs & backpressure', 'Kafka vs RabbitMQ, delivery semantics, ordering, consumer lag and DLQs.', 9, ['Kafka', 'Messaging', 'Streaming']),
    c('idempotency', 'Idempotency & exactly-once', 'Why exactly-once is an end-to-end property and how to build it.', 7, ['Idempotency', 'Payments', 'Kafka']),
    c('transactions-sagas', 'Distributed transactions: 2PC, sagas & outbox', 'Keeping data consistent across services without a global transaction.', 9, ['Microservices', 'Consistency', 'Transactions']),
    c('resilience', 'Resilience patterns', 'Timeouts, retries, circuit breakers, bulkheads, load shedding and fallbacks.', 8, ['Resilience', 'Reliability']),
    c('rate-limiting', 'Rate limiting algorithms', 'Token bucket, leaky bucket, fixed and sliding windows — and distributed limits.', 7, ['Rate Limiting', 'API Design']),
    c('load-balancing', 'Load balancing', 'L4 vs L7, algorithms, health checks, and global traffic management.', 7, ['Load Balancing', 'Networking']),
    c('observability', 'Observability: logs, metrics, traces', 'SLIs, RED/USE, cardinality, sampling and debugging in production.', 8, ['Observability', 'SRE']),
    c('llm-serving', 'LLM serving in production', 'Prefill vs decode, KV cache, batching, quantization, latency and cost.', 9, ['AI', 'LLM Serving']),
    c('rag-production', 'Production RAG & AI agents', 'Chunking, hybrid search, reranking, evals, guardrails and tool use.', 9, ['AI', 'RAG', 'Agents'])
  ];

  // g(id, title, blurb, mins, tags, step) — long-form staff-level playbooks
  const g = (id, title, blurb, mins, tags, step) => ({ id, title, blurb, mins, tags, step, kind: 'guide' });
  const guides = [
    g('api-design', 'The staff engineer’s API design playbook', 'Designing scalable, resilient, idempotent, concurrency-safe APIs — every decision in order, with a production checklist.', 22, ['API Design', 'Idempotency', 'Resilience'], 'Design'),
    g('api-versioning', 'API versioning & backward compatibility', 'Breaking changes, tolerant readers, expand–contract, URL vs header vs date versions, mobile apps, events and DB migrations.', 18, ['API Design', 'Versioning', 'Mobile'], 'Evolve'),
    g('api-security', 'API security playbook', 'OWASP API Top 10 in practice: OAuth2/OIDC, JWT validation, object-level authorization, input handling, abuse prevention, secrets.', 16, ['API Design', 'Security'], 'Protect'),
    g('api-scaling', 'Scaling an API layer, step by step', 'Capacity maths, stateless scaling, caching layers, async, concurrency models, protection, autoscaling and multi-region.', 15, ['API Design', 'Scaling', 'Performance'], 'Scale'),
    g('database-scaling', 'Database scaling: the interview ladder', 'Measure → indexes → pooling → scale up → cache → replicas → partitioning → archiving → domain split → CQRS → sharding.', 18, ['Databases', 'Scaling', 'Sharding'], 'Scale data'),
    g('scaling-0-to-100m', 'Scaling a system from 0 to 100 million users', 'Six stages from one server to multi-region cells — the trigger, the change and the trade-off at every step.', 17, ['Scaling', 'System Design', 'Architecture'], 'Grow')
  ];

  const paths = [
    { id: 'consensus', title: 'Consensus & Coordination', blurb: 'From logical clocks to globally consistent databases — the ideas behind every leader election, lock and replicated log you rely on.', steps: ['concept:consensus', 'paper:lamport-clocks', 'paper:cap', 'paper:paxos', 'paper:chubby', 'paper:zookeeper', 'paper:raft', 'paper:spanner', 'paper:crdt'] },
    { id: 'storage', title: 'Storage at Scale', blurb: 'How the industry learned to store petabytes: GFS to Bigtable, Dynamo to Cassandra, then what Discord, Uber and Figma did in production.', steps: ['paper:gfs', 'paper:bigtable', 'paper:dynamo', 'paper:cassandra', 'blog:discord-billions', 'blog:discord-trillions', 'blog:uber-schemaless', 'paper:aurora', 'paper:dynamodb-2022', 'blog:figma-sharding', 'concept:storage-engines'] },
    { id: 'streaming', title: 'Logs, Streams & Events', blurb: 'Why the append-only log became the backbone of modern data systems, and how batch turned into streaming.', steps: ['blog:linkedin-log', 'paper:kafka', 'blog:linkedin-kafka-scale', 'paper:mapreduce', 'paper:spark', 'paper:dataflow-model', 'blog:linkedin-samza', 'paper:dremel', 'blog:spotify-events'] },
    { id: 'microservices', title: 'Microservices & Architecture', blurb: 'Where to put logic, how to split a monolith, and how to make service calls safe to retry.', steps: ['paper:end-to-end', 'blog:shopify-monolith', 'blog:airbnb-soa', 'blog:uber-doma', 'blog:netflix-zuul2', 'blog:stripe-idempotency', 'blog:stripe-migrations', 'concept:transactions-sagas', 'blog:spotify-backstage', 'paper:zanzibar'] },
    { id: 'reliability', title: 'Reliability & Operations', blurb: 'Tail latency, tracing, retries, error budgets — and three outages that taught the industry humility.', steps: ['paper:tail-at-scale', 'paper:dapper', 'blog:amazon-retries', 'blog:google-sre-errorbudgets', 'blog:netflix-chaos', 'paper:borg', 'blog:cloudflare-outage-2019', 'blog:meta-outage-2021', 'paper:metastable', 'blog:amazon-static-stability', 'blog:slack-outage-2021'] },
    { id: 'ai', title: 'AI for Backend Engineers', blurb: 'The papers behind today’s LLM stack — transformers, scaling, alignment, prompting, retrieval, agents, fine-tuning and serving.', steps: ['paper:attention', 'paper:scaling-laws', 'paper:instructgpt', 'paper:chain-of-thought', 'paper:rag', 'paper:react', 'paper:lora', 'paper:vllm', 'concept:llm-serving', 'concept:rag-production'] },
    { id: 'caching', title: 'Caching & Read Scale', blurb: 'From cache-aside basics to Facebook-scale memcache, TAO and request coalescing.', steps: ['concept:caching', 'paper:memcache-fb', 'blog:meta-tao', 'blog:discord-trillions', 'concept:consistent-hashing', 'blog:google-maglev'] },
    { id: 'playbooks', title: 'API & Scaling Playbooks', blurb: 'Design, evolve, secure and scale APIs, then scale the database and the whole system — the staff-level playbooks in order.', steps: ['guide:api-design', 'concept:idempotency', 'guide:api-versioning', 'guide:api-security', 'guide:api-scaling', 'guide:database-scaling', 'guide:scaling-0-to-100m'] },
    { id: 'interview', title: 'System Design Interview Core', blurb: 'The minimum set of primers and reads to reason confidently in any HLD round.', steps: ['concept:consistent-hashing', 'concept:sharding', 'concept:replication-consistency', 'concept:caching', 'concept:messaging', 'concept:rate-limiting', 'concept:idempotency', 'concept:transactions-sagas', 'concept:resilience', 'paper:dynamo', 'blog:stripe-idempotency', 'blog:slack-realtime'] }
  ];

  const company = id => companies.find(c => c.id === id);
  const post = id => posts.find(x => x.id === id);
  const paper = id => papers.find(x => x.id === id);
  const concept = id => concepts.find(x => x.id === id);
  const guide = id => guides.find(x => x.id === id);
  const ref = s => { const [k, id] = s.split(':'); return k === 'paper' ? paper(id) : k === 'concept' ? concept(id) : k === 'guide' ? guide(id) : post(id); };
  const all = () => [...guides, ...concepts, ...papers, ...posts];
  return { companies, posts, papers, concepts, guides, paths, company, post, paper, concept, guide, ref, all };
})();
