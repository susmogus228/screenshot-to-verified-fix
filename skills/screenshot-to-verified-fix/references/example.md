# Worked example · checkout total

A shopper reports that the payment button covers the last digits of the amount on a 320 CSS px screen. The synthetic fixture in [checkout.html](../examples/checkout.html) contains no payment integration. The case in [checkout.json](../examples/checkout.json) also checks the complete amount, button hit target and horizontal overflow.

Run `node <skill>/scripts/demo.mjs demo-proof` in a project with the dependencies in [usage.md](usage.md). The directory must be new. The demo binds a temporary server to 127.0.0.1, serves two in-memory variants and stops. It leaves the source untouched.

On the first variant, absolute positioning lets the button cross the amount. The second version removes that positioning and lets the footer wrap. Open `demo-proof/proof/report.md` to inspect each pair. At 320 px the button should move below the amount. At 768 px both should remain on one line. Fonts can change the precise overlap.

For a negative control, serve the original fixture and use 768 as the reported width with 320 in `nearby`. The expected status is `NOT_REPRODUCED`. A narrow-screen failure cannot prove a desktop report. To rerun the portable test after the demo exits, start a test server with the fixture at its root and set `SVF_ORIGIN` as described in the guide.
