# Decisions

Write one entry for each decision, as `## 1. Title: **choice**`, with the date under it.

## 1. This repo is public: **nothing employer-specific, secret or machine-specific goes in**

Decided 2027-01-01. The repo is public and sits next to a work root. First made 2026-10-11, in commit cd22f2c.

## 2. Claude settings: **copied once, never linked**

Decided 2027-01-01. The live file picks up employer and machine settings that must never come back into this repo, and `rcup` must not overwrite it. First made 2026-10-11, in commit cd22f2c.

## 3. Beads memory: **never goes to a work repo's Git remote**

Decided 2027-01-01. The reason wasn't recorded. Found in `README.md`, under "The agent's brain".

## 4. What agents call the user: **"the user", never a name**

Decided 2027-01-01. The reason wasn't recorded. First made 2026-12-08, in commit dee4205.

## 5. Git hooks: **agents never skip them**

Decided 2027-01-01. The reason wasn't recorded. Found in `claude/hooks/no-git-hook-bypass.sh`.

## 6. Pushing by agents: **only a lead pushes, and only after a clean review**

Decided 2027-01-01. The reason wasn't recorded. Found in `claude/hooks/guard-main-push.sh` and `paseo/bin/agent-pre-push`.

## 7. Who reviews a build: **a different model family from the builder**

Decided 2027-01-01. The reason wasn't recorded. Found in the lead rules in `paseo/local-plugins/lead-flow/server/guidance.ts`.

## 8. Gemini and work: **never on work repos or work topics**

Decided 2027-01-01. The reason wasn't recorded. Found in the chat rules and `paseo/profiles.json`.

## 9. Where chats live: **in a real folder outside the work and personal folders**

Decided 2027-01-01. `lead-flow` follows links, so a chat folder inside either one would turn its chats into leads. Found in `paseo/README.md`, under Chats.

## 10. Personal skills: **linked, never copied**

Decided 2027-01-01. One edit then updates every session. Found in `README.md`, under "Workspace layout".
