Feature: Activity, Vault & Settings
  Spec: docs/content/06-activity-vault-and-settings.md

  Scenario: Activity timeline returns paginated events
    Given the backend is healthy
    When I GET "/api/activity"
    Then the activity feed is well-formed with pagination shape

  Scenario: Follow-up nudges draft grounded notes
    Given the backend is healthy
    When I request a follow-up note via the copilot API
    Then the copilot response is well-formed

  Scenario: Offer and CTC review produces band-by-band analysis
    Given the backend is healthy
    When I request offer analysis via the copilot API
    Then the copilot response is well-formed

  Scenario: Review-before-sending is the default posture
    Given the backend is healthy
    When I GET "/api/apply/config"
    Then review before sending is enabled by default

  Scenario: Pace presets Gentle Balanced and Fast render in the apply workspace
    Given the app is open in mode "autopilot"
    Then I see "Gentle"
    And I see "Balanced"
    And I see "Fast"

  Scenario: Pause All and Stop controls are reachable in the apply workspace
    Given the app is open in mode "autopilot"
    Then the apply workspace exposes pause and stop controls

  Scenario: Credential vault encrypts with AES-256-GCM
    Given the backend is healthy
    Then the vault store proves AES-256-GCM roundtrip integrity

  Scenario: Saved screening answers honor the 0.84 similarity contract
    Given the backend is healthy
    Then the qa-memory module enforces the documented similarity threshold

  Scenario: Settings workspace renders the card grid
    Given the app is open in mode "ailab"
    Then there is no horizontal overflow
    And there are zero console errors

  Scenario: Bell action center is present in the overview
    Given the app is open in mode "status"
    Then the bell action center control exists

  Scenario: Purge endpoints are confirmation-guarded
    Given the backend is healthy
    When I POST to "/api/system/purge-applications" without confirmation
    Then the response refuses the purge

  Scenario: Rendered UI is free of external product metaphors
    Given the app is open in mode "studio"
    Then the rendered app DOM is free of external product metaphors
    And the rendered docs portal DOM is free of external product metaphors
