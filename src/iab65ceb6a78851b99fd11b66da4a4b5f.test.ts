import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { runImpl, SHA, withHome } from "../lib/moot/test-home.ts";
import { iab65ceb6a78851b99fd11b66da4a4b5f as round } from "./iab65ceb6a78851b99fd11b66da4a4b5f.ts";

test("round <source> records the next round from a YAML file or JSON on stdin, and fails as JSON", () =>
	withHome(async (home) => {
		writeFileSync(
			join(home, "round.yaml"),
			`pr: https://github.com/example/widgets/pull/12\nhead: ${SHA("a")}\nmoot: q1\nfindings:\n  - sage: risk\n    severity: blocker\n    finding: Deletes the wrong branch\n  - sage: simplicity\n    severity: nit\n    finding: Rename tmp\n`,
		);
		const first = await runImpl(round, home, { source: "round.yaml" });
		assert.equal(first.failed, false);
		assert.deepEqual(first.json, {
			ok: true,
			pr: "example/widgets#12",
			round: 1,
			head: SHA("a"),
			moot: "q1",
			blockers: 1,
			findings: [
				{ n: 1, sage: "risk", severity: "blocker", finding: "Deletes the wrong branch" },
				{ n: 2, sage: "simplicity", severity: "nit", finding: "Rename tmp" },
			],
		});
		const again = await runImpl(round, home, { source: "-" }, JSON.stringify({ pr: "example/widgets#12", head: SHA("a"), findings: [] }));
		assert.equal(again.failed, true);
		assert.equal(again.json.code, "invalid", "the same head after blockers is refused");
		const second = await runImpl(round, home, { source: "-" }, JSON.stringify({ pr: "example/widgets#12", head: SHA("b"), round: 2, findings: [] }));
		assert.deepEqual(second.json, { ok: true, pr: "example/widgets#12", round: 2, head: SHA("b"), blockers: 0, findings: [] });

		const short = await runImpl(round, home, { source: "-" }, "pr: example/widgets#12\nhead: abcdef1\nfindings: []\n");
		assert.equal(short.failed, true);
		assert.deepEqual(Object.keys(short.json), ["ok", "error", "code"]);
		assert.equal(short.json.ok, false);
		assert.equal(short.json.code, "invalid");
		assert.match(short.json.error, /full commit sha/);
		assert.equal((await runImpl(round, home, { source: "missing.yaml" })).json.code, "missing");
		assert.equal((await runImpl(round, home, { source: "-" }, "- a list")).json.code, "invalid");
		assert.equal((await runImpl(round, home, { source: "-" }, `{"pr":"https://forge.example/p?id=1","head":"${SHA("a")}","findings":[]}`)).json.code, "invalid");
	}));
