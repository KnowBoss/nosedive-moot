# [nosedive-moot](kb/01a1ff81-e4a4-7ee8-b083-5633bd4ba143.md)

Moot is a [nosedive](https://github.com/KnowBoss/nosedive) cape for a hero's council of sages. It keeps the record of a pull request's moot rounds and says whether the PR has had a blocker-free round on its current head, so whoever publishes it, a person or an orchestrator's ready check, has one place to ask.

## Moot rounds

- **Round 1 fixes everything in scope:** its blockers, should-fixes and nits are all fixed in the PR. Only a finding whose fix would widen the PR's scope becomes a follow-up issue, and the record says why.
- **From round 2 on, only blockers are fixed in the PR.** New should-fixes and nits become follow-up issues and don't block publish.
- **A blocker is always fixed in the PR**, never followed up.
- **Each round is a full re-moot:** every sage, over the whole PR diff (base to head), not only the fix diff.
- **Rounds repeat until one has no blockers.** Publish waits on a blocker-free round whose head is the PR's current head (a full 40-digit sha); a push after that round needs a new round.

The record lives in `~/.nosedive/moots/rounds/`, one file per PR, outside every checkout so no repo's content can supply or redirect it. Writes to a PR's record are locked, and an unreadable or corrupt record is reported, never read as empty. These actions record and judge rounds whoever ran the sages. A PR is `<owner>/<repo>#<n>`, or a GitHub or Azure DevOps PR link; other links are refused.

## Wear it

```sh
npx -y nosedive@dev crud core:repo "Moot, the council of sages" --name moot --meta:remotes.origin https://github.com/KnowBoss/nosedive-moot.git
npx -y nosedive@dev pass --attach-cape moot --ref main
```

## Commands

Each prints one line of JSON: `{"ok":true,...}`, or `{"ok":false,"error","code"}` and exit code 1.

| Command | What it does |
| --- | --- |
| `moot:round <source>` | Records the PR's next round: `pr`, `head`, optional `round` and `moot`, and `findings`, each with `sage`, `severity` (`blocker`, `should-fix`, `nit`), `finding` and optionally its outcome. |
| `moot:settle <source>` | Sets findings' outcomes in a round: `fixed`, or `follow-up` with the issue's link (and, in round 1, a `why`). Refuses what the rules above don't allow. |
| `moot:verdict <pr> --head <sha>` | The PR's rounds, each finding's status, `clean`, `onHead`, `ready`, and every gap with the command that closes it. |

A source is a YAML or JSON file, or `-` for stdin. For example, round 1 with a blocker and a nit, both fixed, then a clean round 2 on the fixed head:

```sh
npx -y nosedive@dev moot:round - <<'EOF'
pr: example/widgets#12
head: 3f2c9a1e5b7d4c6a8f0e2d4b6c8a0e2f4d6b8c0a
findings:
  - sage: risk
    severity: blocker
    finding: The lock is never released on error
  - sage: simplicity
    severity: nit
    finding: The helper could inline its one caller
EOF
# ... fix both, push ...
npx -y nosedive@dev moot:settle - <<'EOF'
pr: example/widgets#12
round: 1
findings:
  - n: 1
    outcome: fixed
  - n: 2
    outcome: fixed
EOF
# ... re-moot the new head with every sage, on the whole PR diff ...
npx -y nosedive@dev moot:round - <<'EOF'
pr: example/widgets#12
head: 9b1d3f5a7c9e1b3d5f7a9c1e3b5d7f9a1c3e5b7d
findings: []
EOF
npx -y nosedive@dev moot:verdict example/widgets#12 --head 9b1d3f5a7c9e1b3d5f7a9c1e3b5d7f9a1c3e5b7d
```

From round 2 on, a new should-fix or nit is settled as `outcome: follow-up` with its `issue` link instead.

Each action's doc in [kb/](kb/) has its whole usage.

## Tests

```sh
npm ci
npm run core-types   # clones and builds nosedive-core beside this checkout, for its types
npm run typecheck
npm test
```
