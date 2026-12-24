Feature: System Tray Control Center
  Spec: docs/content/07-system-tray-control-center.md

  Scenario: Control Center popover renders all four service rows with live status and controls
    Given the app is open in mode "studio"
    When the control center popover renders with a stubbed green state
    Then all four service rows render with live status and controls

  Scenario: Status dot reflects the green aggregate state
    Given the app is open in mode "studio"
    When the control center popover renders with a stubbed green state
    Then the status dot reflects the green aggregate state

  Scenario: Amber state shows core running with the model offline
    Given the app is open in mode "studio"
    When the control center popover renders with a stubbed green state
    Then the amber state shows core running with model offline

  Scenario: Master controls issue global service actions
    Given the app is open in mode "studio"
    When the control center popover renders with a stubbed green state
    Then the master controls issue global service actions
    And service restart buttons issue per-service actions

  Scenario: Live log drawer streams recent service output
    Given the app is open in mode "studio"
    When the control center popover renders with a stubbed green state
    Then the log drawer streams recent service output lines

  Scenario: Launch at login toggle and pairing code copy work in the popover
    Given the app is open in mode "studio"
    When the control center popover renders with a stubbed green state
    Then the launch at login toggle round-trips the OS preference
    And the copy pairing code button confirms the copy

  Scenario: Closing the window hides to tray and Quit shuts services down
    Given the backend is healthy
    Then closing the window hides to tray and quit shuts the platform down cleanly

  Scenario: Service manager auto-detects Docker and Ollama runtimes
    Given the backend is healthy
    Then the service manager passes its platform detection contract
