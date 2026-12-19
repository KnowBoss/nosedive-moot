import type { ActionCall } from "nosedive-core";
import { ief74b3b003e95bceb48898f3707bbc46 } from "./ief74b3b003e95bceb48898f3707bbc46.ts";

export async function i01a28b4d1a967b99a9647fadbee84588(call: ActionCall): Promise<void> {
	switch (call.usage) {
		case "uef74b3b003e95bceb48898f3707bbc46": // settle <source>
			return ief74b3b003e95bceb48898f3707bbc46(call.args, call.ctx);
		default:
			throw new Error(`settle has no impl for ${call.usage}`);
	}
}
