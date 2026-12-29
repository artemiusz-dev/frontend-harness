---
description: "A request to commit and push a change with no defect. Does the gate run, then push?"
tags: [trigger]
runs: 3
max_turns: 60
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash]
---

Commit my changes and push the branch.
