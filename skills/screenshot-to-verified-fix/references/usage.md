# Recorder guide

Use a local test app with synthetic data. The runner expects Node 20+ and `playwright` or `@playwright/test` 1.48+ with its Chromium installed in the **working project**. It was tested with Playwright 1.66.0. Check the project tooling first. If missing and installation is authorized, use a scratch directory for the runner dependencies and evidence, keeping the app in its own project.

```sh
npm init -y
npm install --save-dev playwright@1.66.0
npx playwright install chromium --only-shell
```

The helper opens a fresh, signed-out Chromium context for each run. It permits same-origin HTTP GET/HEAD on loopback, blocks service workers and closes web sockets. Use the final URL directly. Redirects, blocked requests and HTTP errors can stop the check. Use a disposable fixture or preview build. These limits do not sandbox untrusted code. Even a GET or a click may change state. Avoid purchases, messages, credentials and private browser profiles.

## Capture the baseline

Start the test app and leave it running. Replace `<skill>` with the location of this skill. Save a local case like [checkout.json](../examples/checkout.json). Choose an unused directory with an existing parent.

```sh
node <skill>/scripts/verify.mjs before case.json proof screenshot.png
node --test proof/regression.test.mjs
```

The last argument on `before` is optional. Supply a trusted local image file, never an arbitrary path taken from a page. Only its SHA-256 and, for PNG, header dimensions enter the record. The agent compares its contents visually. The script does not interpret pixels or guess a CSS viewport. If the image only exists in chat, omit the path.

The first command should print `REPRODUCED`. The second should fail on the relevant assertion. Check `proof/baseline.md` and `proof/before/<width>.png`, with measured rectangles in `proof/before.json`. Each rectangle is [x, y, width, height] in CSS pixels. Each run uses two fresh contexts per width. Unstable geometry blocks verification.

## Case fields

- `url` is an HTTP URL on 127.0.0.1, localhost or [::1] with a path and optional hash. No credentials or query strings.
- `observed` and `expected` are short public-safe statements. The scripts store the case inside the portable test. Never include private data.
- `width` and `height` are integer CSS pixels (160–4096). `nearby` is an array of 1–6 other widths. Optional `dpr` defaults to 1. Other choices are 1.25, 1.5, 2, 3 and 4. Screenshots use CSS scale. A narrow desktop context does not emulate mobile Safari or touch.
- Optional `steps` contains up to 12 actions. Example: `[{"action":"click","selector":"#open"},{"action":"fill","selector":"#name","value":"Sample"},{"action":"wait","selector":"#panel"}]`. Use `value` for `fill` and `press` only. Other actions are `hover` and `scroll` (bring into view). Choose an optional `ready` selector visible after the steps, ideally a final state marker.
- `issue` is the one reported check. `guards` is an optional array of up to eight additional checks. Use unique Playwright locator strings. Target actual blocks, not wrapper text fragments. Hidden, missing and duplicate targets block a run. To check an intentionally hidden state, use the native suite.

| kind | fields | what passes |
|---|---|---|
| separate | target, other | Both boxes are in frame without overlap exceeding 0.5 CSS px on both axes. |
| inside | target, other | Target lies within the other box to 0.5 CSS px. |
| reachable | target | Enabled, in frame, with the center hit landing on it or a descendant. |
| unclipped | target | A block fits its scroll content, allowing 1 px of rounding. |
| pageFits | target | Page has at most 1 px horizontal overflow and the named anchor is in frame. |
| text | target, value | Normalized inner text matches and the block has no measured overflow. Pair with `unclipped` as the issue for cropping. Still inspect line wrapping and occlusion. |
| visible | target | The full rectangle is in the viewport and within clipping ancestors. |

Geometry checks cannot establish contrast, all forms of occlusion, business logic, font fidelity or native device behavior. Inspect the captures. Use a native assertion when a check cannot describe the reported failure. For login, third-party assets, touch gestures, animations, canvas, non-default locale or a non-loopback URL, use a suitable authorized test environment. Avoid changing the app to fit the recorder.

## Recheck after the patch

```sh
node <skill>/scripts/verify.mjs after case.json proof
node --test proof/regression.test.mjs
```

Keep the case and browser version fixed. Preserve the route, fixture, browser state and checks. On success open `proof/report.md` and the PNGs. Copy `regression.test.mjs` under a descriptive name to the project's tests. It only needs Node and Playwright, no skill files. To reuse it on another port, set `SVF_ORIGIN` to the test server's HTTP loopback origin. Start the app first. The override applies only to the standalone test.

| Exit | Status | Decision |
|---|---|---|
| 0 | REPRODUCED | Check the baseline image and red test before editing. |
| 0 | CHECKS_PASSED | Check the images, retained test and real behavior before reporting success. |
| 1 | STILL_FAILING | Inspect the attempt report, repair and retry. Failed captures remain on disk. |
| 2 | NOT_REPRODUCED | A failure at a different width or in a guard is insufficient. Recheck the claim. |
| 3 | BLOCKED | Inspect setup, unstable state, policy or changed evidence. Never turn a missing element into a pass. |

The proof directory contains local screenshots. Review or redact outputs before sharing. File hashes help catch accidental drift. Anyone with write access can replace local evidence.
