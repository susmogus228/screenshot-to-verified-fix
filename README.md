# Screenshot to Verified Fix

Give your coding agent a screenshot of a web bug and the project that produced it. The agent reproduces the bug in Chromium, fixes the source and leaves a test that catches the same failure if it returns.

[Download the free skill ZIP](https://github.com/susmogus228/screenshot-to-verified-fix/raw/refs/heads/main/dist/screenshot-to-verified-fix.zip) · [Read SKILL.md](skills/screenshot-to-verified-fix/SKILL.md) · [Check types and commands](skills/screenshot-to-verified-fix/references/usage.md)

| Before · 320 CSS px | After · 320 CSS px |
| --- | --- |
| ![The payment button covers the cents in the total](docs/amount-before.png) | ![The payment button wraps below the full amount](docs/amount-after.png) |

The payment button covered the last digits of the price. In this synthetic checkout, the browser measured 969.33 square CSS pixels of overlap. Letting the footer wrap brought it to zero. The test also checks the full amount, button hit target and page width.

## Try the included example

Use Node.js 20 or later. From a fresh clone, run

```sh
npm ci
npx playwright install chromium --only-shell
npm run demo
```

Open `svf-evidence/proof/report.md` in a Markdown viewer. Compare the captures at 320, 340, 390 and 768 CSS px. The demo serves two versions of an in-memory page on loopback, then closes the server. To keep the previous evidence, choose a new destination for the next run, for example `npm run demo -- svf-evidence-2`.

## Use it with an agent

Extract the skill ZIP into a folder named `screenshot-to-verified-fix` or copy [the skill folder](skills/screenshot-to-verified-fix). Place the whole folder under the appropriate skills directory. Keep `SKILL.md` directly inside it.

| Client | Example parent directory |
| --- | --- |
| [Codex](https://developers.openai.com/codex/skills/) | `.agents/skills/` in the project |
| [Claude Code](https://code.claude.com/docs/en/skills) | `.claude/skills/` in the project |
| [Cursor](https://cursor.com/docs/context/skills) | `~/.cursor/skills/` for local use |

Open the target project in your agent. Attach a cropped or redacted screenshot and describe the expected behavior. For example,

> Use Screenshot to Verified Fix. At 320 CSS px the Pay button covers the order total. Fix the checkout footer, keep the button usable and leave a regression test. Show me the same screen before and after.

The agent reads the picture and edits the project. The helper runs local browser checks and records evidence. It needs Playwright and its Chromium. Run it from a directory with `playwright` or `@playwright/test` installed. [Setup and commands](skills/screenshot-to-verified-fix/references/usage.md) cover scratch projects, local paths and test reruns. The skill has no API key or paid service dependency. Your agent's own usage terms still apply.

## What counts as a fix

1. Reproduce the reported failure twice at the reported size. A failure only at a neighboring width leaves the report unconfirmed.
2. Run the generated test against the original app. Confirm that the failure matches the screenshot.
3. Patch the source. The recorder checks the same scenario and browser version, verifies the saved test and baseline PNG hashes, then checks the other widths too.
4. Inspect the images and original interaction. Keep the standalone `regression.test.mjs` in the project. With the app running, use `node --test path/to/regression.test.mjs`. The test needs Node and Playwright, and runs without this skill.

### Another case · a missing line of text

| Before · 375 CSS px | After · 375 CSS px |
| --- | --- |
| ![The blue information block clips the next line of a notice](docs/notice-before.png) | ![The notice expands and the copy button stays below it](docs/notice-after.png) |

The complete sentence existed in the DOM. A fixed-height notice hid the second line after a user opened the share panel. The content exceeded the box by 24 px at 375 px and by 48 px at 320 px. After removing the height restriction, the text fit at all six tested widths. The 768 px capture stayed byte-identical. Both examples use synthetic data.

## Limits and privacy

Use a trusted local app with test data. The included runner uses a fresh Chromium context, same-origin HTTP on loopback, GET/HEAD requests and fixed desktop browser settings. Redirects, login flows, third-party services, real devices and gesture-specific bugs need a different test setup. The runner checks layout and hit targets. Verify the business action separately when it matters.

Keep evidence private. Screenshots, recorded scenarios and the exported test may contain values from your app. Inspect them before sharing. The image file itself is optional for the helper. If supplied, its hash links the report to the reference. The agent must check visual similarity when the bytes differ.

## Development

`npm test` runs the browser suite, including a deliberate reintroduction of the original bug, a healthy primary width, changed evidence, hidden buttons, clipped text and blocked requests. `npm run package` uses Python 3.9+ and its standard library to rebuild the skill ZIP in `outputs/`. Copy that ZIP to `dist/` when preparing a release.
