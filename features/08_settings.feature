Feature: Overview, Notifications & Settings
  Spec: docs/content/08-overview-notifications-and-settings.md

  Scenario: Settings workspace renders the Avira card grid
    Given the app is open in mode "ailab"
    Then there is no horizontal overflow
    And there are zero console errors

  Scenario: Bell action center is present in the overview
    Given the app is open in mode "status"
    Then the bell action center control exists

  Scenario: Provider configuration is honestly reported
    Given the backend is healthy
    When I GET "/api/config/platform"
    Then the provider configuration is well-formed

  Scenario: Purge endpoints are confirmation-guarded
    Given the backend is healthy
    When I POST to "/api/system/purge-applications" without confirmation
    Then the response refuses the purge

  Scenario: Docs portal serves all 8 pillar sections
    Given the backend is healthy
    When I GET the docs portal HTML
    Then the docs portal renders 8 pillar sections
    And the docs portal embeds interactive diagrams
