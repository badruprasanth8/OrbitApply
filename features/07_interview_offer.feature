Feature: Activity, Interview & Offer
  Spec: docs/content/07-activity-interview-and-offer.md

  Scenario: Activity timeline returns paginated events
    Given the backend is healthy
    When I GET "/api/activity"
    Then the activity feed is well-formed with pagination shape

  Scenario: Interview prep is grounded in verified bullets
    Given the backend is healthy
    When I request interview prep via the copilot API
    Then the brief mentions real profile facts
    And the brief invents no unknown companies

  Scenario: Follow-up nudges draft grounded notes
    Given the backend is healthy
    When I request a follow-up note via the copilot API
    Then the copilot response is well-formed

  Scenario: Offer and CTC review produces band-by-band analysis
    Given the backend is healthy
    When I request offer analysis via the copilot API
    Then the copilot response is well-formed

  Scenario: Recruiter outreach stays within the 300-character cap
    Given the backend is healthy
    When I request recruiter outreach via the copilot API
    Then the outreach note is at most 300 characters
