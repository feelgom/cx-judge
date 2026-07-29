import { test } from "node:test";
import assert from "node:assert/strict";

test("scaffold: node native TypeScript execution works", () => {
  const x: number = 1 + 1;
  assert.equal(x, 2);
});
