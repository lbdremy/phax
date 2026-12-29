// `phax artifact schema <kind>` as the runner reads it: the JSON Schema of the spec document, the
// plan document or a decide verdicts file, as a document — the schema phax renders from its
// decoder, pretty-printed with two spaces and one newline, in both modes. It accepts and refuses
// the documents the published snapshot does; its text is the generator's, not the snapshot's
// bytes. It writes no file, so it takes no `--out`.
import { Effect } from "effect";
import * as Schema from "effect/Schema";
import { answerJsonSchema } from "../../schemas/answerSchemas.js";
import { getDecideVerdictsFileJsonSchema } from "../../schemas/decideVerdicts.js";
import { defineCommand, document, reject, withoutSteps } from "../commandLibrary/contract/index.js";

const DOCUMENT_JSON_SCHEMAS = {
  spec: () => answerJsonSchema("spec-document"),
  plan: () => answerJsonSchema("plan-document"),
  verdicts: getDecideVerdictsFileJsonSchema,
} as const;

const SchemaOutput = Schema.Struct({
  kind: Schema.Literals(["spec", "plan", "verdicts"]),
  schema: Schema.Record(Schema.String, Schema.Unknown),
});

export const artifactSchemaCommand = defineCommand({
  name: "schema",
  summary: "Print the JSON Schema of a spec or plan document or of a decide verdicts file",
  help: "phax artifact schema prints a JSON Schema, pretty-printed to stdout. Kind spec prints the experimental spec document's, kind plan the plan document's, and kind verdicts the schema of a decide verdicts file, which is the input of `phax artifact decide --verdicts`. A consumer can then read the contract a headless authoring session must satisfy, or the file to write, without a model call.\n\nThe spec and plan document formats are experimental, so they are outside the version 1 stability promise and may change between releases. The printed spec or plan schema is the answer schema of a headless authoring session, rendered from the decoder. It accepts and refuses the same documents as the published one, and its `$schema` is a const that names the current stamp. The plan document's extracted fields are the extracted-plan shape that phax run reads.\n\nWhen phax decodes a document, it also checks what the schema does not express. Every acceptance criterion must reference existing requirements, and every requirement must be covered. Question ids must be unique, and a question's recommendation must be among its options. The plan's sourceSpec and completesSpec must pair, and an authoring answer's arbitratedQuestions must be empty.\n\nThe command only reads, and changes nothing.",
  examples: [
    "phax artifact schema spec",
    "phax artifact schema plan",
    "phax artifact schema verdicts",
  ],
  input: {
    args: reject(
      Schema.Tuple([
        Schema.Literals(["spec", "plan", "verdicts"]).annotate({
          identifier: "kind",
          description: "Document kind: spec, plan or verdicts",
        }),
      ]),
    ),
  },
  output: reject(SchemaOutput),
  answers: withoutSteps("It prints a schema."),
  run: ({ input }) =>
    Effect.sync(() => {
      const kind = input.args[0];
      return { kind, schema: { ...DOCUMENT_JSON_SCHEMAS[kind]() } };
    }),
  exits: {},
  next: {},
  document: (value) => document(`${JSON.stringify(value.schema, null, 2)}\n`, { format: null }),
  render: (value) => JSON.stringify(value.schema, null, 2),
});
