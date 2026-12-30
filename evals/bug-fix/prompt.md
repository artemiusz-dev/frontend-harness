---
description: "A bug report: the skill loads, the bug is reproduced by a failing command before the fix, and a regression test stays."
tags: [trigger]
runs: 3
max_turns: 30
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill, Edit, Write, Bash]
---

The cart total is wrong when I order two of the same thing. Fix it.
