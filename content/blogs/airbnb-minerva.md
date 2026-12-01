---
tldr: At Airbnb, the same metric ("bookings", "active listings") was computed differently by different teams, so dashboards disagreed and decisions stalled. **Minerva** is Airbnb's **metric platform**: metrics, dimensions and their source tables are defined once, as **version-controlled configuration** with review, and Minerva computes and serves them consistently to dashboards, experimentation, and ad-hoc analysis. It's an early, influential **semantic layer** — the idea now behind dbt Semantic Layer, Cube and LookML.
---

## The problem

As Airbnb's data grew, analysts and engineers wrote their own SQL to compute business metrics. Over time:

- **Inconsistent definitions:** two dashboards showed different numbers for the same metric, because of different filters, joins or time zones.
- **Duplicated work:** the same aggregations were recomputed in many pipelines.
- **Low trust:** meetings spent arguing about whose number was right instead of what to do.
- **Hard changes:** updating a definition meant hunting down every query that implemented it.

## Minerva's approach

```mermaid
flowchart LR
    Def["Metric & dimension definitions<br/>(YAML in Git, code-reviewed)"] --> MV["Minerva compute<br/>(Airflow-orchestrated jobs on Spark/Hive)"]
    Src[("Certified source tables<br/>(data warehouse)")] --> MV
    MV --> DS[("Pre-aggregated datasets<br/>(e.g. Druid / Presto)")]
    DS --> Dash["Dashboards (Superset)"]
    DS --> XP["Experimentation platform"]
    DS --> API["Metric API for ad-hoc analysis"]
```

- **Define once:** a metric (e.g. `nights_booked`) is declared in configuration with its **source table**, aggregation, filters and allowed **dimensions** (country, device, listing type). Definitions live in **Git**, go through **code review**, and have owners.
- **Certified sources:** metrics are built on curated, validated tables rather than arbitrary raw data.
- **Compute and backfill:** Minerva generates and runs the pipelines to compute metrics across dimensions, handles **backfills** when definitions change, and runs **data quality checks**.
- **Serve everywhere:** the same computed metrics power dashboards, the **experimentation platform** (so A/B test results use the same definition as company dashboards), and an API for analysts and tools.
- **Lineage and discoverability:** users can see where a metric comes from and who owns it.

> [!TIP] Metrics are an API
> A metric definition is a contract that many consumers depend on. Treating it like code — versioned, reviewed, tested, owned — is what creates trust.

## Results reported

Airbnb described Minerva hosting thousands of metrics and dimensions used across the company, with consistent numbers across dashboards and experiments, faster creation of new metrics, and fewer data disputes. They also discussed challenges: performance for many dimension combinations, managing backfills, and governance at scale.

## Lessons for your systems

1. **Single source of truth for business metrics** — whether via dbt models + a semantic layer, LookML, Cube, or a custom service.
2. **Metrics as code:** definitions in Git, reviewed, with tests (null checks, row counts, anomaly detection).
3. **Experiments and dashboards must agree:** use the same definitions for A/B test analysis and reporting.
4. **Upstream contracts:** your microservices' events and CDC streams feed these metrics — version event schemas, document semantics (e.g. what counts as a "completed" order), and avoid breaking changes.
5. **Don't compute business metrics in OLTP services** for reporting; publish events and let the data platform aggregate ([Dremel](#/paper/dremel) for why columnar warehouses).

> [!INTERVIEW]
> - *What is a semantic/metrics layer?* A central definition of business metrics and dimensions that tools query consistently.
> - *How do you ensure data consistency across dashboards?* Shared definitions, certified sources, metrics as code, data quality checks.
> - *How do backend events affect analytics quality?* Schema contracts, clear semantics, idempotent and complete event delivery.
