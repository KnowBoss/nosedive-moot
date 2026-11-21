import type { ActionCall } from "nosedive-core";
import { i4e99d56c190b53cfb87ec4d7429e4a66 } from "./i4e99d56c190b53cfb87ec4d7429e4a66.ts";

export async function i01a1ff87da247442b132f1f488b9d4ad(call: ActionCall): Promise<void> {
	switch (call.usage) {
		case "u4e99d56c190b53cfb87ec4d7429e4a66": // verdict.moot <doc> --sage <sage> <source>
			return i4e99d56c190b53cfb87ec4d7429e4a66(call.args, call.ctx);
		default:
			throw new Error(`verdict.moot has no impl for ${call.usage}`);
	}
}
