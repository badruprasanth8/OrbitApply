---
title: "Browser extension setup"
description: "Pair a Chromium MV3 extension for guided application form fill."
---

1. Open Settings in resume-scan and download the extension package.
2. Open `chrome://extensions`.
3. Enable Developer Mode.
4. Choose **Load unpacked** and select the extracted extension folder.
5. Pair the extension with the local backend.

The extension may map and fill fields, but it must not silently submit applications, bypass CAPTCHA or OTP, invent answers, or mark an application submitted without positive evidence. Low-confidence fields pause for human review.
