Feature: Onboarding & Profiles
  Spec: docs/content/01-onboarding-and-profiles.md

  Scenario: Import control accepts PDF files
    Given the backend is healthy
    And the app is open in mode "studio"
    Then the file import input accepts ".pdf"

  Scenario: Extraction endpoint structures resume text honestly
    Given the backend is healthy
    When I post sample resume text to "/api/resume/extract"
    Then the extraction returns a structured profile with experience
    And the extraction honestly reports its engine

  Scenario: Chat edits never leak into the master profile
    Given the app is open in mode "orbitai"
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
    Given the app is open in mode "orbitai"
    When I send the copilot prompt "change the accent color to crimson"
    And the draft bar appears
    And I click "Save to Active Profile"
    And I reload the page
    Then the master profile accent is "#BE123C"
