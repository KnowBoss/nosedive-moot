import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MootError } from "./errors.ts";

// A PR's moot rounds. Round 1 fixes its blockers, should-fixes and nits alike; only a finding whose fix would widen the
// PR's scope is followed up instead. From round 2 on, each round is a full re-moot (every sage, the whole PR diff), but
// only blockers are fixed in the PR; new should-fixes and nits are followed up. Rounds repeat until one has no
// blockers, and the PR is ready only once a blocker-free round ran on its current head and every finding is settled.

export const SEVERITIES = ["blocker", "should-fix", "nit"] as const;
export type Severity = (typeof SEVERITIES)[number];
export const OUTCOMES = ["fixed", "follow-up"] as const;
export type Outcome = (typeof OUTCOMES)[number];

export type Finding = { n: number; sage: string; severity: Severity; finding: string; outcome?: Outcome; issue?: string };
export type Round = { round: number; head: string; moot?: string; at: string; findings: Finding[] };
export type PrRecord = { pr: string; rounds: Round[] };

/** What a finding came to: fixed in round 1, fixed as a blocker in a later round, followed up, or still open. */
export type Status = "fixed-in-round-1" | "fixed-as-blocker" | "followed-up" | "open";
export type Gap = { code: "no-rounds" | "blockers" | "stale-head" | "unsettled"; message: string; fix: string; round?: number; finding?: number };

const invalid = (message: string) => new MootError(`moot: ${message}`, "invalid");

/**
 * The PR's one spelling: `<owner>/<repo>#<n>` for GitHub (a `github.com/<owner>/<repo>/pull/<n>` link becomes it),
 * else the link itself without its query, fragment or trailing slash.
 */
export function normalizePr(pr: unknown): string {
	if (typeof pr !== "string" || pr.trim() === "") throw invalid("give the PR as <owner>/<repo>#<n> or its link");
	const text = pr.trim();
	const short = /^([\w.-]+)\/([\w.-]+)#(\d+)$/.exec(text);
	if (short) return `${short[1]}/${short[2]}#${Number(short[3])}`.toLowerCase();
	let url: URL;
	try {
		url = new URL(text);
	} catch {
		throw invalid(`not a PR: ${text} (give <owner>/<repo>#<n> or the PR's link)`);
	}
	if (url.protocol !== "https:" && url.protocol !== "http:") throw invalid(`not a PR link: ${text}`);
	const gh = /^\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)\/?$/.exec(url.pathname);
	if (url.hostname.toLowerCase() === "github.com" && gh) return `${gh[1]}/${gh[2]}#${Number(gh[3])}`.toLowerCase();
	return `${url.origin}${url.pathname.replace(/\/+$/, "")}`.toLowerCase();
}

/** A commit: 7 to 40 hex digits, lowercased. */
export function normalizeHead(head: unknown, what = "head"): string {
	if (typeof head !== "string" || !/^[0-9a-f]{7,40}$/i.test(head.trim())) throw invalid(`${what} must be a commit sha (7 to 40 hex digits), not ${JSON.stringify(head ?? null)}`);
	return head.trim().toLowerCase();
}

/** Whether two shas name the same commit: one is the other's prefix. */
export const sameHead = (a: string, b: string) => a.startsWith(b) || b.startsWith(a);

/** The record's file: `.nosedive/local/moot/rounds/<hash of the PR>.json` in the hero (gitignored). */
export const roundsFile = (hero: string, pr: string) => join(hero, ".nosedive", "local", "moot", "rounds", `${createHash("sha256").update(pr).digest("hex").slice(0, 16)}.json`);

export function readRecord(hero: string, pr: string): PrRecord {
	let text: string;
	try {
		text = readFileSync(roundsFile(hero, pr), "utf8");
	} catch {
		return { pr, rounds: [] };
	}
	const rec = JSON.parse(text) as PrRecord;
	if (rec.pr !== pr) throw new MootError(`moot: ${roundsFile(hero, pr)} holds ${rec.pr}, not ${pr}`, "failed");
	return rec;
}

function writeRecord(hero: string, rec: PrRecord): void {
	const file = roundsFile(hero, rec.pr);
	mkdirSync(join(file, ".."), { recursive: true });
	writeFileSync(`${file}.tmp`, `${JSON.stringify(rec, null, "\t")}\n`);
	renameSync(`${file}.tmp`, file);
}

function only(where: string, value: Record<string, unknown>, keys: string[]): void {
	const extra = Object.keys(value).filter((k) => !keys.includes(k));
	if (extra.length) throw invalid(`${where} has unknown field${extra.length > 1 ? "s" : ""} ${extra.join(", ")} (it takes ${keys.join(", ")})`);
}

function line(value: unknown, what: string): string {
	if (typeof value !== "string" || value.trim() === "") throw invalid(`${what} must be a non-empty string`);
	if (/[\r\n]/.test(value.trim())) throw invalid(`${what} must be one line`);
	return value.trim();
}

function issueLink(value: unknown, what: string): string {
	const text = typeof value === "string" ? value.trim() : "";
	if (/^[\w.-]+\/[\w.-]+#\d+$/.test(text)) return text;
	try {
		const url = new URL(text);
		if (url.protocol === "https:" || url.protocol === "http:") return text;
	} catch {}
	throw invalid(`${what} needs the follow-up issue's link (a URL or <owner>/<repo>#<n>)`);
}

/**
 * Checks an outcome against the rules: a follow-up carries its issue's link; a blocker is fixed in the PR, never
 * followed up; from round 2 on, a should-fix or nit is followed up, never fixed in the PR.
 */
function outcomeOf(raw: Record<string, unknown>, severity: Severity, round: number, what: string): Pick<Finding, "outcome" | "issue"> {
	if (raw.outcome === undefined || raw.outcome === null) {
		if (raw.issue !== undefined) throw invalid(`${what}: an issue goes with outcome follow-up`);
		return {};
	}
	if (!OUTCOMES.includes(raw.outcome as Outcome)) throw invalid(`${what}: outcome must be ${OUTCOMES.join(" or ")}, not ${JSON.stringify(raw.outcome)}`);
	const outcome = raw.outcome as Outcome;
	if (outcome === "fixed") {
		if (raw.issue !== undefined) throw invalid(`${what}: an issue goes with outcome follow-up, not fixed`);
		if (round > 1 && severity !== "blocker") throw invalid(`${what}: from round 2 on only blockers are fixed in the PR; follow this ${severity} up (outcome follow-up, with its issue)`);
		return { outcome };
	}
	if (severity === "blocker") throw invalid(`${what}: a blocker is fixed in the PR, never followed up (if it doesn't block, record it as a should-fix)`);
	return { outcome, issue: issueLink(raw.issue, what) };
}

/** Records the PR's next round, from a `moot:round` source. */
export function recordRound(hero: string, source: Record<string, unknown>, now = new Date()): { record: PrRecord; round: Round } {
	only("the source", source, ["pr", "head", "round", "moot", "findings"]);
	const pr = normalizePr(source.pr);
	const head = normalizeHead(source.head);
	const rec = readRecord(hero, pr);
	const next = rec.rounds.length + 1;
	if (source.round !== undefined && source.round !== next) throw invalid(`${pr} has ${rec.rounds.length} round${rec.rounds.length === 1 ? "" : "s"}: the next is ${next}, not ${JSON.stringify(source.round)}`);
	const prev = rec.rounds.at(-1);
	if (prev && sameHead(prev.head, head) && prev.findings.some((f) => f.severity === "blocker"))
		throw invalid(`round ${prev.round} had blockers on ${prev.head}: fix them, push, and re-moot the new head, not ${head} again`);
	if (!Array.isArray(source.findings)) throw invalid("findings must be a list (empty for a round with none)");
	const findings = source.findings.map((raw, i): Finding => {
		const what = `finding ${i + 1}`;
		if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw invalid(`${what} must be a mapping`);
		const f = raw as Record<string, unknown>;
		only(what, f, ["sage", "severity", "finding", "outcome", "issue"]);
		if (!SEVERITIES.includes(f.severity as Severity)) throw invalid(`${what}: severity must be ${SEVERITIES.join(", ")}, not ${JSON.stringify(f.severity ?? null)}`);
		const severity = f.severity as Severity;
		return { n: i + 1, sage: line(f.sage, `${what}: sage`), severity, finding: line(f.finding, `${what}: finding`), ...outcomeOf(f, severity, next, what) };
	});
	const round: Round = { round: next, head, ...(source.moot === undefined ? {} : { moot: line(source.moot, "moot") }), at: now.toISOString(), findings };
	rec.rounds.push(round);
	writeRecord(hero, rec);
	return { record: rec, round };
}

/** Sets outcomes of findings in a recorded round, from a `moot:settle` source. Writes nothing unless every one passes. */
export function settle(hero: string, source: Record<string, unknown>): { record: PrRecord; round: Round } {
	only("the source", source, ["pr", "round", "findings"]);
	const pr = normalizePr(source.pr);
	const rec = readRecord(hero, pr);
	if (!rec.rounds.length) throw new MootError(`moot: no round is recorded for ${pr}: record one with moot:round`, "missing");
	if (!Number.isInteger(source.round)) throw invalid("round must be a round number");
	const round = rec.rounds.find((r) => r.round === source.round);
	if (!round) throw new MootError(`moot: ${pr} has no round ${String(source.round)} (it has 1 to ${rec.rounds.length})`, "missing");
	if (!Array.isArray(source.findings) || !source.findings.length) throw invalid("findings must list at least one finding to settle");
	const updates = source.findings.map((raw, i) => {
		const what = `settle ${i + 1}`;
		if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw invalid(`${what} must be a mapping`);
		const u = raw as Record<string, unknown>;
		only(what, u, ["n", "outcome", "issue"]);
		const finding = round.findings.find((f) => f.n === u.n);
		if (!finding) throw new MootError(`moot: round ${round.round} of ${pr} has no finding ${JSON.stringify(u.n ?? null)} (it has ${round.findings.length})`, "missing");
		if (u.outcome === undefined) throw invalid(`${what}: give an outcome, ${OUTCOMES.join(" or ")}`);
		return { finding, outcome: outcomeOf(u, finding.severity, round.round, `round ${round.round} finding ${finding.n}`) };
	});
	for (const { finding, outcome } of updates) {
		delete finding.issue;
		Object.assign(finding, outcome);
	}
	writeRecord(hero, rec);
	return { record: rec, round };
}

export function statusOf(f: Finding, round: number): Status {
	if (f.outcome === "follow-up") return "followed-up";
	if (f.outcome === "fixed") return round === 1 ? "fixed-in-round-1" : "fixed-as-blocker";
	return "open";
}

const blockersIn = (r: Round) => r.findings.filter((f) => f.severity === "blocker").length;

/** The PR's verdict on `head`: its rounds, whether the latest is clean and on `head`, and every gap to ready. */
export function verdict(rec: PrRecord, head: string) {
	const gaps: Gap[] = [];
	const record = "nosedive moot:round <source>";
	const latest = rec.rounds.at(-1);
	if (!latest) gaps.push({ code: "no-rounds", message: `no moot round is recorded for ${rec.pr}`, fix: `moot the PR on ${head} (every sage, the whole PR diff), then record it: ${record}` });
	else if (blockersIn(latest)) {
		gaps.push({ code: "blockers", round: latest.round, message: `round ${latest.round} (on ${latest.head}) has ${blockersIn(latest)} blocker${blockersIn(latest) === 1 ? "" : "s"}`, fix: `fix each in the PR (nosedive moot:settle <source>, outcome fixed), push, then re-moot the new head (every sage, the whole PR diff) and record it: ${record}` });
	} else if (!sameHead(latest.head, head)) {
		gaps.push({ code: "stale-head", round: latest.round, message: `round ${latest.round} was clean on ${latest.head}, but the PR's head is ${head}`, fix: `re-moot ${head} (every sage, the whole PR diff) and record it: ${record}` });
	}
	for (const r of rec.rounds) {
		for (const f of r.findings) {
			if (f.outcome) continue;
			if (r === latest && f.severity === "blocker") continue; // the blockers gap covers it
			const settle = "nosedive moot:settle <source>";
			const fix =
				r.round === 1 ? `fix it in the PR (outcome fixed), or, only if its fix would widen the PR's scope, file an issue (outcome follow-up, with its link): ${settle}`
				: f.severity === "blocker" ? `it was fixed before round ${r.round + 1}: mark it (outcome fixed): ${settle}`
				: `file a follow-up issue and record it (outcome follow-up, with its link); from round 2 on it isn't fixed in the PR: ${settle}`;
			gaps.push({ code: "unsettled", round: r.round, finding: f.n, message: `round ${r.round} ${f.severity} ${f.n} (${f.sage}) has no outcome: ${f.finding}`, fix });
		}
	}
	const clean = !!latest && blockersIn(latest) === 0;
	const onHead = !!latest && sameHead(latest.head, head);
	return {
		pr: rec.pr,
		head,
		rounds: rec.rounds.map((r) => ({ round: r.round, head: r.head, ...(r.moot ? { moot: r.moot } : {}), at: r.at, blockers: blockersIn(r), findings: r.findings.map((f) => ({ ...f, status: statusOf(f, r.round) })) })),
		latest: latest?.round ?? null,
		clean,
		onHead,
		ready: gaps.length === 0,
		gaps,
	};
}
