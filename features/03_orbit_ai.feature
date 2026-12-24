Feature: Orbit AI & Skills
  Spec: docs/content/03-orbit-ai-and-m365-skills.md

  Scenario: Five specialized sub-tabs render and switch
    Given the app is open in mode "orbitai"
    Then I see "Design & UI"
    And I see "Resume Content"
    And I see "Profile & Data"
    And I see "Job Tailor & Cover"
    And I see "Interview & Offer"

  Scenario: Sub-tab bar does not clip at 1280x800
    Given the viewport is 1280x800
    And the app is open in mode "orbitai"
    Then there is no horizontal overflow

    Scenario: M365-style composer renders in the workspace
    Given the app is open in mode "orbitai"
    Then the composer input exists

  Scenario: Voice engine control ships in the composer
    Given the app is open in mode "orbitai"
    Then the composer ships the voice microphone control

  Scenario: Processing shimmer is wired to tool execution
    Given the backend is healthy
    Then the copilot source implements the processing shimmer

  Scenario: Quick examples strip persists after chat history exists
    Given the app is open in mode "orbitai"
    When I send the copilot prompt "change the accent color to crimson"
    And the draft bar appears
    And I click the sub-tab "Resume Content"
    Then I see "Quick examples"
    And I see "@quantify-impact polish my bullets"

  Scenario: Quick example chips carry Guide links into the docs portal
    Given the app is open in mode "orbitai"
    Then the quick examples strip links to the docs portal

  Scenario: Model provider gate reflects real connectivity
    Given the backend is healthy
    Then the provider status endpoint matches the UI provider badge

  Scenario: Grounded generation uses only verified facts
    Given the app is open in mode "orbitai"
    When I click the sub-tab "Interview & Offer"
    And I send the copilot prompt "Prep STAR stories from my resume"
    Then the copilot reply mentions real profile facts

  Scenario: Auto-Route pill backed by declarative subagents renders in the category bar
    Given the app is open in mode "orbitai"
    Then I see "Auto-Route"
