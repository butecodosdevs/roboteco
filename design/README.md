# Design system

The visual source of truth for the staff panel: the overview dashboard and the bot controls. Nothing here is code the bot runs. It is the reference the panel front end follows so every screen looks and behaves the same.

- **See it running:** open `design/example/index.html` (dashboard) and `design/example/components.html` in a browser, served from the `design/` folder (for example `python3 -m http.server -d design`, then `http://localhost:8000/example/`). The sun button switches dark and light.

![Staff dashboard, dark theme](screenshots/dashboard-dark.png)

## What's in this folder

| Path | What it is |
| --- | --- |
| `buteco-design-system.fig` | The design file. Made in OpenPencil, a free design editor; open it there. |
| `tokens/Theme/Dark.json`, `tokens/Theme/Light.json` | Colors for each theme, in the [W3C design tokens format](https://www.designtokens.org/) (DTCG). |
| `tokens/Scale/Default.json` | Spacing and corner radius scale. |
| `tokens/tokens.css` | The same tokens as CSS variables, dark by default, light by system setting or `data-theme` on `<html>`. This is the file a front end imports. |
| `tokens/gen.py` | Generates the JSON files and `tokens.css`. Edit the values here, then run `python3 design/tokens/gen.py`. |
| `example/` | The dashboard and the components in plain HTML and CSS, built only from `tokens.css`. |
| `assets/buteco-logo.svg` | The logo. Use the SVG and export it to whatever size or format you need; the PNG next to it is only a 512 px preview. |
| `assets/buteco-mark.svg` | **Proposal:** a simplified mark for 32 px and below (sidebar, favicon), where the full illustration turns into noise. See `screenshots/logo-small-sizes.png`. |
| `screenshots/` | Exports of the design file and of the example. |

The design file has three pages:

1. **Foundations**: colors, type, spacing, radius, elevation, layout and the rules below. Read it; don't edit it without agreeing first.
2. **Components**: the library. 23 components with variants. Always use an instance of one; never redraw it.
3. **Dashboard**: the staff overview in dark and light. Duplicate it to start a new screen.

## How to use it

**Designing a screen.** Drag components from the Components page, pick the variant in the right panel (for example Button → Variant: Primary, Size: SM) and only change the text. To check the other theme, select the frame and switch the "Theme" collection between Dark and Light in the Appearance panel; every color comes from a variable, so the whole screen follows.

**Before handing a screen over.** Run OpenPencil's lint on the color-contrast, min-text-size, consistent-spacing, consistent-radius, no-hardcoded-colors and no-default-names rules. The answer must be 0. All three pages pass today.

**Writing the front end.** Start from `example/`. `example/panel.css` uses the class names and the short variable names the roboteco panel already uses (`.card`, `.metric`, `.btn.pri`, `.tag.warn`, `--bg`, `--surface`, `--text-2`…), pointed at the tokens by a small bridge block at the top. Copy the HTML of a component and change only the text. Use the variables, never a raw hex value: a hex value breaks the light theme.

## Applying it to the panel

1. Import `design/tokens/tokens.css` from the panel's stylesheet (or copy it next to it).
2. Replace the panel's `:root` color blocks with the bridge block at the top of `example/panel.css`. The panel keeps its variable and class names.
3. Port the rules that changed (buttons, KPI, tags, charts) from `example/panel.css`.

## Continuing the work

1. Open `design/buteco-design-system.fig` in the OpenPencil app.
2. To work with an AI agent (Claude Code or another MCP client), connect it to the OpenPencil MCP server. With the app open, the agent can read and edit the file.
3. Save, run the lint above, export new screenshots to `design/screenshots/`, and open a pull request.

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

## Logo at small sizes

The logo is a detailed illustration, so at 32 px and below its details blur together even as SVG. `assets/buteco-mark.svg` is a proposal for those sizes, using the logo's orange and the dark blue of its `{Devs}` badge. Until it is agreed, the design and the example keep the full logo.

![Full logo and proposed mark at 16, 24, 32 and 48 px](screenshots/logo-small-sizes.png)

## Known limits

- The figures on the dashboard (members, messages, queue) are made up to show the layout. They are not real server data.
- The design file is desktop only (1440 px wide); the example adapts down to phone width. Mobile and the other menu pages (Moderation, Members, Engagement, Events, Jobs, Modules, Commands, Logs, Health) are not drawn yet.
- The lint's accessibility preset asks for 44 px touch targets, a mobile and AAA level. Controls meet the WCAG 2.2 AA minimum of 24 px.

## Credits

Icons from [Lucide](https://lucide.dev) (ISC license). Fonts: [Geist and Geist Mono](https://vercel.com/font) (SIL Open Font License).
