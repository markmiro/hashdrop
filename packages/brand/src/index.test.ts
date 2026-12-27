import { expect, test } from "vitest";
import { markPaths, markSegments } from "./index.ts";

test("bits map to rings from the inside out, clockwise from the top", () => {
  expect(markSegments("8000000000000000")).toEqual([[0, 0]]);
  expect(markSegments("0001800000000000")).toEqual([[0, 15], [1, 0]]);
  expect(markSegments("0x0000000000000001" + "ff".repeat(24))).toEqual([[3, 15]]);
  expect(markSegments("ff".repeat(32))).toHaveLength(64);
});
test("an empty mark is still a dot", () => expect(markPaths("00")).toContain('r="5"'));
