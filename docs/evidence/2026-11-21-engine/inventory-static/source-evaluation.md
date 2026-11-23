# Static source evaluation

Static source diagnostics only. No compiler execution, browser observation, security certification, product-behavior or visual-quality pass is established.

Source revision: `eb75729a8caf11fcaeb834a64d05d89cbfc511cde3841bd03616829ab241844e`

Advisory source score: **79/100**; advisory verdict: **fail**.
Files: 12; application Dart files: 5.

**Compilation, runtime behavior, rendered visual quality and external services: not run.**

## Product blockers

| Code | File | Finding |
| --- | --- | --- |
| — | — | No supported narrow blocker matched. This does not prove feature completeness. |

## Visual source heuristics

| Severity | Code | File | Finding |
| --- | --- | --- | --- |
| warning | OFF_TOKEN_COLOR | lib/main.dart | Consider using ColorScheme.fromSeed instead of raw 0xFF1B5E20. |
| warning | OFF_TOKEN_COLOR | lib/main.dart | Consider using ColorScheme.fromSeed instead of raw 0xFF1B5E20. |
| warning | MISSING_SEMANTICS |  | No Semantics() usage found. Screen-reader-tested apps are a production requirement. |

## Review-board blockers

| Code | File | Finding |
| --- | --- | --- |
| ARCH_NO_FEATURE_LAYER |  | There is no lib/features layer — screens and logic are not separated by feature. |
| PRODUCT_NO_SCREENS |  | No feature screens were emitted (lib/features/**/*_page.dart, *_screen.dart). |
| UX_NO_PAGES |  | There are no feature pages to navigate to. |
| DART_UNRESOLVED_IMPORT | lib/inventory.dart | 6 import(s) point at files that do not exist. |
| QA_STRUCTURAL_BLOCKER | lib/inventory.dart | Cannot resolve 'domain/inventory.dart': File not found in project: lib/domain/inventory.dart. |
| QA_STRUCTURAL_BLOCKER | lib/inventory.dart | Cannot resolve 'repository/repository.dart': File not found in project: lib/repository/repository.dart. |
| QA_STRUCTURAL_BLOCKER | lib/screens/inventory_screen.dart | Cannot resolve 'package:inventory/domain/inventory.dart': File not found in project: lib/domain/inventory.dart. |
| QA_STRUCTURAL_BLOCKER | lib/screens/inventory_screen.dart | Cannot resolve 'package:inventory/repository/repository.dart': File not found in project: lib/repository/repository.dart. |
| STATE_SETSTATE_AFTER_AWAIT | lib/screens/inventory_screen.dart | setState() runs after an await without a mounted check. |
