Feature: Apply Workflows, OTP & Vault
  Spec: docs/content/06-apply-workflows-otp-and-vault.md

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

  Scenario: Q&A memory bank honors the 0.84 similarity contract
    Given the backend is healthy
    Then the qa-memory module enforces the documented similarity threshold

  Scenario: OTP endpoints expose honest human actions
    Given the backend is healthy
    Then the test ATS OTP flow supports submit resend and restart semantics
