import { isFreeSoftcopyListing, resolveSoftcopyPlan } from "@/lib/softcopy-access";

describe("softcopy access rules", () => {
  it("requires an account for any softcopy action", () => {
    expect(resolveSoftcopyPlan({ isSoftcopy: true, isLoggedIn: false, price: 1 })).toBe("signin");
    expect(resolveSoftcopyPlan({ isSoftcopy: true, isLoggedIn: false, price: 20 })).toBe("signin");
  });

  it("opens the full file for a free listing once signed in", () => {
    expect(resolveSoftcopyPlan({ isSoftcopy: true, isLoggedIn: true, price: 1 })).toBe("full");
    expect(resolveSoftcopyPlan({ isSoftcopy: true, isLoggedIn: true, price: 0 })).toBe("full");
  });

  it("tries the full file then the preview for a paid listing", () => {
    expect(resolveSoftcopyPlan({ isSoftcopy: true, isLoggedIn: true, price: 20 })).toBe("fullOrPreview");
    expect(resolveSoftcopyPlan({ isSoftcopy: true, isLoggedIn: true, price: 9 })).toBe("fullOrPreview");
  });

  it("does nothing for a listing that is not a softcopy", () => {
    expect(resolveSoftcopyPlan({ isSoftcopy: false, isLoggedIn: true, price: 300 })).toBe("unavailable");
  });

  it("classifies free listings consistently", () => {
    expect(isFreeSoftcopyListing({ isSoftcopy: true, price: 1 })).toBe(true);
    expect(isFreeSoftcopyListing({ isSoftcopy: true, price: 20 })).toBe(false);
    expect(isFreeSoftcopyListing({ isSoftcopy: false, price: 1 })).toBe(false);
  });
});
