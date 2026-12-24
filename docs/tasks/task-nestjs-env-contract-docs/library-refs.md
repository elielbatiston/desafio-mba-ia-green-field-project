---
libs:
  "@nestjs/swagger":
    version: "^11.4.2"
    context7_id: "/nestjs/docs.nestjs.com"
    fetched_at: "2026-12-23T18:35:48-03:00"
  ts-node:
    version: "^10.9.2"
    context7_id: "/typestrong/ts-node"
    fetched_at: "2026-12-23T18:35:48-03:00"
sources_mtime:
  docs/decisions/technical-decisions-nestjs-env-contract-docs.md: "2026-12-23T18:36:02-03:00"
---

# task-nestjs-env-contract-docs — Library References

Distilled docs for the libraries used by TD-01, pulled via Context7. Both are already installed; no new dependency. Items marked **Verified locally** come from the installed code or from a run in the container on 2026-12-23, not from the docs.

### @nestjs/swagger

Used by TD-01. Context7 has no docs indexed for version 11; the current docs were served.

**What the CLI plugin does.** It annotates every DTO property as `@ApiProperty()` would, sets `required` and `type`, and, with `classValidatorShim: true`, turns `class-validator` rules into schema limits. With `introspectComments: true`, comments become descriptions. It only analyzes files ending in `.dto.ts` or `.entity.ts` (`dtoFileNameSuffix`).

**Using it outside the Nest CLI.** The plugin exposes a TypeScript `before` transformer that takes the options and the program:

```js
require('@nestjs/swagger/plugin').before(options, program)
```

**Limits.** Verified locally with version 11.4.2:

- `@ArrayMaxSize` is not exported as `maxItems` (`SignUploadPartsDto.part_numbers`, `CompleteUploadDto.parts`); `@ArrayMinSize` is exported as `minItems`.
- `@IsInt` is exported as `type: number`, not `integer`.
- Response DTOs that already use `@ApiProperty` keep the same content; only the key order changes.
- The plugin also adds response data to controllers, so `GET /` changes in the exported file.

### ts-node

Used by TD-01.

**Custom transformers.** The programmatic `transformers` option accepts an object or a factory that receives the program and returns the transformers. The factory cannot be used with `transpileOnly`. The option is not available as a CLI flag, so the script must call `register()` before it loads the application.

```js
const { options } = require('./nest-cli.json').compilerOptions.plugins[0];

require('ts-node').register({
  transformers: (program) => ({
    before: [require('@nestjs/swagger/plugin').before(options, program)],
  }),
});
require('tsconfig-paths/register');
```

**Verified locally.** This registration, followed by `exportSpec()` from `src/openapi-export.ts`, exported every input DTO with its properties and `GET /auth/confirm-email` with the `token` parameter, in about 7 seconds. `isolatedModules: true` in `tsconfig.json` does not get in the way: `ts-node` still builds the full program. `ts-jest` 29.4.6 does not when that flag is on, so the plugin cannot run inside the Jest process with the current `tsconfig.json`.
