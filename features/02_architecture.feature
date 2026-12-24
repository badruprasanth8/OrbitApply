Feature: System Architecture & Extensions
  Spec: docs/content/02-system-architecture.md

  Scenario: Local engine compiles the unified A4 document
    Given the backend is healthy
    When I POST a preview-html request with accent "#0F766E" and template "classic-ats"
    Then the compiled HTML is a self-contained A4 document with that accent
    And the compiled HTML carries no hardcoded navy sidebar drift

  Scenario: Declarative registry serves the five core subagents
    Given the backend is healthy
    When I GET "/api/subagents"
    Then the registry lists the five core subagents with actions and guardrails

  Scenario: Declarative registry serves the five domain role packs
    Given the backend is healthy
    When I GET "/api/roles"
    Then the registry lists five domain role packs including hr-operations

  Scenario: Extending the system with custom subagents hot-reloads without restart
    Given the backend is healthy
    When I write a temporary role pack "bdd-temp-pack"
    Then the roles registry reflects the new pack without restart
    And I remove the temporary role pack

  Scenario: Guardrail pipeline is documented with all five stages
    Given the backend is healthy
    Then the architecture guide documents all five pipeline stages

  Scenario: Knowledge graph grounding is enforced in generation
    Given the backend is healthy
    When I request interview prep via the copilot API
    Then the brief mentions real profile facts
    And the brief invents no unknown companies

  Scenario: Docs portal embeds the interactive pipeline diagram
    Given I GET the docs portal HTML
    Then the docs portal embeds the guardrail pipeline diagram
    And the docs portal embeds interactive diagrams

  Scenario: Desktop web workspace module serves the app shell
    Given the backend is healthy
    Then the app shell HTML loads the workspace bundle

  Scenario: Extension fill-broker module ships a complete MV3 bundle
    Given the backend is healthy
    When I GET binary "/api/extension/download"
    Then the zip broker correlates fills to specific tabs
