# Design system

The visual source of truth for the staff panel: the overview dashboard and the bot controls. Nothing here is code the bot runs. It is the reference the panel front end (`front/`, `web/`) should follow so every screen looks and behaves the same.

![Staff dashboard, dark theme](screenshots/dashboard-dark.png)

## What's in this folder

| Path | What it is |
| --- | --- |
| `buteco-design-system.fig` | The design file. Made in OpenPencil, a free design editor; open it there. |
| `tokens/Theme/Dark.json`, `tokens/Theme/Light.json` | Colors for each theme, in the [W3C design tokens format](https://www.designtokens.org/) (DTCG). |
| `tokens/Scale/Default.json` | Spacing and corner radius scale. |
| `tokens/gen.py` | Generates the three token files. Edit the values here, then run `python3 design/tokens/gen.py`. |
| `assets/` | The logo as SVG and PNG. |
| `screenshots/` | Exports of each page of the design file. |

The design file has three pages:

1. **Foundations**: colors, type, spacing, radius, elevation, layout and the rules below. Read it; don't edit it without agreeing first.
2. **Components**: the library. 23 components with variants. Always use an instance of one; never redraw it.
3. **Dashboard**: the staff overview in dark and light. Duplicate it to start a new screen.

## How to use it

**Designing a screen.** Drag components from the Components page, pick the variant in the right panel (for example Button → Variant: Primary, Size: SM) and only change the text. To check the other theme, select the frame and switch the "Theme" collection between Dark and Light in the Appearance panel; every color comes from a variable, so the whole screen follows.

**Before handing a screen over.** Run OpenPencil's lint on the color-contrast, min-text-size, consistent-spacing, consistent-radius, no-hardcoded-colors and no-default-names rules. The answer must be 0. All three pages pass today.

**Writing the front end.** Map each token to a CSS variable (`--bg-base`, `--text-muted`, `--chart-highlight`…) with one block per theme, and each component to its shadcn/ui counterpart. Use the variables, never a raw hex value: a hex value breaks the light theme.

## Continuing the work

1. Open `design/buteco-design-system.fig` in the OpenPencil app.
2. To work with an AI agent (Claude Code or another MCP client), connect it to the OpenPencil MCP server. With the app open, the agent can read and edit the file.
3. Save, run the lint above, and open a pull request with the updated `.fig` and new screenshots.

Keep in mind:

- **One person edits the `.fig` at a time.** It is a binary file, so Git can't merge two parallel edits and one of them is lost. Say in the staff channel who is editing it.
- **The tokens don't sync by themselves.** If you change a color variable in the design file, change the same value in `tokens/gen.py` and run `python3 design/tokens/gen.py`, or the code and the design drift apart.
- **"App not connected" with OpenPencil open** usually means its connection file was removed. Quit the app completely and open it again.

## Direction

Neutral zinc greys, as in shadcn/ui, Linear and Vercel. The orange from the logo is a signature, not the main color. Geist for text and Geist Mono only for technical data (channels, IDs, versions). 4 px grid. Both themes are checked against WCAG 2.2 AA.

## Where orange may appear

1. The logo and the icon of the active navigation item
2. The focus ring (`focus/ring`)
3. The one series that tells the story in a chart (`chart/highlight`)
4. Occasional text (`brand/orange-text`)

The primary button is neutral: white on dark, black on light.

## Rules

- Always a token, never a loose hex value.
- One Primary button per screen or card. Its label is a verb.
- Destructive action: a confirmation that names the target and the consequence. Reversible action: a toast with Undo.
- Status is icon + text + color, never color alone. This matches the bot's ghost-themed embeds.
- A card title states the conclusion ("#ajuda-python passed #ajuda-js"), not the metric name.
- Charts: one highlighted series, the rest in `chart/context`. Annotate the event that explains a peak. Bars and areas start at zero.
- KPI: the number plus a comparison with its baseline and period. No decorative sparklines. At most 5 per row.
- Every alert comes with the action that resolves it. At most 3 visible.
- Every list has an empty state (no data is not the same as no filter results), a loading state (skeleton) and an error state.
- Avoid: grids of identical cards with icon + title + sentence, a small label above every title, monospace as decoration, gradients, purple.

## Type

| Role | Size / line height · weight | Use |
| --- | --- | --- |
| Display | 26/32 · 600 · −0.6 | Page headline |
| Title | 20/28 · 600 · −0.3 | Page or section title |
| Heading | 15/24 · 600 | Card title |
| Body | 14/20 · 400 | Text, inputs |
| Small | 13/20 · 400 | Subtitles, lists |
| Caption | 12/16 · 400–600 | Metadata, axes, badges, table headers. The smallest size allowed |
| Metric | 28/32 · 600 · −0.8 | KPI number (tabular figures) |
| Mono | 12/16 · 400 | Channels, IDs, versions, code |

Spacing is always a multiple of 4. Radii are 4, 6, 8, 12 or full.

## Components

Actions/Button (Primary, Secondary, Ghost, Destructive × SM, MD, LG) · Actions/Icon button · Feedback/Badge · Feedback/Alert · Feedback/Toast · Forms/Toggle · Forms/Checkbox · Forms/Input · Forms/Segmented · Display/Avatar · Navigation/Nav item · Data/KPI · Data/Table row · Data/Ranked bar · Layout/Card header · Bot/Module row · Bot/Service row · Charts/Legend · Charts/Tooltip · Charts/Annotation · States/Empty state · States/Skeleton row · Overlays/Confirm dialog

## Known limits

- The figures on the dashboard (members, messages, queue) are made up to show the layout. They are not real server data.
- The design is desktop only (1440 px wide). Mobile and the other menu pages (Moderation, Members, Engagement, Events, Jobs, Modules, Commands, Logs, Health) are not drawn yet.
- The lint's accessibility preset asks for 44 px touch targets, a mobile and AAA level. Controls meet the WCAG 2.2 AA minimum of 24 px.
