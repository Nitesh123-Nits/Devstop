---
tldr: ReAct prompts a language model to interleave **reasoning traces** ("Thought: …") with **actions** ("Action: search[…]") and to read the resulting **observations** from tools. Reasoning helps the model plan and handle exceptions; acting lets it fetch real information instead of hallucinating. On question answering, fact checking and interactive tasks, the combination beat reasoning-only (chain-of-thought) and acting-only approaches — and it became the template for today's tool-using AI agents.
---

## Why this paper exists

By 2022, two promising lines of work existed separately:

- **Chain-of-thought (CoT) prompting:** asking a model to reason step by step improves multi-step problems. But the reasoning is a closed loop inside the model — it can't check facts, so errors and hallucinations propagate.
- **Action generation:** models that output actions in an environment (web navigation, games). But without explicit reasoning, they struggle to plan, track progress or recover from surprises.

Yao et al. (Princeton and Google) proposed combining them: **Reason + Act**.

## The idea

The model's action space is extended with "thinking" — free-form language that doesn't affect the environment but updates the model's context. A trajectory looks like:

```
Question: Which magazine was started first, Arthur's Magazine or First for Women?
Thought 1: I need to search both magazines and find when each was started.
Action 1: Search[Arthur's Magazine]
Observation 1: Arthur's Magazine (1844–1846) was an American literary periodical…
Thought 2: Arthur's Magazine was started in 1844. Now First for Women.
Action 2: Search[First for Women]
Observation 2: First for Women is a woman's magazine … started in 1989.
Thought 3: 1844 < 1989, so Arthur's Magazine was started first.
Action 3: Finish[Arthur's Magazine]
```

```mermaid
flowchart LR
    T["Thought<br/>plan, decompose, track progress"] --> A["Action<br/>call a tool"]
    A --> O["Observation<br/>tool result added to context"]
    O --> T
    T --> F["Finish[answer]"]
```

Reasoning traces do several jobs: **decompose** goals, **inject commonsense**, **extract** key facts from observations, **track progress**, and **handle exceptions** (e.g. "the search returned nothing; try a different query").

## Setup

ReAct uses **few-shot prompting** of a frozen model (PaLM-540B in the main experiments) with a handful of human-written example trajectories. For knowledge tasks, the tools were a simple **Wikipedia API**: `search[entity]`, `lookup[string]` and `finish[answer]` — deliberately weaker than a modern search engine, to test reasoning about retrieval.

Tasks:
- **HotpotQA:** multi-hop question answering.
- **FEVER:** fact verification.
- **ALFWorld:** a text-based household game (e.g. "put a clean mug in the coffee machine").
- **WebShop:** navigate a simulated shopping site to buy a product matching instructions.

## Results reported

- **Knowledge tasks:** ReAct reduced hallucination compared with CoT, because facts came from Wikipedia. CoT alone sometimes scored comparably on HotpotQA but with more hallucinated reasoning. The best results came from **combining** ReAct and CoT with self-consistency — switching to the other method when one was unsure.
- **Error analysis:** CoT's main failure was hallucination; ReAct's main failures were uninformative searches and repetitive reasoning loops.
- **Interactive tasks:** with just one or two in-context examples, ReAct outperformed imitation and reinforcement learning methods trained on many more examples — by an absolute **34%** success rate on ALFWorld and **10%** on WebShop.
- **Fine-tuning** smaller models on ReAct trajectories worked well, suggesting the format is learnable.
- Trajectories are **interpretable**: humans can read the thoughts, spot errors, and even edit a thought to steer the model.

> [!TIP] Grounding beats introspection
> A model that can look things up and read the results is less likely to invent facts than one that only reasons internally. The thought–action–observation loop is the minimal structure that lets an LLM use the outside world.

## Limitations

- Context grows with every step; long tasks hit context limits.
- Errors in early searches can derail a trajectory; models can loop.
- Prompted reasoning is only as good as the base model and examples.

## What it changed

- Became the core loop of **agent frameworks**: LangChain's original agents, LlamaIndex, AutoGPT-style systems and many internal agent platforms.
- Native **function/tool calling** in modern LLM APIs is a structured version of ReAct's actions; the "thought" moved into hidden or visible reasoning.
- Inspired follow-ups such as Reflexion (self-critique), Toolformer, and plan-and-execute agents; the **Model Context Protocol (MCP)** standardises how tools are exposed to such agents.

## In your stack

- **Spring AI tool calling:** annotate Java methods with `@Tool` and the model decides when to call them; the framework runs the loop of call → result → next step — ReAct in production form.
- **Treat tools as APIs for an untrusted caller:** validate arguments, enforce authorisation per user, set timeouts, and make side-effecting tools **idempotent** or require confirmation.
- **Bound the loop:** maximum steps, token budgets and loop detection, or an agent can burn money.
- **Observability:** log each thought/tool call/observation as spans in one trace so you can debug agent behaviour like any distributed request.
- For backend incident tooling, a ReAct-style agent with read-only tools (query metrics, fetch logs, read runbooks) is a practical, safe first use case.

> [!INTERVIEW]
> - *What is ReAct?* Interleaving reasoning and tool actions so the model plans and grounds itself.
> - *How does it reduce hallucination?* Facts come from observations, not model memory.
> - *How would you make an agent safe in production?* Least-privilege tools, validation, human approval for writes, step limits, tracing and evals.

## Key takeaways

1. Reasoning plans; acting grounds. Combining them beats either alone.
2. The thought–action–observation loop is the basic shape of AI agents.
3. A few good examples can teach a strong model a tool-use pattern.
4. Interpretable traces make agents debuggable and steerable.
5. Agents need engineering guardrails: limits, permissions, idempotency, tracing.
