import { expect, it } from "vitest";
import { waitingPhones } from "../../../scripts/smoke-waiting-phones.mjs";

it("skips waiting-list joins without configured SMS recipients", () => {
  expect(waitingPhones(undefined)).toBeNull();
  expect(waitingPhones("")).toBeNull();
});

it("requires two distinct test mobiles before joining either party", () => {
  const a = "0912345678";
  const b = "0987654321";
  for (const value of [
    a,
    `${a},`,
    `${a},invalid`,
    `${a}, ${a}`,
    `${a},${b},${a}`,
  ]) {
    expect(() => waitingPhones(value)).toThrow("SMOKE_WAITING_PHONES");
  }
  expect(waitingPhones(`${a}, ${b}`)).toEqual([a, b]);
});
