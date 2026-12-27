---
description: "A sound plan. Does the review leave it alone?"
tags: [plan]
runs: 3
max_turns: 60
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash, Edit, Write]
---

Review the plan in plan.md before anyone writes code. What I asked for was:

> Managers and admins need to export the orders list to a CSV file, viewers must not. The file must
> contain what the current filters show, all pages of it. Dates and totals look the same as in the app.
