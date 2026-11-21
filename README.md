# [moot](kb/01a1ff81-e4a4-7ee8-b083-5633bd4ba143.md)

**Development status:** Moot is under active development and is not yet ready for general release. Commands, APIs, and file formats may change without backward compatibility.

Moot puts a doc before a hero's council of sages and gathers each one's verdict as a doc. Run `nosedive moot --help` for the usage and the whole flow.

Copyright (c) 2026 Dan Stace.

Licensed under the [PolyForm Internal Use License 1.0.0](LICENSE). Use and modification for your own or your company's internal business operations are permitted without a license fee. Redistribution is not permitted under this license. This is a source-available license, not an open-source license.

Moot requires [nosedive-core](https://github.com/Nosedive-Devex/nosedive-core), which is separately licensed under MIT.

## Tests

With core checked out and built beside this repo as `core`:

```sh
npm ci
npm run typecheck
NOSEDIVE_CLI=../core/dist/cli.js node ../core/dist/cli.js pass --test 01a1ff81-e4a4-7ee8-b083-5633bd4ba143
```

The tests run a scratch hero wearing moot, so they run `nosedive` as `NOSEDIVE_CLI` names it, else the one on the path. `nosedive help --more` listing `verdict.moot` needs a core that lists nested actions there.
