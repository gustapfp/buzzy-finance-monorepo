---
description: Which file of an infra module holds what - public calls, helpers, constants, types, shared utilities
paths:
  - "apps/api/app/infra/**/*.ts"
---

# Infra modules

A module that talks to the outside lives in `apps/api/app/infra/<module>/`. `infra/pluggy/` is the example to copy.

| File                                   | What it holds                                                                   |
| -------------------------------------- | ------------------------------------------------------------------------------- |
| `<module>.ts`, e.g. `pluggyGateway.ts` | Only the functions the module exports, and the export itself                    |
| `helpers.ts`                           | Every function those calls use and nobody outside the module needs              |
| `consts.ts`                            | Every constant. ESLint refuses an uppercase constant declared in any other file |
| `types.ts`                             | The module's types                                                              |

A function that knows nothing about the module, such as `parseJsonRecord`, goes in `apps/api/app/infra/utils.ts`. Look there before writing one.
