---
tldr: Prompting a large language model with a few examples that include **step-by-step reasoning** before the answer dramatically improves performance on arithmetic, commonsense and symbolic reasoning tasks. This **chain-of-thought (CoT)** ability **emerges with scale** — it hurts small models and helps only models around 100B parameters and up. With PaLM 540B, eight CoT examples set a new state of the art on the GSM8K math benchmark. It is the conceptual ancestor of today's reasoning models.
---

## Why this paper exists

Scaling language models improved many tasks, but **multi-step reasoning** (math word problems, multi-hop logic) improved much less — models jumped straight to an answer and got it wrong. Two prior ideas existed: training models to generate natural-language rationales (expensive, needing labelled rationales) and few-shot prompting (cheap, but weak on reasoning). Wei et al. (Google Research) combined them: put **rationales inside the few-shot examples**.

## The method

Standard few-shot prompt:

```
Q: Roger has 5 tennis balls. He buys 2 more cans of 3 balls each. How many does he have?
A: The answer is 11.
Q: <new question>
A:
```

Chain-of-thought prompt — the exemplar answer shows the reasoning:

```
Q: Roger has 5 tennis balls. He buys 2 more cans of 3 balls each. How many does he have?
A: Roger started with 5 balls. 2 cans of 3 balls each is 6 balls. 5 + 6 = 11. The answer is 11.
Q: <new question>
A:
```

The model imitates the pattern: it writes intermediate steps, then the final answer. No fine-tuning — just about eight hand-written exemplars per task family.

```mermaid
flowchart LR
    P["Few-shot exemplars<br/>with reasoning steps"] --> M["Large LM"]
    Q["New question"] --> M
    M --> R["Generated reasoning steps"] --> A["Final answer"]
```

## Why it helps (as argued in the paper)

1. **Decomposition:** a multi-step problem becomes a sequence of easier steps, and the model allocates more computation (more tokens) to harder problems.
2. **Interpretability:** you can see where reasoning went wrong (though the chain isn't guaranteed to reflect the model's actual computation).
3. **Generality:** applies to any task humans can solve by reasoning in language.
4. **Cheap:** only prompting, no training.

## Results reported

- **Arithmetic:** on **GSM8K**, PaLM 540B with CoT reached about **57%** solve rate (up from ~18% with standard prompting), surpassing a fine-tuned GPT-3 with a verifier. Large gains also on SVAMP and MAWPS.
- **Commonsense:** improvements on StrategyQA, Date Understanding and Sports Understanding.
- **Symbolic reasoning:** e.g. last-letter concatenation and coin-flip tracking, including **length generalisation** to longer inputs than in the exemplars.
- **Emergence with scale:** CoT gave little or negative benefit for models below roughly 10B parameters (they produced fluent but illogical chains), and large benefits around 100B+ parameters.
- **Ablations:** just outputting an equation, or spending tokens on dots ("variable compute only"), didn't match CoT — the natural-language reasoning mattered. Putting the reasoning *after* the answer didn't help either.
- **Robustness:** different annotators and exemplar sets all improved results, though with variance.

> [!TIP] Tokens are thinking time
> A model computes a fixed amount per token. Letting it write intermediate steps gives it more computation for harder problems — the same principle behind today's reasoning models that "think" before answering.

## Follow-ups

- **Zero-shot CoT** (Kojima et al., 2022): simply adding "Let's think step by step" helps.
- **Self-consistency** (Wang et al., 2022): sample many reasoning chains and take the majority answer — large further gains.
- **Tree of Thoughts**, **least-to-most prompting**, and **program-aided** reasoning (write code, then run it).
- **Reasoning models** (trained with reinforcement learning to produce long chains of thought before answering) turned CoT from a prompting trick into a training objective.

## In your stack

- **Use reasoning for hard tasks, not easy ones:** classification and extraction rarely need CoT; multi-step planning, analysis and debugging benefit. Reasoning costs latency and tokens.
- **Separate reasoning from output:** ask for reasoning in one field and a structured answer (JSON) in another, and parse only the answer; or use a model's built-in thinking mode.
- **Self-consistency for critical offline jobs:** multiple samples + voting when accuracy matters more than cost.
- **Don't trust the chain as proof:** validate final answers with tools, tests or rules (e.g. run the SQL, check the arithmetic in code).

> [!INTERVIEW]
> - *What is chain-of-thought prompting?* Few-shot exemplars containing intermediate reasoning, so the model generates steps before the answer.
> - *Why does it only work for large models?* Smaller models produce fluent but incorrect reasoning; the ability emerges with scale.
> - *What's self-consistency?* Sample several chains, take the majority final answer.
> - *Trade-offs in production?* Better accuracy on complex tasks vs more tokens, latency and cost.

## Key takeaways

1. Showing reasoning in examples unlocks multi-step reasoning in large models.
2. It's prompting only — no training required.
3. The benefit emerges with scale.
4. More generated tokens means more computation for harder problems.
5. Verify answers; reasoning text isn't a guarantee of correctness.
