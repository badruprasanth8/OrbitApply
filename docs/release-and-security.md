# Releases & Security Scanning

resume-scan ships through two GitHub Actions workflows:

- **`.github/workflows/ci.yml`** — on every push/PR to `master`: typecheck,
  full vitest suite, production build (`npm run build`), an informational
  `npm audit --audit-level=high`, and a **strict Trivy filesystem scan**
  (`vuln,misconfig,secret` at `CRITICAL,HIGH`) whose SARIF feeds code scanning.
- **`.github/workflows/release.yml`** — on every `v*` tag: re-runs validation
  + the Trivy gate, then builds desktop installers (Windows/macOS/Linux),
  packages `dist-release/` artifacts, and publishes `backend` + `frontend`
  images to ghcr.io.

## Run Trivy locally

```bash
# install once (or use: docker run aquasec/trivy)
# https://trivy.dev/latest/getting-started/installation/

# same scan CI runs — strict, fails on CRITICAL/HIGH
trivy fs --scanners vuln,misconfig,secret --severity CRITICAL,HIGH \
  --ignore-unfixed --exit-code 1 .

# SARIF output like the workflow produces
trivy fs --scanners vuln,misconfig,secret --severity CRITICAL,HIGH \
  --format sarif --output trivy-results.sarif .

# CycloneDX SBOM like the release attaches
trivy fs --scanners vuln --format cyclonedx --output sbom.cdx.json .

# scan a locally built image before pushing
docker build -f backend.Dockerfile -t resume-scan-backend:scan .
trivy image --severity CRITICAL,HIGH --ignore-unfixed --exit-code 1 resume-scan-backend:scan
```

## Cut a release

```bash
git tag v1.2.3          # must match v* — annotated tags work too
git push origin v1.2.3  # triggers release.yml
```

The workflow creates the GitHub Release first, then every build job appends
its assets:

| Asset | Job |
|---|---|
| `resume-scan-Setup-<tag>.exe` / `<tag>.dmg` / `.AppImage` | `desktop` matrix |
| `resume-scan-<tag>-bundle.tar.gz` — web `dist/` + `server/` + `extension/` + `electron/` + Docker assets | `package` |
| `resume-scan-<tag>-extension.zip` — static MV3 extension | `package` |
| `resume-scan-<tag>-sbom.cdx.json` — CycloneDX SBOM | `package` |
| `SHA256SUMS.txt` — covers all `dist-release/` artifacts | `package` |
| `ghcr.io/<owner>/resume-scan-backend:<tag>` + `:latest` (and `-frontend`) | `docker` |

macOS `.dmg` is unsigned — first launch needs right-click → Open.

## Verify downloads

```bash
# checksums
sha256sum -c SHA256SUMS.txt

# build-provenance attestation (added by the package job)
gh attestation verify resume-scan-<tag>-bundle.tar.gz --repo <owner>/resume-scan
```

## Notes

- **GHAS / SARIF**: SARIF upload in CI is `continue-on-error: true` because
  private repositories without GitHub Advanced Security cannot accept code
  scanning uploads; the Trivy step itself still fails the build.
- **`npm audit`** in CI is informational only (dependency fixes land as normal
  commits, not release blockers).
- Image names under ghcr.io are lowercased by the workflow — pull paths are
  `ghcr.io/<owner>/resume-scan-backend` regardless of repo-name casing.
