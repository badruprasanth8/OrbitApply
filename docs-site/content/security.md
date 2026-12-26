---
title: "Security and trust model"
description: "Local-first data boundary, AI safety gates, and application automation boundaries."
---

resume-scan is local-first: the API binds loopback by default, state stays on the machine, and credentials are stored encrypted where supported. The Trust Shield blocks prompt injection and fabrication before model execution. Browser automation pauses for CAPTCHA, OTP, low-confidence answers, and final submission review.

Security properties are enforced through tests and CI, including Trivy vulnerability scanning, hostile file fixtures, TypeScript checks, unit/integration tests, and template/PDF validation.
