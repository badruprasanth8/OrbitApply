Feature: Resume Studio & Exports
  Spec: docs/content/02-resume-studio-and-exports.md

  Scenario: Template gallery renders the full collection
    Given the app is open in mode "studio"
    Then the template gallery shows at least 20 templates

  Scenario: A4 preview honors true paper proportions
    Given the app is open in mode "studio"
    Then the A4 preview has 794x1123 proportions

  Scenario: Zoom controls fit within the viewport at 1280x800
    Given the viewport is 1280x800
    And the app is open in mode "studio"
    Then there is no horizontal overflow
    And there are zero console errors

    Scenario: Undo redo and mirror compare are wired to the revision stack
    Given the backend is healthy
    Then the copilot source implements undo redo and the mirror compare slider

  Scenario: PDF export returns real selectable document bytes
    Given the backend is healthy
    When I request a PDF export
    Then the response is a valid PDF document

  Scenario: Word export returns a valid OOXML archive
    Given the backend is healthy
    When I request a docx export
    Then the response is a valid zip archive
