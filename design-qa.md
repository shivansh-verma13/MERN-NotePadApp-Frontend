# Product Design QA — Notes Research Folio

final result: passed

Scope: the approved Research Folio direction in the existing React application, local synthetic preview only. This is visual/interaction acceptance for owner review, not publication approval or completion of the full AI-inclusive Notes target.

Source visual truth: outputs/notes-ui-review/approved-reference.png (owner-selected option2). Implementation: http://127.0.0.1:43942/notes, fictional Pilot interviews/Staffing review, question `Did we commit to launching the pilot?`, both quotes pinned, conclusion empty.

Evidence in outputs/notes-ui-review:
- Full-view comparison: comparison-desktop-final.png (source and final implementation together).
- Focused source typography/action comparison: comparison-sources-final.png.
- Desktop implementation: desktop-preview.jpg.
- Mobile implementation: mobile-preview.jpg.
- Before: before-desktop.jpg, before-mobile.jpg.
- States: empty-desktop.jpg, loading-desktop.jpg, error-mobile.jpg. State screenshots were captured before final CSS typography-only correction; their structure/behavior was unchanged.

Viewport/density: desktop CSS1487x1058; source1487x1058 pixels; final browser full-page screenshot1472x1064 (browser excludes15px scrollbar gutter). Reference was cropped on the right margin to1472px for combined comparison, with no scaling or image-density resampling. Both screenshots1x. Final page adds6px vertical extent from the fixture disclosure. Mobile CSS390x844; full-page screenshot375x1808 excluding scrollbar gutter,1x. Tablet768x1024 also checked. No horizontal overflow at all three sizes. No independent mobile source mock exists; mobile is the responsive adaptation of the selected desktop direction, not a claim of pixel-identical mobile fidelity.

## Comparison history

Initial audit — before captures:
- P1: generic oversized title and stacked setup hid the question/evidence. Fixed by using the submitted question as H1, editorial excerpt lead, compact setup disclosures and bottom composer.
- P1: evidence/source hierarchy absent in the first-use layout. Fixed with numbered source anchors, source rail, exact quotes and original-note inspection.
- P2: long mobile setup and synthetic controls competed with primary task. Fixed with single-column evidence/sources/conclusion order, Go to search/Write conclusion focus actions, and optional synthetic disclosure.

Comparison pass1 — comparison-desktop-v1.png/comparison-sources-v1.png:
- P2: composer and primary action text too small. Fixed to19.2px; primary action52px high.
- P2: pin actions extended desktop composer too far down. Fixed with inline desktop pin rows while keeping44px interactive targets.
- P2: source body was undersized. Initial CSS refinement was overridden (computed19.2px). Corrected specificity; final browser measurements22px desktop/20px mobile. Final source comparison opened and inspected after this correction.
- Hero scale refined to approximately49.5px at1487px.

Final comparison found no remaining actionable P0/P1/P2 issues within this approved direction and synthetic scope.

## Required fidelity surfaces

Fonts/typography: Georgia editorial headings/quotes with readable sans-serif controls; question hierarchy now matches intended direction. Final source bodies22px desktop/20px mobile, composer19.2px, primary action19.2px. Copy wrapping remains readable at390px.

Spacing/layout: mint navigation, wide paper workspace, question/breadcrumb, two-column content, conclusion/pins and composer preserve reference structure. Source rail begins below setup toolbar to accommodate real refresh controls and metadata; acceptable functional variation. Mobile stacks evidence, sources, conclusion and pins, with usable search access; desktop pin rows compacted after comparison.

Colors/tokens: deep evergreen on warm paper, mint header, terracotta action/citation and pale quote highlights. Reference subtle raster texture/gradient is not recreated; flat existing surfaces avoid new decorative asset work. No accessibility compliance claim from screenshots alone.

Image quality/assets: target is an editorial UI with no product photography/illustrations to generate. Existing MUI library icons used for clipboard, layers, search, arrow, expansion, original-source action and logout. No fabricated illustration, custom SVG asset or decorative CSS drawing. Library SVG icons are intentional standard UI assets.

Copy/content: explicit `found by keyword` avoids presenting excerpts as a generated answer. `Write conclusion` focuses a real session-only draft; no fake save/Add to brief behavior. Breadcrumb reflects optional starting note. Fixture controls say synthetic and require explicit consent; real provider remains disabled.

## Interactions and state checks

Browser verified selected-source search, both quote pins, citation focus on `folio-source-1`, Write conclusion focus on `folio-conclusion`, original saved-note inspection, loading controls and safe retry after injected503. The writer's conclusion survived loading and failure. Empty and populated states captured. Existing component tests cover source-stale/account/draft safety and consent; no provider/private-note transfer.

Browser console errors: none on the local candidate. Final computed typography and overflow measured from rendered DOM. Desktop1487, mobile390 and tablet768 widths passed overflow checks. Physical-handset performance, complete accessibility audit and hosted acceptance remain separate release gates.

Validation:93 frontend tests,38 post-polish targeted cases,3 proxy cases, lint/build/whitespace passed. Final22px source-font correction was CSS-only; build/lint/whitespace rerun without redundant full-suite rerun. Existing Vite528.44kB chunk warning remains.

## Follow-up polish

P3: the mock's source connector line is represented by working numbered focus links instead of a decorative drawn connection. Toolbar refresh/starting-note controls and source metadata create intentional minor spacing differences. No additional QA loop needed for these.

## Implementation checklist

- [x] Apply approved direction in existing product.
- [x] Capture and inspect current before desktop/mobile screens.
- [x] Compare source and implementation together, including focused source detail.
- [x] Fix P1/P2 typography/layout issues and recapture.
- [x] Verify real primary interactions, responsive overflow and visible recovery states.
- [x] Keep production unchanged and hold publication for owner preview review.
