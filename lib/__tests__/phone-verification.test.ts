jest.mock("@/lib/supabase", () => ({
  supabase: {
    auth: { getSession: jest.fn(), updateUser: jest.fn(), verifyOtp: jest.fn() },
    functions: { invoke: jest.fn() },
  },
}));

const { supabase } = require("@/lib/supabase");
const mockInvoke = supabase.functions.invoke as jest.Mock;
const mockGetSession = supabase.auth.getSession as jest.Mock;
const mockUpdateUser = supabase.auth.updateUser as jest.Mock;
const mockVerifyOtp = supabase.auth.verifyOtp as jest.Mock;

import {
  sendWhatsAppOtp,
  verifyWhatsAppOtpCode,
  sendPhoneOtp,
  verifyPhoneOtpCode,
} from "@/lib/phone-verification";

describe("phone verification", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetSession.mockResolvedValue({ data: { session: { user: { id: "user-1" } } } });
  });

  it("does not return or expose the WhatsApp OTP in response data", async () => {
    mockInvoke.mockResolvedValue({
      data: { ok: true, code: "123456", directWaUrl: "https://wa.me/123?text=123456" },
      error: null,
    });

    const result = await sendWhatsAppOtp("+9779800011122");

    expect(result).toEqual({ ok: true, message: "Verification code sent to your WhatsApp number." });
    expect(result).not.toHaveProperty("code");
    expect(result).not.toHaveProperty("whatsappUrl");
  });

  it("does not fail open when the WhatsApp server endpoint fails", async () => {
    mockInvoke.mockRejectedValue(new Error("offline"));

    await expect(sendWhatsAppOtp("+9779800011122")).resolves.toMatchObject({ ok: false });
    expect(mockInvoke).toHaveBeenCalledTimes(1);
  });

  it("does not locally accept a WhatsApp code when the server endpoint fails", async () => {
    mockInvoke.mockRejectedValue(new Error("offline"));

    await expect(verifyWhatsAppOtpCode("+9779800011122", "123456")).resolves.toMatchObject({ ok: false });
    expect(mockInvoke).toHaveBeenCalledTimes(1);
  });

  it("requires server-side confirmation after Supabase Auth accepts SMS OTP", async () => {
    mockVerifyOtp.mockResolvedValue({ error: null });
    mockInvoke.mockResolvedValue({ data: { ok: true }, error: null });

    await expect(verifyPhoneOtpCode("+9779800011122", "123456")).resolves.toMatchObject({ ok: true });
    expect(mockInvoke).toHaveBeenCalledWith("whatsapp-verify/sms-confirm", {
      body: { phone: "+9779800011122" },
    });
  });

  it("does not report SMS verification success if the trusted profile sync fails", async () => {
    mockVerifyOtp.mockResolvedValue({ error: null });
    mockInvoke.mockResolvedValue({ data: null, error: new Error("offline") });

    await expect(verifyPhoneOtpCode("+9779800011122", "123456")).resolves.toMatchObject({ ok: false });
  });

  it("continues to issue SMS OTP through Supabase Auth", async () => {
    mockUpdateUser.mockResolvedValue({ error: null });

    await expect(sendPhoneOtp("+9779800011122")).resolves.toMatchObject({ ok: true });
    expect(mockUpdateUser).toHaveBeenCalledWith({ phone: "+9779800011122" });
  });
});
