Feature: Profiles & Resume Studio
  Spec: docs/content/03-profiles-and-resume-studio.md

  Scenario: Import control accepts PDF files
    Given the backend is healthy
    And the app is open in mode "studio"
    Then the file import input accepts ".pdf"

  Scenario: Chat edits never leak into the master profile
    Given the app is open in mode "ai-editor"
    When I send the copilot prompt "change the accent color to crimson"
    And the draft bar appears
    And I reload the page
    Then the draft bar is absent
    And the master profile accent is unchanged

  Scenario: Completion ring and missing-field alerts are implemented
    Given the backend is healthy
    Then the onboarding implements the completion ring and missing-field alerts

  Scenario: Headshot upload and ATS photo toggle are supported
    Given the backend is healthy
    Then the profile model supports headshot upload and the ATS photo toggle

  Scenario: Explicit save persists the draft
    Given the app is open in mode "ai-editor"
    When I send the copilot prompt "change the accent color to crimson"
    And the draft bar appears
    And I click "Save to Active Profile"
    And I reload the page
    Then the master profile accent is "#BE123C"

  Scenario: Template gallery renders the full collection
    Given the app is open in mode "studio"
    Then the template gallery shows at least 20 templates

  Scenario: A4 preview honors true paper proportions
    Given the app is open in mode "studio"
    Then the A4 preview has 794x1123 proportions

  Scenario: Editorial masthead layout is dramatically distinct from single-column
    Given the backend is healthy
    When I POST a preview-html request for the editorial masthead family with accent "#0052CC"
    Then the compiled HTML renders the editorial masthead family
    And the compiled HTML differs structurally from the single-column family

  Scenario: Dark sidebar layout renders white sidebar typography
    Given the backend is healthy
    When I POST a preview-html sidebar request with accent "#0F172A"
    Then the compiled HTML renders a full-height dark sidebar

  Scenario: Switching templates in the studio visibly transforms the preview document
    Given the app is open in mode "studio"
    When I capture the preview document structure
    And I switch to a different template family in the gallery
    Then the preview document structure transforms visibly

  Scenario: Renderer parity - live preview renders the compiled document in an isolated iframe
    Given the app is open in mode "studio"
    Then the live preview is an iframe whose srcDoc carries the compiled A4 document

  Scenario: Renderer parity - print targets only the pristine A4 document
    Given the app is open in mode "studio"
    Then the print control prints the preview iframe content window

  Scenario: Edit feedback flash and confirmation pill surface on AI edits
    Given the app is open in mode "ai-editor"
    When I send the copilot prompt "change the accent color to crimson"
    Then the edit confirmation pill appears

  Scenario: Undo redo and mirror compare are wired to the revision stack
    Given the backend is healthy
    Then the AI editor source implements undo redo and the mirror compare slider

  Scenario: Two-page resume packs deterministically with page-count parity and zero orphaned headings
    Given the backend is healthy
    When I compile a long two-page resume through the parametric pipeline
    Then the packed document has exactly 2 pages with zero orphaned section headings
    And a PDF export honoring that previewPageCount reports parity true

  Scenario: PDF export returns real selectable document bytes
    Given the backend is healthy
    When I request a PDF export
    Then the response is a valid PDF document

  Scenario: Word export returns a valid OOXML archive
    Given the backend is healthy
    When I request a docx export
    Then the response is a valid zip archive

  Scenario: Zoom controls fit within the viewport at 1280x800
    Given the viewport is 1280x800
    And the app is open in mode "studio"
    Then there is no horizontal overflow
    And there are zero console errors

  Scenario: Verified career evidence cards surface in the knowledge graph panel
    Given the backend is healthy
    Then the knowledge graph panel renders evidence-backed skill cards

  Scenario: Rich text markers render as styled spans in the packed document
    Given the backend is healthy
    When I compile a resume whose bullets carry markdown-lite markers
    Then the packed document renders strong em underline and anchor elements

  Scenario: Footer band renders page numbers name and custom text on every page
    Given the backend is healthy
    When I compile a two-page resume with the footer band enabled
    Then every packed page carries a footer with the candidate name and Page X of 2

  Scenario: US Letter format produces wider shorter pages than A4
    Given the backend is healthy
    When I compile the same resume in A4 and in US Letter
    Then the Letter page is wider and shorter than the A4 page

  Scenario: Accent targets in the customization surface recolor only the toggled elements
    Given the backend is healthy
    When I compile a resume with accent applied to dates only
    Then entry dates carry the accent color while section headings do not

  Scenario: Manual page break forces the section onto a fresh page
    Given the backend is healthy
    When I compile a resume with a page break before the skills section
    Then the skills heading starts page 2 even when page 1 has room

  Scenario: Sanzo Wada harmonic palettes apply the five-role color system to the compiled document
    Given the backend is healthy
    When I compile a resume with the harmonic palette "tyrian-navy-amber" applied
    Then the packed document carries the palette primary and harmonic sidebar colors

  Scenario: Harmonic palette grid and curated font pairings surface in the customize studio
    Given the app is open in mode "studio"
    Then the harmonic palette grid surfaces in the customize studio
    And the curated font pairing presets surface in the customize studio

  Scenario: Clicking a palette swatch recolors the live preview document
    Given the app is open in mode "studio"
    Then clicking a palette swatch recolors the live preview document

  Scenario: Five skill display modes including proficiency dots render distinctly
    Given the app is open in mode "studio"
    Then the skill display picker exposes five modes including dots and bars
    Given the backend is healthy
    Then the dots skill display mode renders proficiency dot rows in the compiled document

  Scenario: Before After mirror slider layers carry zero text bleed guarantees
    Given the backend is healthy
    Then the mirror compare slider layers are bleed-proof
