---
tldr: Dropbox's server and desktop code was millions of lines of dynamically typed Python, making it hard to understand, refactor and keep correct. They adopted **mypy**, gradually adding type annotations to over **4 million lines** — prioritising by value, enforcing types on new code, and making the checker fast enough (incremental mode, a daemon, and compiling mypy itself to C with **mypyc**) for daily use. A playbook for introducing static typing into a large existing codebase.
---

## The problem

Dynamic typing is great for getting started, but at Dropbox's scale:

- **Understanding code was slow:** "what does this function accept and return?" required reading callers and callees.
- **Refactoring was risky:** renaming or changing a function's contract could break distant code without warning until runtime.
- **Bugs slipped through:** `None` where a value was expected, wrong argument types, misspelled attributes.

Dropbox had early ties to mypy: its creator, Jukka Lehtosalo, worked with Dropbox, and Guido van Rossum (Python's creator) joined Dropbox in 2013 and championed it.

## Gradual typing

Python's type hints (PEP 484) are **optional**: unannotated code is treated as dynamically typed, so you can add types incrementally. Dropbox's journey:

```mermaid
flowchart LR
    A["Start: annotate core libraries<br/>and most-used modules"] --> B["Require annotations<br/>for new code"]
    B --> C["Track coverage per team/module"]
    C --> D["Make mypy fast:<br/>incremental cache → daemon → mypyc"]
    D --> E["Stricter settings over time<br/>(disallow untyped defs, etc.)"]
```

- **Start where it pays most:** shared libraries and widely imported modules first — their annotations improve checking for all callers.
- **Policy:** new code had to be annotated; linters and code review enforced it.
- **Coverage tracking:** dashboards showed annotation coverage, encouraging teams.
- **Tooling for annotation:** they used runtime type collection to suggest annotations (later open-source tools like MonkeyType follow the same idea).
- **Performance:** checking millions of lines must be fast enough to run constantly. Dropbox invested in mypy's **incremental mode** (caching results per module), a **mypy daemon** (keeping state in memory for sub-second rechecks), and **mypyc**, a compiler that turns type-annotated Python (mypy itself) into C extensions — making mypy roughly **4× faster**.

> [!TIP] Make the safe path fast
> A type checker that takes minutes won't be run. Investing in performance (incremental checks, daemons, compilation) is what made typing a daily habit instead of a CI afterthought.

## Results reported

Dropbox reported reaching over 4 million lines of type-checked Python, with engineers finding typed code easier to understand and refactor, catching bugs before production, and new engineers onboarding faster. They also noted the costs: learning curve, annotation effort, and occasional friction with dynamic patterns.

## Lessons for your systems

1. **Gradual adoption beats big-bang:** prioritise shared code, enforce on new code, track coverage.
2. **In Java you already have static types** — the analogous wins come from **nullability annotations** (JSpecify, NullAway/Error Prone), stricter compiler warnings, and ArchUnit rules.
3. **TypeScript migrations** for frontends follow exactly this playbook (`allowJs`, strict mode over time).
4. **Fast feedback loops:** incremental builds, build caches and IDE integration matter as much as the checker itself.
5. **Use types as documentation and refactoring safety** in large, long-lived codebases.

> [!INTERVIEW]
> - *How would you introduce static typing to a large dynamic codebase?* Gradual typing, prioritise shared modules, require types for new code, coverage metrics, fast tooling.
> - *Benefits of static types at scale?* Readability, safe refactoring, earlier bug detection, better tooling.
> - *Java equivalent concerns?* Null safety with annotations and static analysis.
