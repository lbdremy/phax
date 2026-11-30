// The phax home a test hands a loader or a use case: a value, never a read of the process
// environment. A command computes its home from the program variables the runner decoded; a test
// that calls a loader or a use case directly passes one of these instead.
import type { PhaxHome } from "../../src/domain/phaxHome.js";

/** The phax home at `path`, as PHAX_HOME would name it. */
export function testHome(path: string): PhaxHome {
  return { path, from: "PHAX_HOME" };
}
