# File ownership (v1): viktor-AEO

Naming: brand "viktor-AEO" in UI, report and docs; technical name "viktor-aeo" for the package, binary and user agent. Use `TOOL_NAME` / `TOOL_SLUG` from src/constants.ts.

Only the owner edits a file. Need a change in someone else's file? Message them (or the Lead for the contract).

| Owner | Files |
|---|---|
| **Lead engineer** | `package.json`, `package-lock.json`, `tsconfig*.json`, `vitest.config.ts`, `.github/**`, `.gitignore`, `README.md`, `docs/**`, `src/types.ts`, `src/constants.ts`, `src/scoring.ts`, `src/parse.ts`, `src/audit.ts`, `src/cli.ts`, `fixtures/**`, `scripts/serve-fixtures.ts`, `scripts/demo.ts`, `scripts/sample-report.ts`, `test/scoring.test.ts`, `test/e2e.test.ts`, `test/web.test.ts`, `docs/WEB.md`, `examples/sample-report.json` |
| **Full-stack engineer** | `src/fetch.ts`, `src/checks/**`, `src/server.ts`, `src/url-guard.ts`, `test/url-guard.test.ts`, `test/server.test.ts`, `test/fetch.test.ts`, `test/checks/**` (or `test/checks.*.test.ts`) |
| **Frontend engineer** | `src/report/**`, `web/**`, `test/web-page.test.ts`, `examples/screenshots/**` (incl. web UI), `test/report.test.ts`, `examples/sample-report.html`, `examples/screenshots/**` |

Dependencies are fixed: `linkedom` (runtime); `typescript`, `tsx`, `vitest`, `@types/node` (dev). Ask the Lead before adding any.
