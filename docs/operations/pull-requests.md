# Pull requests

Every PR answers the same four questions, in the same order, because a reviewer
reads them in that order: **what changed**, **does it work**, **what do I do after
merging**, and **what did you forget**.

The template in `.github/pull_request_template.md` is the checklist form of this
page. GitHub fills it in when you open a PR; the section headings are the contract,
not decoration.

## What it is

A PR body written for the person reviewing it, not for the CI.

`gh pr create` uses the template automatically when the file exists. Writing a body
by hand that drops the sections is worse than a short body that keeps them: a
reviewer has to ask the questions the template would have answered.

## What it's for

Three readers, one body:

| Reader | Reads | Needs |
| --- | --- | --- |
| A reviewer | `Summary`, `Breaking changes` | what changes for members, staff or plugin authors, and why |
| Whoever deploys | `After merging` | the exact commands, and which bot permissions or intents changed |
| Whoever debugs this in a year | `Testing` | what was actually run, and what it showed |

The `Testing` section is where most PRs fail. A test that cannot fail proves
nothing. Assert the outcome — rows, messages sent, roles changed, refusals — not a
value the test itself set. Write what the test would catch, and say that it was
checked against the broken version when it matters.

## How it works

### The sections

- **`Summary`** — one PR per feature. Say what changes for **members, staff or
  plugin authors** and why. Not a file list: `git diff` already shows files. The
  `Summary` explains the decision that the diff cannot.
- **`Breaking changes`** — `none`, or what breaks and how to migrate. A silent
  break is a bug.
- **`Testing`** — the commands, the counts, and what they showed. Include the
  output that proves the claim when it is short. If something was not tried, say so
  instead of leaving the checkbox looking done.
- **`After merging`** — the commands a deploy needs, and any new bot permission or
  intent. Remove the lines that do not apply; a section full of strike-throughs is
  noise.
- **`Checklist`** — the four things that are easy to forget and expensive to miss:
  every locale, a migration compatible with the previous release, `onGuildRemove` /
  `onUserErase` for new data, and docs.

### What each checkbox is really asking

| Checkbox | The failure it prevents |
| --- | --- |
| Every user-facing text is in all locales | a command that answers in Portuguese only under `en-US` |
| Migration compatible with the previous release | a deploy that cannot roll back, because the old image reads a column that no longer exists |
| New data is deleted by `onGuildRemove` / `onUserErase` | a bot that keeps a server's data after being removed from it |
| Docs and `AGENTS.md` updated | the next person learning the old behaviour from the repository |

### The rule behind the bug-fix body

A bug fix names the **mechanism**, not the symptom. `GuildMemberRemoveEvent`
returned early for every bot, so the kick lookup never ran` says where to look;
"kicks of bots were not logged" only says what someone saw. Include how it was
found — the real server, the case that was missing, the one that was not. That is
the evidence a reviewer can re-run.

## Example

[PR #29](https://github.com/butecodosdevs/roboteco/pull/29), in full. Read it as
the shape to copy:

```
Kicking a bot with `/kick` posted the case to the moderation log, but nothing
appeared in the server log. `GuildMemberRemoveEvent` returned early for every bot,
so the kick lookup never ran. Bans weren't affected because they come from a
separate event. That's how this was found on the test server: the ban of
`miner-bot-refact` was logged, but the kick of `atividade muito foda` (case #8)
wasn't.

The bot check now lives in `LogsService.memberLeft`, after the kick lookup:
- A bot that leaves on its own is still skipped. The check runs before the ban
  lookup, so this costs no extra audit-log request.
- A bot kicked through roboteco, or from Discord's own menu (found through the
  audit log), is logged with the moderator, like any other member.

Test: `tests/logs/events.test.ts`, run through the leave event. It covers a bot
leaving (nothing logged), a member leaving (logged), a bot kicked through `/kick`
with the moderation log in another channel, and a bot kicked from Discord's menu.
It fails with the fix reverted.

`pnpm typecheck && pnpm lint && pnpm build && pnpm test`: 131 passed, 1 skipped.
```

Why this one works, point by point:

1. **The first sentence is the bug, in the user's terms.** A kick was logged in one
   place and not the other. No file names yet.
2. **The second sentence is the mechanism.** One sentence, one cause, and it names
   the exact function a reviewer should open.
3. **The third sentence rules out the neighbouring case.** Bans work, and it says
   why — that stops the reviewer from wondering whether the fix is incomplete.
4. **The evidence is specific.** `miner-bot-refact`, `atividade muito foda`, case
   `#8`. A real server, not "on my test setup".
5. **The fix is described as behaviour, including what it deliberately does not
   change.** A bot leaving on its own is still skipped, and it says what that costs
   (no extra audit-log request) — a reviewer does not have to go find out.
6. **The test names the cases it covers, and claims it fails when reverted.** That
   last clause is the difference between a test and a screenshot.
7. **The commands and the counts close it.** `131 passed, 1 skipped` is a result a
   reviewer can compare against their own run.

## Writing it

```bash
# The template is used automatically; this opens $EDITOR with it filled in.
gh pr create

# Rewrite the body of a PR that was opened before the template existed.
gh pr edit 31 --body-file /tmp/body.md
```

The template is the floor, not the ceiling: a one-line typo fix does not need the
`Testing` section to be long, but it does need the sections to be there so nobody
has to guess whether they were considered.

## Where this is enforced

Nothing enforces it. `actionlint` checks the workflows, the `ci` job checks the
code, and no workflow parses the PR body. The template and this page exist because
a body that answers the four questions is faster to review than one that does not,
and because the alternative — a reviewer asking "what do I run after merging?" on
every PR — costs more than writing it once.

If that ever needs teeth, the place for it is a workflow that fails when a section
heading is missing, not a rule in `AGENTS.md` that nobody runs.
