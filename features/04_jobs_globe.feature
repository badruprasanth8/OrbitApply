Feature: Jobs Globe & Company Directory
  Spec: docs/content/04-jobs-globe-and-company-directory.md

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
