// The domain's doctrine source (what a session reports it sent) is exactly the schema's
// (what a record names): a source added to one without the other fails to compile.
import type { DoctrineSource } from "../../src/domain/doctrine/sources.js";
import type { SessionDoctrineSource } from "../../src/schemas/doctrineSource.js";

type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

export const domainSourceEqualsSchemaSource: Equal<DoctrineSource, SessionDoctrineSource> = true;
