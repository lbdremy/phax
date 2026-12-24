import type { OutputPort } from "../../src/ports/output.js";

export const silentOutput: OutputPort = { log: () => {}, warn: () => {}, error: () => {} };
