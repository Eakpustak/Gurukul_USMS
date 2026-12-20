# 📚 USMS Documentation Index

Read in this order:

| #   | Doc                                                                | What it answers                                                                                              |
| --- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| 1   | [PRD.md](./PRD.md)                                                 | What are we building, for whom, and why? Requirements, NFRs, risks, open questions                           |
| 2   | [FEATURES.md](./FEATURES.md)                                       | Every feature, module by module, with P0/P1/P2 priority                                                      |
| 2a  | [USMS-V2-IMPLEMENTATION-SPEC.md](./USMS-V2-IMPLEMENTATION-SPEC.md) | Detailed requirements for bulk data tools, digital library, automation, API, data model and acceptance tests |
| 3   | [MODULES.md](./MODULES.md)                                         | How the plug-in system and admin on/off toggles work                                                         |
| 4   | [ARCHITECTURE.md](./ARCHITECTURE.md)                               | Stack, structure, request flow, events, evolution to services                                                |
| 5   | [PHASES.md](./PHASES.md)                                           | Roadmap, daily cadence, Definition of Done                                                                   |
| 6   | [DESIGN.md](./DESIGN.md)                                           | Gen-Z visual language, tokens, components, screens                                                           |
| 6a  | [ui-ux-audit/](./ui-ux-audit/README.md)                            | UI/UX audit of every route, issue register and redesign roadmap                                              |
| 7   | [DATABASE.md](./DATABASE.md)                                       | Data model & conventions                                                                                     |
| 8   | [API.md](./API.md)                                                 | REST/OpenAPI conventions & endpoint catalog                                                                  |
| 9   | [RBAC.md](./RBAC.md)                                               | Roles, permissions, scopes                                                                                   |
| 10  | [SECURITY.md](./SECURITY.md)                                       | Threat model, privacy (DPDP), hardening                                                                      |
| 11  | [DEVOPS.md](./DEVOPS.md)                                           | Environments, CI/CD, backups, runbooks                                                                       |
| 11a | [DEPLOY-OCI.md](./DEPLOY-OCI.md)                                   | Deploy to the OCI server (4 steps)                                                                           |
| 12  | [CONTRIBUTING.md](./CONTRIBUTING.md)                               | Daily workflow, conventions, new-module checklist                                                            |
| 13  | [DECISIONS.md](./DECISIONS.md)                                     | ADR log — why we chose what we chose                                                                         |
| 14  | [I18N.md](./I18N.md)                                               | Parent app languages: how they work, how to add texts, who checked them                                      |
| 15  | [mobile-api.md](./mobile-api.md)                                   | The API the Android app uses: school code, sign-in, versions                                                 |
| 16  | [mobile-security.md](./mobile-security.md)                         | How the Android app's sign-in is protected, and what is still to check                                       |
| 17  | [android-architecture.md](./android-architecture.md)               | How the Android app is put together and what differs from the website                                        |
| 18  | [android-build.md](./android-build.md)                             | Building and trying the Android app                                                                          |
| 19  | [android-release.md](./android-release.md)                         | Signing and releasing the app                                                                                |
| 20  | [google-play-checklist.md](./google-play-checklist.md)             | What Google asks for before publishing                                                                       |
| 21  | [mobile-deployment.md](./mobile-deployment.md)                     | The app and the server: settings and order                                                                   |
| —   | [modules/_TEMPLATE.md](./modules/_TEMPLATE.md)                     | Copy for each new module's mini-PRD                                                                          |

**Status:** Phase 0 (Foundation) built — see `PHASES.md`. Module docs live in `modules/` (`core-auth`, `core-rbac`, `core-audit`, `core-modules`, `demo`).
