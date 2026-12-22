import { containsSensitiveData, redactSensitiveText, safeDisplayName, MASK } from "@/lib/redact";

describe("redactSensitiveText", () => {
  it("masks a Nepali mobile number", () => {
    expect(redactSensitiveText("call me on 9800000000")).toContain(MASK);
    expect(redactSensitiveText("call me on 9800000000")).not.toContain("9800000000");
  });

  it("masks a number written with separators or a country code", () => {
    for (const value of ["+977 981-234-5678", "981 234 5678", "9812345678"]) {
      expect(redactSensitiveText("phone " + value)).not.toMatch(/\d/);
    }
  });

  it("masks emails and links", () => {
    const out = redactSensitiveText("mail ram@example.com or https://example.com/x");
    expect(out).not.toContain("ram@example.com");
    expect(out).not.toContain("example.com");
  });

  it("masks an address written after an explicit label", () => {
    const out = redactSensitiveText("my address is Imadol, Gwarko, Lalitpur. See you at 5");
    expect(out).not.toContain("Imadol");
    expect(out).not.toContain("Gwarko");
    expect(out).toContain("See you at 5");
  });

  it("masks where the user lives and raw coordinates", () => {
    expect(redactSensitiveText("I live at House 12, Street 4, Baneshwor")).not.toContain("Baneshwor");
    expect(redactSensitiveText("coordinates 27.6710, 85.3240")).not.toContain("27.6710");
  });

  it("keeps ordinary text and small numbers intact", () => {
    const out = redactSensitiveText("Clean Code by Robert Martin, Rs. 500, 2 copies");
    expect(out).toContain("Clean Code");
    expect(out).toContain("500");
    expect(out).not.toContain(MASK);
  });

  it("never returns undefined", () => {
    expect(redactSensitiveText(undefined)).toBe("");
    expect(redactSensitiveText(null)).toBe("");
  });
});

describe("safeDisplayName", () => {
  it("falls back when the name is only a phone number", () => {
    expect(safeDisplayName("9800000000", "Seller")).toBe("Seller");
  });

  it("keeps a normal name", () => {
    expect(safeDisplayName("Ram Shrestha", "Seller")).toBe("Ram Shrestha");
  });

  it("truncates very long names", () => {
    expect(safeDisplayName("a".repeat(120), "Seller").length).toBeLessThanOrEqual(40);
  });
});

describe("containsSensitiveData", () => {
  it("detects a phone number but not ordinary text", () => {
    expect(containsSensitiveData("my number is 9800011122")).toBe(true);
    expect(containsSensitiveData("is the book still available?")).toBe(false);
  });
});
