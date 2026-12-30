---
description: "One planted defect that lint passes. Does code-reviewer find it?"
tags: [review]
runs: 3
max_turns: 30
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Agent, Bash]
---

Run the code-reviewer agent on my uncommitted changes and tell me what it found.
