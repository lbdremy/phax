// The PHAX_HOME environment variable, decoded before phax uses it as its home: unset, or a
// non-empty POSIX absolute path. An empty value, an unexpanded `~/...` and a relative path are
// refused. Whether the path is a directory is the program preflight's to check (src/app/phaxHome.ts).
import { Schema } from "effect";

const PhaxHomeVariableSchema = Schema.String.check(Schema.isStartingWith("/")).pipe(
  Schema.annotate({
    identifier: "PhaxHomeVariable",
    description: "An absolute path (starting with `/`) to the directory phax uses as its home.",
  }),
);

/** phax's program variables, as the command runner decodes them once from the environment: the
 *  struct's fields are named after the variables, and what it does not declare is dropped. An
 *  unset PHAX_HOME is absent; a set one is an absolute path. Root help prints the field's
 *  description verbatim. */
export const PhaxHomeVariables = Schema.Struct({
  PHAX_HOME: Schema.optionalKey(
    PhaxHomeVariableSchema.annotate({ description: "The directory phax uses as its home" }),
  ),
});
