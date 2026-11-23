# Static source evaluation

Static source diagnostics only. No compiler execution, browser observation, security certification, product-behavior or visual-quality pass is established.

Source revision: `1ea574f6a1ff73e26450f6acff9d2b7bc1de47d87a768214cb93d9e7aad81d88`

Advisory source score: **75/100**; advisory verdict: **fail**.
Files: 14; application Dart files: 7.

**Compilation, runtime behavior, rendered visual quality and external services: not run.**

## Product blockers

| Code | File | Finding |
| --- | --- | --- |
| — | — | No supported narrow blocker matched. This does not prove feature completeness. |

## Visual source heuristics

| Severity | Code | File | Finding |
| --- | --- | --- | --- |
| error | MISSING_THEME |  | No ThemeData definition found under lib/. Define a coherent application theme. |
| warning | MISSING_SEMANTICS |  | No Semantics() usage found. Screen-reader-tested apps are a production requirement. |

## Review-board blockers

| Code | File | Finding |
| --- | --- | --- |
| ARCH_NO_FEATURE_LAYER |  | There is no lib/features layer — screens and logic are not separated by feature. |
| DESIGN_NO_THEME |  | No ThemeData/ColorScheme was found — the app is not themed. |
| PRODUCT_NO_SCREENS |  | No feature screens were emitted (lib/features/**/*_page.dart, *_screen.dart). |
| UX_NO_PAGES |  | There are no feature pages to navigate to. |
| STATE_SETSTATE_AFTER_AWAIT | lib/admin/admin_view.dart | setState() runs after an await without a mounted check. |
| DART_UNRESOLVED_IMPORT | lib/core/models/booking.dart | 1 import(s) point at files that do not exist. |
| QA_STRUCTURAL_BLOCKER | lib/core/models/booking.dart | Cannot resolve 'uuid.dart': File not found in project: lib/core/models/uuid.dart. |
| STATE_SETSTATE_AFTER_AWAIT | lib/main.dart | setState() runs after an await without a mounted check. |
