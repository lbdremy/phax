// The compile-time agreement between the run-file formats of spec
// stamped-run-files and the domain types they record. Each format module under
// src/schemas/ imports only `effect` and the modules the schemas package may
// carry, so it cannot name a domain type itself; `pnpm test:type` compiles
// these checks instead, and a drift on either side fails it.
import type { PublicationRecord } from "../../src/domain/publish/types.js";
import type { Publication } from "../../src/schemas/publication.js";

// ── publication: the record publishRun writes is the domain's PublicationRecord, both ways.

declare const publication: Publication;
declare const publicationRecord: PublicationRecord;

const publicationAsRecord: PublicationRecord = publication;
const recordAsPublication: Publication = publicationRecord;
void publicationAsRecord;
void recordAsPublication;
