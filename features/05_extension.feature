Feature: Chrome Extension Broker
  Spec: docs/content/05-chrome-extension-broker.md

  Scenario: Extension downloads as a valid zip archive
    Given the backend is healthy
    When I GET binary "/api/extension/download"
    Then the response is a valid zip archive

  Scenario: Downloaded extension is a complete MV3 bundle
    Given the backend is healthy
    When I GET binary "/api/extension/download"
    Then the zip contains "manifest.json"
    And the zip manifest declares manifest_version 3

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
