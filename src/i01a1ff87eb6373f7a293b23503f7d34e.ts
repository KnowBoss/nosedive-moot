import { existsSync } from "node:fs";
import { basename, relative } from "node:path";
import type { Ctx } from "nosedive-core";
import { i01a13354850c7ba3ba5b8ac41a7b6b11 as listKbDocs } from "nosedive-core";
import { i01a1335485c67c95b7efdf2f0e03cfd6 as findBridge } from "nosedive-core";
import { i01a1336a958f71c7beec4db3195c7966 as launch } from "nosedive-core";
import { i01a18e2a3b4b798d98068d4778a158e6 as docKind } from "nosedive-core";

/** Moot's seeded id, which owns the sage, round and verdict kinds. */
export const MOOT_ID = "01a1ff81-e4a4-7ee8-b083-5633bd4ba143";

const QUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;

export type Option = { label: string; means: string };
export type Doc = { id: string; name: string; gist: string; path: string; dir: string; fm: Record<string, unknown>; body: string };
export type Sage = Doc & { email?: string; lens: string };
export type Verdict = { id: string; round: number; sage: string; recommends: string; why: string; own?: Option };
export type Round = { id: string; round: number };
export type Council = { ctx: Ctx; hero: NonNullable<ReturnType<typeof findBridge>>; docs: Doc[]; sages: Sage[] };
export type VerdictSource = { recommends: string; why: string; own?: Option };

/** Reads the hero's docs and finds its council, the docs of moot's sage kind. */
export function i01a1ff87eb6373f7a293b23503f7d34e(ctx: Ctx): Council {
	const hero = findBridge(ctx.cwd);
	if (!hero) throw new Error("there is no nosedive hero here");
	const dirs = [...new Set([hero.kbDir, ...hero.roots.map((root) => root.dir)])].filter((dir) => existsSync(dir));
	const docs = dirs.flatMap((dir) => listKbDocs(dir).map((doc): Doc => ({ id: String(doc.fm.id), name: String(doc.fm.name ?? ""), gist: String(doc.fm.gist ?? ""), path: doc.path, dir, fm: doc.fm, body: doc.body })));
	const sages = docs.filter((doc) => isKind(doc, "sage")).sort((a, b) => a.name.localeCompare(b.name)).map((doc): Sage => ({ ...doc, ...(typeof meta(doc).email === "string" ? { email: meta(doc).email as string } : {}), lens: lensOf(doc.body) }));
	return { ctx, hero, docs, sages };
}

function meta(doc: { fm: Record<string, unknown> }): Record<string, unknown> {
	return (doc.fm.meta ?? {}) as Record<string, unknown>;
}

function isKind(doc: Doc, name: string): boolean {
	try {
		const kind = docKind(doc);
		return kind.owner === MOOT_ID && kind.name === name;
	} catch {
		return false;
	}
}

/** A doc's body under its title. */
export function lensOf(body: string): string {
	return body.replace(/^\s*# .*\n/, "").trim();
}

/** The ids a doc's links name under one rel. */
function linked(doc: Doc, rel: string): string[] {
	const links = Array.isArray(doc.fm.links) ? (doc.fm.links as unknown[]) : [];
	return links.flatMap((link) =>
		link && typeof link === "object" ? Object.entries(link as Record<string, { rel?: unknown } | null>).filter(([, value]) => value?.rel === rel).flatMap(([target]) => QUID.exec(target)?.[0] ?? []) : [],
	);
}

/** The doc a quid, a path ending `<quid>.md` or a name gives, in the hero's roots. */
export function findDoc(council: Council, ref: string): Doc {
	const id = QUID.exec(ref)?.[0];
	const found = council.docs.filter((doc) => (id ? doc.id === id : doc.name === ref));
	if (found.length === 1) return found[0]!;
	if (found.length > 1) throw new Error(`${ref} names ${found.length} docs: ${found.map((doc) => doc.id).join(", ")}`);
	throw new Error(`no doc ${ref} is in this hero's roots`);
}

/** A sage by quid or name; refused naming the council when it is none. */
export function findSage(council: Council, ref: string): Sage {
	const id = QUID.exec(ref)?.[0];
	const sage = council.sages.find((each) => (id ? each.id === id : each.name === ref));
	if (!sage) throw new Error(`no sage ${ref} is on the council${council.sages.length > 0 ? `: ${council.sages.map((each) => each.name).join(", ")}` : `; mint one with \`nosedive crud moot:sage "<gist>" --name <name>\``}`);
	return sage;
}

/** The rounds opened on a doc, oldest first. */
export function roundsOf(council: Council, docId: string): Round[] {
	return council.docs
		.filter((doc) => isKind(doc, "round") && linked(doc, "about.moot").includes(docId))
		.map((doc) => ({ id: doc.id, round: Number(meta(doc).round) }))
		.sort((a, b) => a.round - b.round);
}

/** The verdicts given on a doc, by round then sage. */
export function verdictsOf(council: Council, docId: string): Verdict[] {
	return council.docs
		.filter((doc) => isKind(doc, "verdict") && linked(doc, "about.moot").includes(docId))
		.map((doc): Verdict => {
			const { round, recommends, own } = meta(doc);
			return { id: doc.id, round: Number(round), sage: linked(doc, "by.moot")[0] ?? "", recommends: String(recommends), why: lensOf(doc.body).replace(/^## Reasoning\s*/, "").trim(), ...(own ? { own: own as Option } : {}) };
		})
		.sort((a, b) => a.round - b.round);
}

/** The options a doc puts to the council: its own `meta.options`, then each a sage added in earlier verdicts. */
export function optionsOf(doc: Doc, verdicts: Verdict[], council: Council): (Option & { by?: string })[] {
	const given = Array.isArray(meta(doc).options) ? (meta(doc).options as Option[]) : [];
	const added = verdicts.flatMap((verdict) => (verdict.own ? [{ ...verdict.own, by: `${council.docs.find((each) => each.id === verdict.sage)?.name ?? verdict.sage} in round ${verdict.round}` }] : []));
	return [...given.map(({ label, means }) => ({ label, means })), ...added];
}

/** The first line of a reasoning, kept short. */
export function oneLine(why: string): string {
	const line = why.split("\n").find((each) => each.trim() !== "")?.trim() ?? "";
	return line.length > 100 ? `${line.slice(0, 99)}…` : line;
}

/**
 * Checks what a sage gave: a mapping of `recommends`, `why` and, at most once, `own`, against the labels the doc puts to the council.
 * An `own` option must be new and the one recommended, since a sage that adds an option prefers it to every current one.
 */
export function checkVerdictSource(source: unknown, labels: string[]): VerdictSource {
	if (source === null || typeof source !== "object" || Array.isArray(source)) throw new Error("the source is no mapping of recommends, why and, at most, own");
	const given = source as Record<string, unknown>;
	for (const key of Object.keys(given)) if (!["recommends", "why", "own"].includes(key)) throw new Error(`the source has a field ${key}, which none of recommends, why, own is`);
	const text = (key: string): string => {
		const value = given[key];
		if (typeof value !== "string" || value.trim() === "") throw new Error(`the source gives no ${key}`);
		return value.trim();
	};
	const recommends = text("recommends");
	const why = text("why");
	if (given.own === undefined) {
		if (!labels.includes(recommends)) throw new Error(`recommends ${recommends} is none of the options: ${labels.join(", ") || "(the doc lists none: add one of your own)"}`);
		return { recommends, why };
	}
	if (Array.isArray(given.own)) throw new Error("a sage adds at most one own option");
	const { label, means, ...rest } = (given.own ?? {}) as Record<string, unknown>;
	if (typeof label !== "string" || label.trim() === "" || typeof means !== "string" || means.trim() === "") throw new Error("own gives no label and means");
	if (Object.keys(rest).length > 0) throw new Error(`own has a field ${Object.keys(rest)[0]}, which neither label nor means is`);
	if (labels.includes(label.trim())) throw new Error(`own option ${label.trim()} is an option already: recommend it, and add none`);
	if (recommends !== label.trim()) {
		if (labels.includes(recommends)) throw new Error(`own option ${label.trim()} is given alongside recommends ${recommends}, an option it does not prefer: recommend ${label.trim()}, or add no option`);
		throw new Error(`recommends ${recommends} is none of the options: ${[...labels, label.trim()].join(", ")}`);
	}
	return { recommends, why, own: { label: label.trim(), means: means.trim() } };
}

/** What `moot <doc>` prints: the round opened and, per sage, the brief to hand it. */
export function renderRound(council: Council, doc: Doc, round: number, verdicts: Verdict[]): string {
	const names = council.sages.map((sage) => sage.name).join(", ");
	const lines = [
		`Opened round ${round} of the moot on ${doc.name} (${doc.id}) before ${council.sages.length} sage${council.sages.length === 1 ? "" : "s"}: ${names}.`,
		"Hand each sage its brief, the text between the dashes, then wait for it to record its verdict; `nosedive moot " + doc.name + " --verdicts` shows who has.",
	];
	for (const sage of council.sages) {
		lines.push(
			"",
			sage.email
				? `== ${sage.name}: a real person. Contact ${sage.email} (or look them up by that email in a chat system), send them the brief, and record the verdict they give, as theirs, with the command in it.`
				: `== ${sage.name}: played by a subagent. Spawn one with the brief and no other context, and have it run the command in it.`,
			"-----",
			renderBrief(council, doc, sage, round, verdicts),
			"-----",
		);
	}
	return lines.join("\n");
}

/** The brief for one sage: complete in itself, for a subagent that has seen nothing else. */
export function renderBrief(council: Council, doc: Doc, sage: Sage, round: number, verdicts: Verdict[]): string {
	const options = optionsOf(doc, verdicts, council);
	const prior = verdicts.filter((verdict) => verdict.round < round);
	const first = options[0]?.label ?? "<label>";
	const lines = [
		`You are ${sage.name}, a sage on a council that counsels a pilot before they decide. The doc before the council is "${doc.gist}" (${doc.name}, ${doc.id}); this is round ${round} of its moot.`,
		"",
		"Your lens, the only thing you judge by:",
		"",
		sage.lens || "(none given: judge as a careful engineer would)",
		"",
		`Read the doc from ${council.hero.dir} with \`nosedive crud --read ${doc.id}\` (the file is ${relative(council.hero.dir, doc.path).replace(/\\/g, "/")}).`,
		"",
		options.length > 0 ? "The options before the council:" : "The doc lists no options, so you must add one of your own.",
		...options.map((option) => `  - ${option.label}: ${option.means}${option.by ? ` (added by ${option.by})` : ""}`),
	];
	if (prior.length > 0) {
		lines.push("", "What the council said in earlier rounds:");
		for (const verdict of prior) lines.push(`  - round ${verdict.round}, ${council.docs.find((each) => each.id === verdict.sage)?.name ?? verdict.sage} recommended ${verdict.recommends}: ${oneLine(verdict.why)}`);
	}
	lines.push(
		"",
		"Judge the doc through your lens alone. Recommend exactly one option, by its label. Only when you prefer every current option less than one that is missing, add one option of your own, label and means, the means phrased as the decision it records, and recommend that one. Never add an option and recommend a different one.",
		"",
		"Record your verdict once, from " + council.hero.dir + ":",
		"",
		`  nosedive verdict.moot ${doc.id} --sage ${sage.name} - <<'YAML'`,
		`  recommends: ${first}`,
		"  why: |",
		"    One line saying why, then your reasoning.",
		"  YAML",
		"",
		"With an option of your own, recommend its label and give it:",
		"",
		"  recommends: <your label>",
		"  own: {label: <your label>, means: <the decision it records>}",
		"  why: |",
		"    ...",
		"",
		"(Or write that YAML to a file and pass its path in place of the `-`.) The command refuses what is wrong and says why; fix it and run it again. Then say what you recorded.",
	);
	return lines.join("\n");
}

/** What `moot <doc> --verdicts` prints: each round's verdicts, with who has not answered and every option a sage added. */
export function renderVerdicts(council: Council, doc: Doc, rounds: Round[], verdicts: Verdict[]): string {
	const name = (id: string) => council.docs.find((each) => each.id === id)?.name ?? id;
	const lines = [`${doc.name} (${doc.id}): ${rounds.length} round${rounds.length === 1 ? "" : "s"}`];
	for (const { round } of rounds) {
		const given = verdicts.filter((verdict) => verdict.round === round).sort((a, b) => name(a.sage).localeCompare(name(b.sage)));
		lines.push("", `round ${round}`);
		for (const verdict of given) {
			lines.push(`  ${name(verdict.sage)}: recommends ${verdict.recommends}: ${oneLine(verdict.why)}`);
			if (verdict.own) lines.push(`    adds the option ${verdict.own.label}: ${verdict.own.means}`);
		}
		const waiting = council.sages.filter((sage) => !given.some((verdict) => verdict.sage === sage.id)).map((sage) => sage.name);
		if (waiting.length > 0) lines.push(`  waiting on: ${waiting.join(", ")}`);
	}
	return lines.join("\n");
}

/** Runs one nosedive command in this process, as the hero's crud writes and commits, and returns the doc it printed last; a refusal is thrown. */
export async function runCrud(council: Council, argv: string[], input = ""): Promise<string> {
	const out: string[] = [];
	const err: string[] = [];
	const code = await launch(argv, { ...council.ctx, capes: [...council.ctx.capes], out: (text) => void out.push(text), err: (text) => void err.push(text), stdin: async () => input });
	if (code !== 0) throw new Error(err.join("\n").replace(/^nosedive: /, "") || `nosedive ${argv[0]} failed`);
	return basename(out.join("\n").split("\n").filter(Boolean).at(-1) ?? "", ".md");
}

/** Mints a doc of a moot kind in the root of `dir`, linked to the doc it is about and any other doc, in one more commit. */
export async function mintLinked(council: Council, kind: "round" | "verdict", gist: string, name: string, meta: Record<string, unknown>, links: Record<string, string>, dir: string, body?: string): Promise<string> {
	const root = council.hero.roots.find((each) => each.dir === dir);
	const at = dir === council.hero.kbDir || !root ? [] : ["--at", root.id];
	const flags = Object.entries(meta).flatMap(([key, value]) =>
		value !== null && typeof value === "object" ? Object.entries(value as Record<string, string>).flatMap(([inner, text]) => [`--meta:${key}.${inner}`, JSON.stringify(text)]) : [`--meta:${key}`, JSON.stringify(value)],
	);
	const section = body === undefined ? [] : ["--section:Reasoning", "-"];
	const id = await runCrud(council, [...at, "crud", `moot:${kind}`, gist, "--name", name, ...flags, ...section], body ?? "");
	const keyed = Object.fromEntries(Object.entries(links).map(([target, rel]) => [relative(council.hero.dir, target).replace(/\\/g, "/"), { rel }]));
	await runCrud(council, [...at, "crud", id, "--links", "-"], JSON.stringify(keyed));
	return id;
}
