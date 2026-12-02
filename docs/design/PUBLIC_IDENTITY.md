# FlutterForge public identity

The public website follows a contemporary Indian editorial direction, inspired by the observed Sarvam AI homepage (https://www.sarvam.ai/). Saffron daylight fades into lavender, with warm ivory reading surfaces, deep indigo text and restrained botanical line ornament. The homepage prompt remains the main action. Keep FlutterForge branding and existing product claims.

Public theme tokens and their component mappings live in `src/styles/india-public.css`, scoped to `.lv-page`, `.public-help`, and `.ff-agents`. Base app tokens remain in `src/styles/forge-brand.css`; authentication, dashboard and workspace adapters live in src/styles/india-app.css and preserve light/dark preferences.

Palette: ivory #faf8f3, ink #292737, muted text #666173, saffron #efad73, lavender #e8e3f3, indigo #514276, border #ded8d0. Use bundled Satoshi for controls and body; the existing editorial serif stack for public display headings. Keep body text readable and avoid decorative scripts in controls.

Distinct generated artwork depicts an Indian design atelier for Agents, drafting books for Docs, stepwell component shelves for Resources, rising app revisions for releases, a repair workshop for Support, device plinths for Products, and a creative courtyard for the footer. Originals and prompts live in `design/originals/generated/`; optimized WebP assets live in `public/assets/landing/`. Preserve the homepage studio preview as product content.

Use open navigation, lightly bordered cards, pill actions and restrained shadows. On mobile, give editorial heroes an artwork band below their copy. Preserve visible focus, semantic controls, reduced motion, and existing form/navigation behavior. Do not imply affiliation with Sarvam or add unsupported language/model capabilities.

Public base styles (including lazy route and prompt styles) are eagerly imported in main.tsx before product-polish.css and india-public.css. Preserve this order: public theme overrides must not depend on route visitation order. Pair foreground/background colors explicitly on dark controls within the light public shell.

Site-wide audit: public reading surfaces and authentication use ivory/indigo; dashboard and workspace dark mode use warm indigo surfaces with saffron actions, and light mode uses ivory with deeper indigo accents for readable text. Shared palette values are owned by forge-brand.css. Error/success semantics remain separate from brand accents.

Studio hierarchy: toolbar owns layout and compilation, navigation rail owns destinations, header status owns engine connection help. Preserve persisted chat history; group adjacent identical user retries only in presentation. Keep drafts in per-project session storage, restore failed prompts, and disable visual editing without source or connectivity.


## Agent product-design and delivery workflow

New product planning includes an editable design brief: audience, primary journey, visual direction and rationale, content, responsive behavior, accessibility, interaction states, assumptions, and non-goals. Existing product specifications remain compatible. The engineer can read and save this specification through project-scoped tools; subsequent runs retain the saved brief. Small edits should preserve the brief rather than regenerate the product.

The product review tool examines real source for incomplete handlers, SDK scaffolds, test-file presence, and advisory design patterns. Reports are tied to a source revision and stored as artifacts. Successful verification adds a delivery evidence report, displayed in Studio’s expanded execution details. Build/test results, behavioral review, visual inspection, and external integrations are separate claims. Source heuristics do not certify aesthetics or accessibility. Capturing a screenshot does not establish that its pixels were inspected by the agent.

The product specification editor retains the revision attached to a dirty draft. A background status refresh must not silently rebase that draft over another session’s edits.

### Validation limits

The November 29, 2026 audit exercised backend generation/recovery, approval, revision, image, and sandbox tests, plus frontend editing and evidence display tests. Live inventory benchmark preflight was attempted but blocked before provider invocation: the Colima mount exposed the host directories as root-owned and denied the non-root worker writes. Fix the host/VM mount ownership before claiming end-to-end generation quality. The non-root UID fallback was independently corrected so a root-group directory does not discard a valid non-root owner. No competitor comparison or visual-quality superiority has been measured.

## Application logo

The Indian-inspired saffron/indigo stepped FF monogram and spark are shared across the product through `src/components/BrandLogo.tsx`. Public navigation, footers, and authentication use the original horizontal lockup; compact app controls use the ivory-backed icon for light/dark contrast.

Originals are in `design/originals/logos/`. Runtime PNGs are `public/brand-wordmark.png`, `public/brand-mark.png`, and `public/app-logo.png`; browser and touch icons use `public/favicon.png` and `public/apple-touch-icon.png`. Desktop packaging uses `build/icon.png`. Rebuild desktop distributions to update installed icons; existing release binaries are not modified.

The icon adaptation was made with built-in image generation: preserve the source stepped FF monogram and spark, remove the wordmark, center on an ivory square with margins, and retain the saffron/indigo palette. Runtime sizes were exported with macOS sips.

Wordmarks retain transparent backgrounds so the page surface shows through; do not add an ivory badge behind the horizontal logo. The landing composer action uses the shared indigo accent to match the navigation action.
