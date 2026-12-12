# Bright Notebook design QA

## Scope and source

Selected source: NOTES-DESIGN-003, option 1, approved by the owner for implementation. Source image: `approved-reference.png`, 1487 × 1058. Implementation: the existing React Notes project, not a new framework or generated mockup. Login and sign-up derive from this selected palette, type system, spacing and controls; there was no separate approved auth reference image.

Reviewed in the real browser at 1487 × 1058 desktop, 768 × 1024 tablet and 390 × 844 phone. Screenshots are JPEG at 1×. `desktop-comparison.jpg` places the source and rendered app together without resizing either image. `desktop-comparison-detail.jpg` compares the same upper 440px from both. Actual working local URL: http://127.0.0.1:43943/notes. This is a review build with a disposable Mongo database and the existing backend, signed login and same-origin proxy.

## Visual comparison

The desktop keeps the selected three-column proportions: navigation about 270px, note list about 374px, editor taking the remaining space. Search and New note sit above the list. Selected notes use a restrained pale yellow surface. The editor has generous space, a clear title and an explicit Save note control.

Warm paper `#f8f7f3`, white editor, dark ink `#141e1a`, yellow `#edc044`, selection `#faf1d4` and subtle rules form one consistent set. Segoe UI/system sans-serif handles the app; the compact Note. wordmark uses Georgia. Existing MUI icons provide familiar search, note, back and delete symbols. No textures, decorative cards, handmade illustrations, external fonts or new image dependencies are required.

Intentional differences from the image: concept dates are omitted because the API supplies no authoritative creation/edit time. The initial save button is disabled until content changes, rather than falsely showing unsaved changes. A related-search icon preserves existing functionality. A fifth fictional note in the rendered comparison was created through the actual UI as a persistence check. Saved titles remain headings because the existing API updates content only. Gradients and raster mockup artifacts were not reproduced.

## Iterations and fixes

1. Initial desktop matched the selected composition. Phone list/editor and matching auth were usable. At 768px, the original three columns left a cramped editor: fixed by switching to the single-pane list/editor layout below 920px. Recaptured tablet editor and list confirm comfortable reading and no horizontal overflow.
2. The secondary view still exposed old Research Folio terms: replaced with Find in notes, Words to find, Your summary and Selected quotes, and moved search above results. Reused the selected palette and sans-serif hierarchy.
3. The phone note picker obscured the form while open: added a clear Done action and verified selecting a note, closing the picker and searching.
4. Temporary summaries and quotes needed clearer warnings: added explicit copy-before-leaving and closing-page-clears-this-text wording. The ordinary search flow does not claim to generate an AI answer.
5. Independent code review found a slow unbounded preview formatter, uncertain-create ID guessing and missing accessible descriptions for duplicate titles. The formatter now processes at most 200 characters with linear splitting; uncertain retries return to the refreshed library; each row references its title and preview separately. Regression tests cover all three. Final automated results are recorded separately in `checks.json`.

## Interaction evidence

Verified normal wrong-password and successful login, logout and actual fresh-account creation; visible form labels, useful error/loading states and retained login input. Both auth modes match the app on desktop and phone. A fresh account displays an honest empty note list.

Created a fictional note, saved it, reloaded, found it through search, edited it and saved again. Cancelling the unsaved-navigation dialog retained the draft. Opened the permanent delete confirmation and used Keep note; no browser deletion was performed. Phone All notes navigation, tablet list/editor switching and keyboard focus destinations were exercised. The browser reported document width equal to viewport width at 390px and 768px.

Selected Grocery list, searched for milk and verified the returned quotation and named source. Pinning, writing a summary and moving between Find in notes and All notes preserved the temporary material. The separate demo review displayed the actual local destination/privacy disclosure and was cancelled before running. Its backend-provided 'synthetic fixture/test adapter' wording remains a test-only disclosure; a live AI service is not configured or represented as working.

## Limits and release status

This is visual and local functional acceptance, not owner aesthetic approval, a full accessibility audit, a physical-device benchmark, or production acceptance. Production remains unchanged. The existing backend dependency findings and required physical phone benchmark remain separate release work. This preview must be reviewed by the owner before publishing.

No unresolved P0/P1/P2 visual findings remain in the selected Notes/login/sign-up scope. Final result: passed.
