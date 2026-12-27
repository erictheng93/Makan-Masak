import { describe, expect, it } from "vitest";
import { dishChoiceNames } from "./dish-choices";

describe("dishChoiceNames", () => {
  it("names the size, the options and the add-ons with their portions", () => {
    expect(
      dishChoiceNames({
        size: { name: "大碗" },
        options: [{ choiceName: "小辣" }],
        addOns: [
          { name: "加蛋", quantity: 2 },
          { name: "加麵", quantity: 1 },
        ],
      }),
    ).toEqual(["大碗", "小辣", "加蛋 ×2", "加麵"]);
  });

  it("names the choices of a delivery platform's order, which are a plain list", () => {
    expect(dishChoiceNames([{ name: "去冰" }])).toEqual(["去冰"]);
  });

  it("has nothing to say about a plain dish", () => {
    expect(dishChoiceNames(null)).toEqual([]);
    expect(dishChoiceNames({})).toEqual([]);
  });
});
