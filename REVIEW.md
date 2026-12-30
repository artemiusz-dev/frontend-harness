# Review rules

## Important here

- A hook that blocks a command or edit it should allow, or lets through one it should block.
- A hook that throws, hangs or prints noise on ordinary input, including Windows paths and PowerShell.
- A skill or agent that can change files, push or post when it says it only reports.
- A `description` change that stops a skill loading on the requests it is for.
- A renamed or removed skill, agent, hook or config key without a major version.
- Text in a skill or agent that the code or another file contradicts.

## Nits

Report at most five. Skip formatting and wording preferences in Markdown.

## Skip

- `evals/*/fixture.sh` and `evals/fixtures/**` hold planted defects on purpose.

## Evidence

Each finding names the file and line and says what goes wrong.
