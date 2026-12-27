import { describe, expect, it } from "vitest";
import { skipRepeatedToast } from "./toast";

const toast = (content: string, type = "error") => ({ id: 1, content, type });

describe("skipRepeatedToast", () => {
  it("drops a message that is already on screen", () => {
    expect(skipRepeatedToast(toast("壞了"), [toast("壞了")])).toBe(false);
  });

  it.each([
    ["nothing is on screen", []],
    ["another message is on screen", [toast("另一則")]],
    ["the same words mean something else", [toast("壞了", "success")]],
  ])("shows it when %s", (_when, shown) => {
    const next = toast("壞了");
    expect(skipRepeatedToast(next, shown)).toBe(next);
  });
});
