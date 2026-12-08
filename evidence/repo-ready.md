# Repository ready for the public gate (JR8)

Measured 2026-12-08 08:05 UTC on commit f6c1d3f plus the root `SECURITY.md` commit. The repository stays private; it is
opened by the submission gate, not by hand.

| Check | Command (run from the gate's own config) | Result |
|---|---|---|
| README gate | `gilap readme` | rc 0, pass with 2 warnings (community files, repository description) |
| Event phase | `gilap fasa` | rc 0, phase `build` |
| Secrets in full history | `gitleaks detect --log-opts=--all` through the gate's checker | rc 0, 0 findings |
| Internal notes in history | every path ever committed, matched against the internal-note list | 0 matches |
| Gate decision (dry run) | `hantar.awam --cuba` | `wait`: 111.9 h before close, opens within 24 h of close or on submission |
| Visibility | `gh repo view --json visibility` | `PRIVATE` |

The root `SECURITY.md` is the reporting policy; the self-review stays in `docs/SECURITY.md`. The remaining community
files (contributing guide, code of conduct, changelog, issue templates) and the repository description are left as
warnings.
