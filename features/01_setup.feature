Feature: First-Time Setup
  Spec: docs/content/01-first-time-setup.md

  Scenario: Backend serves the app and health honestly
    Given the backend is healthy
    When I GET "/api/health"
    Then the response JSON is well-formed

  Scenario: Resume extraction is structured and honest about its engine
    Given the backend is healthy
    When I post sample resume text to "/api/resume/extract"
    Then the extraction returns a structured profile with experience
    And the extraction honestly reports its engine

  Scenario: Extension artifact is a valid MV3 package for load-unpacked install
    Given the backend is healthy
    When I GET binary "/api/extension/download"
    Then the response is a valid zip archive
    And the zip manifest declares manifest_version 3

  Scenario: AI provider configuration is honestly reported
    Given the backend is healthy
    When I GET "/api/config/platform"
    Then the provider configuration is well-formed

  Scenario: Email OTP workflow exposes honest human actions
    Given the backend is healthy
    Then the test ATS OTP flow supports submit resend and restart semantics

  Scenario: Docs portal guides first-time setup as the first module
    Given I GET the docs portal HTML
    Then the docs portal renders the module-segregated manual
    And the docs portal is free of leaked markdown headings

  Scenario: Launching the app serves the workspace shell
    Given the backend is healthy
    Then the app shell HTML loads the workspace bundle

  Scenario: Desktop control center docs and tray module are part of the manual
    Given I GET the docs portal HTML
    Then the docs portal renders the control center module
