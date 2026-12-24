import { describe, expect, it } from "vitest";
import {
  vibeAgentPathsOf,
  type VibeAgentPaths,
} from "../../../src/domain/session/vibeAgentPaths.js";

const paths = (...list: string[]): VibeAgentPaths => ({ kind: "paths", paths: list });
const none: VibeAgentPaths = { kind: "none" };
const unreadable: VibeAgentPaths = { kind: "unreadable" };

const CASES: ReadonlyArray<readonly [string, string, VibeAgentPaths]> = [
  ["an absent key", 'active_model = "x"\n', none],
  ["an empty text", "", none],
  ["a single-line array", 'agent_paths = ["/a", "rel/b"]\n', paths("/a", "rel/b")],
  [
    "a multi-line array with comments and a trailing comma",
    'agent_paths = [\n  "/a", # first\n  # between\n  "/b",\n]\n',
    paths("/a", "/b"),
  ],
  ["literal strings", "agent_paths = ['/a\\b', '~/c']\n", paths("/a\\b", "~/c")],
  ["an escaped quote", 'agent_paths = ["/a\\"b"]\n', paths('/a"b')],
  ["a comment after the array", 'agent_paths = ["/a"] # mine\n', paths("/a")],
  ["a key inside a [section]", '[tools]\nagent_paths = ["/a"]\n', none],
  ["the key after other top-level keys", 'x = 1\nagent_paths = ["/a"]\n[t]\ny = 2\n', paths("/a")],
  ["a string value instead of an array", 'agent_paths = "/a"\n', unreadable],
  ["an inline table", 'agent_paths = { a = "/a" }\n', unreadable],
  ["an array holding a non-string", "agent_paths = [1, 2]\n", unreadable],
  ["an unclosed array", 'agent_paths = ["/a"\n', unreadable],
  ["a trailing token after the array", 'agent_paths = ["/a"] junk\n', unreadable],
];

describe("vibeAgentPathsOf", () => {
  it.each(CASES)("reads %s", (_name, text, expected) => {
    expect(vibeAgentPathsOf(text)).toEqual(expected);
  });
});
