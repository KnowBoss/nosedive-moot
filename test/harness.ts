import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import { after } from "node:test";

/** The cape under test: the directory above this one. */
const CAPE = resolve(import.meta.dirname, "..");

export type Run = { code: number; out: string; err: string };

/**
 * Runs nosedive in a directory. It is the `nosedive` on the path, or the core build NOSEDIVE_CLI names: a core
 * that hides nested actions from `help` and lists them under `help --more` is what the help tests need.
 */
export function nosedive(args: string[], cwd: string, input = ""): Run {
	const windows = process.platform === "win32";
	const quoted = windows ? args.map((arg) => (/[\s"<>|&]/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg)) : args;
	const cli = process.env.NOSEDIVE_CLI;
	const env = { ...process.env, NODE_TEST_CONTEXT: undefined, NOSEDIVE_HERO: undefined, NOSEDIVE_AT: undefined };
	const result = cli
		? spawnSync("node", [cli, ...quoted], { cwd, input, encoding: "utf8", shell: windows, env: env as NodeJS.ProcessEnv })
		: spawnSync("nosedive", quoted, { cwd, input, encoding: "utf8", shell: windows, env: env as NodeJS.ProcessEnv });
	return { code: result.status ?? 1, out: (result.stdout ?? "").trim(), err: (result.stderr ?? "").trim() };
}

export function ok(result: Run): string {
	assert.equal(result.code, 0, result.err);
	return result.out;
}

export function git(args: string[], cwd: string): string {
	const result = spawnSync("git", args, { cwd, encoding: "utf8" });
	assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
	return result.stdout.trim();
}

const quid = (output: string) => basename(output.split("\n").at(-1)!, ".md");

export type Hero = {
	dir: string;
	/** Runs nosedive in the hero. */
	run(args: string[], input?: string): Run;
	/** Mints a doc to put before the council, with `options`, and returns its quid. */
	doc(name: string, options?: { label: string; means: string }[]): string;
	/** Mints a sage with a lens, and an email when it is a real person, and returns its quid. */
	sage(name: string, lens: string, email?: string): string;
	/** The text of a doc of the hero. */
	read(id: string): string;
	/** The ids of the hero's docs of a kind, in id order. */
	ofKind(kind: string): string[];
	/** Commits made since the hero was ready. */
	commits(): number;
	/** Whether the hero's tree is clean. */
	clean(): boolean;
};

/**
 * A scratch hero wearing the moot cape as a registered repo, cloned from a local origin that holds the cape as it is
 * on disk now, so its kinds are published as a hero finds them.
 */
export function hero(): Hero {
	const root = mkdtempSync(join(tmpdir(), "moot-cape-"));
	after(() => rmSync(root, { recursive: true, force: true }));
	const dir = join(root, "hero");
	const origin = join(root, "moot.git").replace(/\\/g, "/");
	const src = join(root, "moot-src");
	git(["init", "-q", "--bare", "-b", "main", origin], root);
	cpSync(CAPE, src, { recursive: true, filter: (path) => !/^(node_modules|\.git|\.nosedive\/(capes|cache|local))$/.test(relative(CAPE, path).replace(/\\/g, "/")) });
	git(["init", "-q", "-b", "main"], src);
	git(["config", "user.name", "Moot Test"], src);
	git(["config", "user.email", "moot@example.com"], src);
	git(["add", "-A"], src);
	git(["commit", "-qm", "the moot cape"], src);
	git(["push", "-q", origin, "HEAD:refs/heads/main"], src);

	git(["init", "-q", "-b", "main", dir], root);
	git(["config", "user.name", "Moot Test"], dir);
	git(["config", "user.email", "moot@example.com"], dir);
	const run = (args: string[], input = "") => nosedive(args, dir, input);
	ok(run(["seed", "--workspace"]));
	const repo = quid(ok(run(["crud", "core:repo", "The moot cape", "--name", "moot", "--meta:trunk", "main", "--meta:remotes.origin", JSON.stringify(origin)])));
	ok(run(["pass", "--attach-cape", repo, "--ref", "main"]));
	ok(run(["crud", "core:kind", "A topic to put before the council", "--name", "topic", "--meta", "-"], JSON.stringify({ schema: { type: "object", additionalProperties: true } })));
	const ready = Number(git(["rev-list", "--count", "HEAD"], dir));

	return {
		dir,
		run,
		doc: (name, options = [{ label: "now", means: "Ship it now" }, { label: "later", means: "Ship it later" }]) => quid(ok(run(["crud", "topic", `About ${name}`, "--name", name, "--meta", "-"], JSON.stringify({ options })))),
		sage: (name, lens, email) => {
			const id = quid(ok(run(["crud", "moot:sage", `Judges ${name}`, "--name", name, ...(email ? ["--meta:email", JSON.stringify(email)] : [])])));
			ok(run(["crud", id, "--body", "-"], `# ${name}\n\n${lens}\n`));
			return id;
		},
		read: (id) => readFileSync(join(dir, "self", `${id}.md`), "utf8"),
		ofKind: (kind) => readIds(dir, kind),
		commits: () => Number(git(["rev-list", "--count", "HEAD"], dir)) - ready,
		clean: () => git(["status", "--porcelain", "--untracked-files=all"], dir) === "",
	};
}

function readIds(dir: string, kind: string): string[] {
	const files = git(["ls-files", "self"], dir).split("\n").filter(Boolean);
	return files.filter((file) => new RegExp(`^kind: ${kind}$`, "m").test(readFileSync(join(dir, file), "utf8"))).map((file) => basename(file, ".md")).sort();
}

/** A verdict source, which tests spoil one field at a time. */
export function verdict(change: Record<string, unknown> = {}): string {
	const base = { recommends: "now", why: "It is cheap to undo.\nAnd the risk is low." };
	return JSON.stringify(Object.fromEntries(Object.entries({ ...base, ...change }).filter(([, value]) => value !== undefined)));
}

export function write(dir: string, file: string, text: string): string {
	const path = join(dir, file);
	writeFileSync(path, text);
	return path;
}
