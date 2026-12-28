---
name: plan-review
description: Reviews an implementation plan before any code is written — a fresh-context agent checks it against the original request and the repository, defects the code proves are fixed in the plan, and a one-screen brief at the top tells the user what will change, what to decide and what is assumed. Use when the user asks to review, check, shorten or explain a plan ("is this plan right?", "review the plan", "the plan is too long to read"), and as the review step of `frontend-harness:plan-feature`. Takes an optional path to the plan.
---

# Plan review

The user knows the domain and will not read a long plan line by line. This skill leaves them one file with two parts: a **brief** they can judge in a minute, and the **details** an agent implements from. It writes no application code and does not approve the plan.

Running this skill is the request for its subagent. Reviewing the plan yourself does not replace it, least of all when you wrote the plan.

## Steps

1. **Find the plan.** The path in `$ARGUMENTS`; else the plan file Plan Mode names; else the plan last discussed in this conversation. If a plan exists only as a message, save it first: to the plan file in Plan Mode, else to `<paths.tempDir>/plans/<slug>.md` (`paths.tempDir` from `.claude/frontend-harness.json`, default `.claude/temp`). If there is more than one candidate, ask.
2. **Collect the request.** The user's own words, copied and not summarised: the first ask, the ticket text if there was one, and every later answer or correction. If the plan came from elsewhere and you don't have the request, ask the user for it in one question.
3. **Launch `frontend-harness:plan-reviewer`** with the request, the plan's path and any `paths.relatedRepos`. Leave out your reasoning, your doubts and how the plan came about: they would steer it to the conclusions you already have. If the agent can't be started, go through its checks yourself (`${CLAUDE_SKILL_DIR}/../../agents/plan-reviewer.md`) and open the brief with a line saying that the plan was not independently reviewed.
4. **Sort the findings.** Open the cited proof of every defect yourself.
   - **Proven and only one sensible fix** → change the plan's details.
   - **Proven, but the fix is a choice about behaviour, scope or data** → a decision for the user.
   - **Work nobody asked for** → take it out of the details and ask about it under Decide, unless the requested change can't work without it.
   - **Not proven** → drop it, or keep it as an unverified assumption.
   - **Never settle a decision silently**, even when the answer looks obvious. The plan keeps a working choice, and the brief shows it.
   - An unverified assumption you can check now with a read-only look: check it.
5. **Write the brief** at the top of the plan file (format below) and make the details agree with it: for every value, name or choice the review changed, search the whole file for the old one, including examples, assumptions and verification. A brief from an earlier run is replaced, not stacked.
6. **Hand it over.** Called from `plan-feature`, return to its next step. In Plan Mode, call `ExitPlanMode`, unless the user asked only for an opinion. Otherwise show the brief in your reply with the path of the file.

One pass is enough. Launch the agent again only if the fixes changed the approach, not merely a step.

## The brief

In the language the user writes in, headings included, about 25 lines at most. No file paths, function names or layers unless the user used them: say what a person will see change. Leave out a section that has nothing in it, except **Decide**.

```markdown
## Brief

**Goal as understood:** one or two sentences.

**What will change:** up to five bullets, and what stays untouched if someone might expect otherwise.

**Decide:** (approving the plan accepts these choices)
1. The question? In the plan: the choice. Otherwise: what would change.

**Assumed, not verified:** the assumption, and what breaks if it is wrong.

**Fixed in review:** what the draft had wrong, one line each.

---
```

- **Decide** has at most five entries, most expensive to reverse first. If there are more, put the rest under a `Smaller choices` heading in the details and say how many are there. With none, write "Nothing: the request settles everything the plan does."
- Confirmed assumptions stay out of the brief.
- If the plan needs an answer before it can be carried out at all, ask with `AskUserQuestion` instead of listing it.

## After the user answers

A changed decision or corrected assumption changes the details as well: find every step it touches, including tests and the verification section, then update the brief to match. Never leave the two parts disagreeing, since the implementing agent follows the details and the user approved the brief.
