# Twiggy Genie --- Documentation Pack

1.  `01_PROJECT_PLAN.md` --- project direction, Phase 1 scope,
    competition contract and definition of done.
2.  `02_TECH_STACK.md` --- frozen stack, architecture, voice provider
    abstraction and engineering decisions.
3.  `03_REPOSITORY_RESEARCH.md` --- repository review, implementation
    patterns and licensing cautions.
4.  `04_FALLBACKS_AND_PITFALLS.md` --- risks, mitigation and fallback
    paths, including voice.
5.  `05_GOALS_AND_ASSUMPTIONS.md` --- goals, non-goals, product rules
    and voice assumptions.
6.  `06_TIMELINE.md` --- day-by-day sprint plan and priority ladder.
7.  `07_USER_WALKTHROUGH.md` --- complete text, voice and external MCP
    user journey.
8.  `08_VOICE_AGENT_PLAN.md` --- dedicated voice UX, architecture,
    fallback and acceptance criteria.

9.  `09_DATASET.md` --- audited dataset facts, gaps, diet mapping and the
    eight prompt injections.
10. `10_SMART_SAVINGS.md` --- savings vision, pricing modes, money rules
    and reuse decisions.

AI provider documents (added 22 December 2026):

11. `AI_PROVIDER_ARCHITECTURE.md` --- provider responsibilities,
    verified model IDs/regions, AI router, interfaces, authentication.
12. `AI_FAILOVER_STRATEGY.md` --- error classification,
    one fallback, idempotent tool execution, voice failure policy and the
    proof-of-concept test plan with pass/fail criteria.
13. `VOICE_PROVIDER_COMPARISON.md` --- Sarvam vs Nova Sonic vs Groq
    Whisper; the Phase 1 voice pipeline.
14. `PROVIDER_COST_MODEL.md` --- verified prices, credit assumptions,
    per-order estimates and cost controls.
15. `TECHNICAL_DECISIONS.md` --- decision log and open questions.
17. `PROJECT_MAP.md` --- how the parts connect, and where to look first.
16. `11_ARCHITECTURE_REVIEW.md` --- assessment of 23 December:
    measurements, failure matrix, security, performance, open questions.

Repository root: `README.md` --- setup, commands and status;
`CLAUDE.md` --- working rules for Claude Code.

**Central strategy:** text ordering and MCP come first; voice follows
once they work (TD-27). Advanced food intelligence and Smart
Savings remain in the product vision but must not delay core ordering.

**AI providers (proposed, pending proof of concept):** Amazon Bedrock
Nova for reasoning and tool use, Groq `openai/gpt-oss-120b` as an
emergency text fallback, and Sarvam AI for Indian-language speech input
and output. All of them sit behind small adapters over one agent and
one commerce system; none of them changes the competition contract.
