import {
  CHAT_POLICY_MESSAGE,
  ChatPolicyError,
  assertChatMessageAllowed,
  checkChatMessagePolicy,
} from "@/lib/chat-policy";

describe("checkChatMessagePolicy", () => {
  it("allows ordinary book enquiries and prices", () => {
    for (const text of [
      "Is the book still available?",
      "Clean Code by Robert Martin, Rs. 500, 2 copies",
      "Can we meet at 5 pm near the campus?",
      "My phone is 9800011122",
    ]) {
      expect(checkChatMessagePolicy(text)).toEqual({ allowed: true });
    }
  });

  it("rejects direct and bare-domain links", () => {
    for (const text of [
      "visit https://example.com/offer",
      "www.merokitab.com",
      "check example.com now",
      "text me on t.me/someone",
      "wa.me/9800011122",
      "example[dot]com",
      "example . com",
    ]) {
      const result = checkChatMessagePolicy(text);
      expect(result.allowed).toBe(false);
      if (!result.allowed) expect(result.reason).toBe("link");
    }
  });

  it("rejects six digit OTP style codes", () => {
    for (const text of ["123456", "Your OTP is 123456", "code 123 456", "verification 123-456"]) {
      const result = checkChatMessagePolicy(text);
      expect(result.allowed).toBe(false);
      if (!result.allowed) expect(result.reason).toBe("otp");
    }
  });

  it("rejects obvious spam shapes", () => {
    for (const text of ["aaaaaaaa", "buy buy buy buy buy buy buy buy", "CLICK HERE to win"]) {
      const result = checkChatMessagePolicy(text);
      expect(result.allowed).toBe(false);
      if (!result.allowed) expect(result.reason).toBe("spam");
    }
  });

  it("does not treat zero-width characters as a way around the link check", () => {
    expect(checkChatMessagePolicy("example\u200B.com").allowed).toBe(false);
  });
});

describe("assertChatMessageAllowed", () => {
  it("returns the original text when the message is allowed", () => {
    expect(assertChatMessageAllowed("Still interested?")).toBe("Still interested?");
  });

  it("throws the shared policy error for a blocked message", () => {
    expect(() => assertChatMessageAllowed("https://example.com")).toThrow(ChatPolicyError);
    expect(() => assertChatMessageAllowed("https://example.com")).toThrow(CHAT_POLICY_MESSAGE);
  });
});
