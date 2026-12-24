Feature: Jobs, Company Directory & Extension Fill
  Spec: docs/content/05-jobs-directory-and-extension-fill.md

  Scenario: Company directory exposes the curated registry
    Given the backend is healthy
    When I GET "/api/companies?limit=1"
    Then the directory reports at least 1000 companies

  Scenario: Jobs workspace renders without errors
    Given the app is open in mode "market"
    Then there are zero console errors

  Scenario: Domain-accurate role metadata in the company directory
    Given the backend is healthy
    When I GET "/api/companies?limit=5"
    Then company entries carry domain industry and role metadata

  Scenario: Affinity scoring and fit signals exist in the payload shape
    Given the backend is healthy
    When I GET "/api/companies?limit=5"
    Then the payload shape supports fit and warning signals

  Scenario: Copy-paste job importer extracts real structure
    Given the backend is healthy
    When I post a raw job posting to "/api/jd/analyze"
    Then the importer extracts a title and requirements

  Scenario: Company detail content is actionable
    Given the backend is healthy
    When I GET "/api/companies?limit=5"
    Then company entries carry dossier detail content

  Scenario: Downloaded extension is a complete MV3 bundle
    Given the backend is healthy
    When I GET binary "/api/extension/download"
    Then the zip contains "manifest.json"

  Scenario: Staying alive in MV3 via chrome alarms keepalive
    Given the backend is healthy
    When I GET binary "/api/extension/download"
    Then the zip service worker uses chrome alarms keepalive

  Scenario: Per-tab job correlation in the broker logic
    Given the backend is healthy
    When I GET binary "/api/extension/download"
    Then the zip broker correlates fills to specific tabs

  Scenario: Cover notes are never empty in fill payloads
    Given the backend is healthy
    When I post a field-map request to "/api/extension/field-map"
    Then the fill payload carries a non-empty cover note

  Scenario: Save-to-memory pill ships in the broker UI
    Given the backend is healthy
    When I GET binary "/api/extension/download"
    Then the zip broker ships the save-to-memory affordance

  Scenario: Human presses submit by design
    Given the backend is healthy
    When I GET binary "/api/extension/download"
    Then the zip broker instructs human review before submission

  Scenario: Jobs workspace renders the interactive region map with hub chips
    Given the app is open in mode "market"
    Then the region map canvas and hub chips render
