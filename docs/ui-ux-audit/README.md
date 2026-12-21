# UI/UX audit and redesign

Audit of the whole app on 2026-12-20 and the plan that follows from it. Steps M6a (phone repairs) and M6b (menu, phone bar, profile, page header) are done.

| What                                         | Count                                                    |
| -------------------------------------------- | -------------------------------------------------------- |
| Routes                                       | 103                                                      |
| Inspected in a real browser                  | 101                                                      |
| Blocked                                      | 2 (`/demo`, `/privacy/requests/$requestId`)              |
| Pages opened (dashboard once per staff role) | 112, of which 110 loaded                                 |
| Widths measured on each                      | 320, 360, 375, 390, 412, 430, 600, 768, 1024, 1280, 1440 |
| Dialogs opened and closed                    | 83                                                       |
| Routes wider than a phone screen             | 20 before, 0 after M6a                                   |
| Issues by root cause                         | 26: 10 P1, 10 P2, 6 P3                                   |
| In progress / fixed / verified               | 2 / 0 / 13                                               |

- [route-inventory.md](route-inventory.md): every route and what was found
- [issue-register.md](issue-register.md): each problem, its cause and when it counts as done
- [modules/](modules/): the same, module by module
- [desktop-audit.md](desktop-audit.md), [mobile-audit.md](mobile-audit.md), [android-audit.md](android-audit.md), [accessibility-audit.md](accessibility-audit.md)
- [design-system.md](design-system.md), [design-decisions.md](design-decisions.md)
- [implementation-roadmap.md](implementation-roadmap.md), [verification-report.md](verification-report.md)

Statuses: NOT_INSPECTED, DISCOVERED, TRIAGED, APPROVED, IN_PROGRESS, BLOCKED, FIXED, VERIFIED. VERIFIED needs a new measured run.

## Measuring again

```
pnpm exec tsx tools/ui-audit/serve.ts <state-dir>                        # demo school on :5327, stays up
AXE_PATH=<axe.min.js> pnpm exec tsx tools/ui-audit/crawl.ts <state-dir>  # another terminal
pnpm exec tsx tools/ui-audit/crawl.ts <state-dir> --landscape            # phones on their side: 640×360, 740×360, 915×412
```

It uses the manual's made-up school in its own `ui_audit` schema of the TEST database, never the development one. `axe-core` is not a project dependency: install it anywhere and point `AXE_PATH` at its `axe.min.js`.

Two runs at once: give the second `UI_AUDIT_RUN=2` on both commands (ports 4337 / 5337, schema `ui_audit_2`). `serve.ts` refuses to start on ports in use, so it can't reset a run that is still up. `--diary=<date>` opens a written class diary.
