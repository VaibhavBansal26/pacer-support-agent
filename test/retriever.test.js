// Offline: no API calls.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { loadLibrary, tokenize } from "../src/local/retriever.js";

const lib = loadLibrary([path.resolve(import.meta.dirname, "../data/faq.md")]);
const top = (q) => lib.search(q, 1)[0]?.title;

test("chunks every FAQ entry", () => assert.ok(lib.docs.length >= 20));
test("stems plurals and tenses", () => assert.deepEqual(tokenize("Returns returned shipping"), ["return", "return", "shipp"]));
test("finds shipping cost", () => assert.equal(top("is shipping free?"), "Do you offer free shipping?"));
test("finds international", () => assert.equal(top("do you ship to canada"), "Do you ship internationally?"));
test("finds worn returns", () => assert.equal(top("can I return shoes I wore running"), "Can I return shoes I have worn?"));
test("finds warranty exclusions", () => assert.equal(top("warranty not cover washing machine"), "What does the warranty not cover?"));
test("finds refund timing", () => assert.equal(top("when will I get my refund"), "When will I get my refund?"));
test("returns nothing for unrelated text", () => assert.equal(lib.search("quantum chromodynamics lattice", 3).length, 0));
