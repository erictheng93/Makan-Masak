import { describe, expect, it } from "vitest";
import { safeExternalHref } from "@/utils/safeExternalHref";

describe("safeExternalHref", () => {
  it("allows http(s) URLs and rejects scriptable schemes", () => {
    expect(safeExternalHref("https://booking.example.test/path")).toBe(
      "https://booking.example.test/path",
    );
    expect(safeExternalHref("http://booking.example.test/path")).toBe(
      "http://booking.example.test/path",
    );
    expect(safeExternalHref("javascript:alert(1)")).toBeNull();
    expect(
      safeExternalHref("data:text/html,<script>alert(1)</script>"),
    ).toBeNull();
  });

  it.each([
    ["uppercase javascript scheme", "JAVASCRIPT:alert(1)"],
    ["whitespace-padded javascript scheme", "\tjava\nscript:alert(1)"],
    ["vbscript scheme", "vbscript:msgbox(1)"],
    ["file scheme", "file:///etc/passwd"],
    ["scheme-relative URL", "//evil.example.test/x"],
    ["relative path", "/booking/42"],
    ["bare host", "booking.example.test"],
  ])("rejects a %s", (_label, value) => {
    expect(safeExternalHref(value)).toBeNull();
  });

  it.each([null, undefined, ""])("returns null for %j", (value) => {
    expect(safeExternalHref(value)).toBeNull();
  });
});
