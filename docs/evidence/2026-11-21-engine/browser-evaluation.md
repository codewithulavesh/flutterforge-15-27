# Browser evaluation, 21 November 2026

## Professional product benchmark

The observer watched each initial, follow-up and restore stage while the benchmark runtime remained available. None of the five initial product stages produced a running preview. Product behavior and rendered visual quality therefore remain unverified; no screenshot or interaction pass is assigned to those cases.

| Case | Initial outcome | Preview available for inspection | Behavior / visual acceptance |
| --- | --- | --- | --- |
| Booking | Timed out at 300,146 ms | No | Not run |
| Inventory | Provider quota/cooldown failure after 153,104 ms | No | Not run |
| Dashboard | Provider quota/cooldown failure | No | Not run |
| Ecommerce | Provider quota/cooldown failure | No | Not run |
| Tasks | Provider quota/cooldown failure | No | Not run |

See `browser-observations.log` and the individual benchmark stage JSON files under `.flutterforge/benchmarks/product-suite-2026-11-21/` for the actual results. The final three failures occurred immediately because the shared credential pool had no available keys; they are not independent product-quality evaluations.

## Intermediate counter artifact

A previously compiled artifact from the failed counter smoke run was served locally and inspected in real headless Chrome at 1440×900 and 390×844. The smoke run changed source after compilation; these observations certify neither final source nor a completed smoke run.

Observed interaction: clicking the accessible Increment control changed the rendered counter from 0 to 1. Before/after semantics and the selector are retained in `smoke-intermediate-browser.json`.

Observed appearance: a default-style light screen with a centered Focus Counter heading, counter text, large unused canvas, and a floating increment button. The mobile capture displays the same composition with no visible clipping at that viewport. This is a functional counter demonstration, not evidence of professional product design.

Evidence:

- `smoke-intermediate-desktop.png`
- `smoke-intermediate-mobile.png`
- `smoke-intermediate-browser.json`
- `smoke-browser.log`

No Lovable comparative browser run was performed. No professional-output score or benchmark success is inferred from the counter screenshots.
