---
tldr: On 2 July 2019 a single new rule in Cloudflare's Web Application Firewall contained a regular expression that caused **catastrophic backtracking**, driving CPU to 100% on every machine handling HTTP traffic worldwide. Because WAF rules were deployed **globally within seconds** for fast threat response, the bad rule hit everything at once, causing about 27 minutes of errors. The fixes: staged rollouts for rules too, CPU protections, and moving to a regex engine with linear-time guarantees.
---

## What happened

Cloudflare's WAF protects customer sites using managed rules, many written as regular expressions. The team deployed a new rule meant to improve detection of inline JavaScript attacks. It was rolled out in "simulate" (log-only) mode — but even in simulate mode the expression was evaluated.

Within minutes, CPU on machines handling HTTP/HTTPS traffic across the global network spiked to **100%**. Proxies started returning **502 errors**. Traffic dropped by about **82%** at the worst point. Engineers identified the WAF as the cause and used a **global kill switch** to disable the WAF managed rules, restoring service — about **27 minutes** of impact.

## The root cause: catastrophic backtracking

The problematic part of the expression contained a pattern like `.*(?:.*=.*)` — nested, overlapping `.*` quantifiers. In a **backtracking** regex engine (like PCRE, which their WAF used), when a match fails, the engine tries every possible way of splitting the input among the quantifiers. With overlapping `.*`, the number of possibilities grows explosively with input length — **super-linear (polynomial or exponential) time**. On a modest-length string, evaluation can take seconds of CPU instead of microseconds.

```mermaid
flowchart LR
    R["Regex with nested .* .*"] --> B["Backtracking engine tries<br/>every split of the input"]
    B --> E["Work explodes with input length"]
    E --> CPU["CPU 100% on every edge server"]
    CPU --> ERR["502s globally"]
```

## Why it spread everywhere

WAF rule updates used a deployment path designed for **speed**: new rules reached the entire network in seconds, because responding to a new attack quickly is a core product promise. Code deployments went through staged rollouts, but **rule/config deployments did not**. So a rule change — effectively code — bypassed the safety process.

> [!TIP] Config is code
> Rules, feature flags and configuration can break production just like code. If a change can take down your service, it needs testing, staged rollout and fast rollback — however small it looks.

## Contributing factors called out

- A protection that would have limited excessive CPU use by the WAF had been accidentally removed during a refactor weeks earlier.
- The regex engine had no complexity guarantees.
- The test suite didn't measure CPU consumption of rules.
- Engineers had trouble accessing internal tools during the outage, because those tools sat behind Cloudflare's own affected services — slowing the response.
- The global kill switch existed but needed people to reach it.

## The fixes announced

- Switch the WAF to a regex engine with **linear-time** guarantees (such as **RE2** or Rust's regex crate), which don't backtrack.
- **Staged rollouts** for WAF rules, like code deployments, with the ability to roll back quickly; keep an emergency path for genuine threats.
- Reinstate and test **CPU protections** for rule evaluation.
- Add **performance profiling** of all rules to the test suite.
- Ensure emergency access to internal systems doesn't depend on the impacted network.

## Lessons for your systems

1. **Beware user-controlled input + backtracking regex** (ReDoS). In Java, `java.util.regex` is backtracking: avoid nested quantifiers like `(a+)+` or `.*.*`, use possessive quantifiers or atomic groups, cap input length, or use RE2/J for untrusted patterns.
2. **Roll out config progressively** — feature flags, rules, routing changes — with canaries and automatic rollback.
3. **Kill switches** must be reachable and practised.
4. **Out-of-band access** for responders: don't make your incident tooling depend on the thing that's down.
5. **Blameless, detailed postmortems** like this one build customer trust.

> [!INTERVIEW]
> - *What is ReDoS?* Denial of service via regex patterns with super-linear backtracking on crafted input.
> - *How should configuration changes be deployed?* Like code: review, test, staged rollout, monitoring, rollback.
> - *Linear-time regex engines?* RE2/RE2J and Rust regex use automata without backtracking (at the cost of features like backreferences).
