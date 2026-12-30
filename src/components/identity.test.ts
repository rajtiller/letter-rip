import { describe, expect, it } from "vitest";
import { codeFromPath, isValidCode, normalizeCode } from "./identity";

describe("room codes", () => {
  it("normalizes typed codes with lower case and spaces", () => {
    expect(normalizeCode(" a b c ")).toBe("ABC");
    expect(normalizeCode("123")).toBe("");
    expect(normalizeCode("ab")).toBe("AB");
  });

  it("parses URL room codes without hiding extra letters or symbols", () => {
    expect(codeFromPath("abc")).toBe("ABC");
    expect(codeFromPath("ab%20c")).toBe("ABC");
    expect(codeFromPath("a%20b%20c")).toBe("ABC");
    expect(isValidCode(codeFromPath("ab%20c"))).toBe(true);

    expect(codeFromPath("ABCD")).toBe("ABCD");
    expect(isValidCode(codeFromPath("ABCD"))).toBe(false);
    expect(codeFromPath("ABC1")).toBe("ABC1");
    expect(isValidCode(codeFromPath("ABC1"))).toBe(false);
    expect(isValidCode(codeFromPath("AB"))).toBe(false);
    expect(isValidCode(codeFromPath("123"))).toBe(false);
    expect(isValidCode(codeFromPath("%E0%A4%A"))).toBe(false);
  });
});
