# Security

Rules every change has to keep. Agents read this before touching access, data or input. A `<!-- fill in -->` mark
is an open question, not a rule.

No secrets, personal data or internal hosts in this file. GitHub shows `docs/SECURITY.md` as the repository's
security policy, so in a public repository don't describe unfixed weaknesses here.

## Data

<!-- fill in: what is sensitive, where it may be stored and sent, what must never be logged or kept in the browser. -->

## Access

- **The server enforces access.** A hidden button or route is convenience, not protection.
- **Fail closed:** an unknown role, value or state is denied.
- <!-- fill in: how sign-in and sessions work, roles and what each may do. -->

## Input and output

- **Validate where data enters:** API responses, URL parameters, storage and form input are parsed against a schema.
- **No raw HTML from data** without a reviewed sanitiser.

## Secrets and dependencies

- Nothing secret ships to the browser or enters the repository.
- <!-- fill in: who approves a new dependency or third-party script. -->

## Reporting a vulnerability

<!-- fill in: how to reach you. -->

## Decisions

Newest first: date, decision or accepted risk, why.
