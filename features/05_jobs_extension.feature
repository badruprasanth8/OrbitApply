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
    When I post a field-map request to "/api/extension/prepare-fill"
    Then the fill payload carries a non-empty cover note

  Scenario: Save-to-memory pill ships in the broker UI
    Given the backend is healthy
    When I GET binary "/api/extension/download"
    Then the zip broker ships the save-to-memory affordance

  Scenario: Human presses submit by design
    Given the backend is healthy
    When I GET binary "/api/extension/download"
    Then the zip broker instructs human review before submission

  Scenario: Jobs workspace renders the location search picker with job-board links
    Given the app is open in mode "market"
    Then the location search picker and quick-pick cities render

  Scenario: Side panel bundle ships in the extension download
    Given the backend is healthy
    When I GET binary "/api/extension/download"
    Then the zip ships the side panel bundle

  Scenario: Ambient job context extraction ships in the broker
    Given the backend is healthy
    When I GET binary "/api/extension/download"
    Then the zip broker publishes ambient job context

  Scenario: Guided walkthrough milestone reporting ships in the broker
    Given the backend is healthy
    When I GET binary "/api/extension/download"
    Then the zip broker reports walkthrough step milestones

  Scenario: Session analysis is rejected without pairing
    Given the backend is healthy
    Then analyze-session rejects unpaired devices

  Scenario: Side panel walks a live job session end-to-end
    Given the extension harness is live
    When I browse the sandbox job posting
    Then the side panel shows a live fit analysis
    When I pin the job from the side panel
    Then the jobs board carries the pinned posting once
    When I start the guided fill from the side panel
    Then the walkthrough completes steps one to three and pauses at the human gate
    And the sandbox form carries the profile data memory answer and attached pdf
    And the activity timeline records the session milestones

  Scenario: Low-fit honesty gate hides the guided fill
    Given the extension harness is live
    When I browse the low-fit sandbox posting
    Then the guided fill hides behind the low-fit honesty gate
