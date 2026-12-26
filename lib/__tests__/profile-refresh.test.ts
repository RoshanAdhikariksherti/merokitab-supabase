import { refreshForActiveTab, type ProfileRefreshFns } from "@/lib/profile-refresh";

// refreshForActiveTab is the single dispatch used by BOTH pull-to-refresh and focus-refresh, so
// covering it per tab locks the "right loader per active tab" contract that those UI paths rely on.

function makeFns(): ProfileRefreshFns & Record<keyof ProfileRefreshFns, jest.Mock> {
  return {
    refreshProfile: jest.fn().mockResolvedValue({}),
    refreshBooks: jest.fn().mockResolvedValue([]),
    refreshMyBooks: jest.fn().mockResolvedValue([]),
    refreshFavorites: jest.fn().mockResolvedValue([]),
    refreshOrders: jest.fn().mockResolvedValue([]),
    refreshChats: jest.fn().mockResolvedValue([]),
  };
}

describe("refreshForActiveTab", () => {
  it("listings → refreshBooks + refreshProfile (logged in), not the other loaders", async () => {
    const fns = makeFns();
    await refreshForActiveTab("listings", true, fns);
    expect(fns.refreshProfile).toHaveBeenCalledTimes(1);
    expect(fns.refreshBooks).toHaveBeenCalledTimes(1);
    expect(fns.refreshFavorites).not.toHaveBeenCalled();
    expect(fns.refreshOrders).not.toHaveBeenCalled();
    expect(fns.refreshChats).not.toHaveBeenCalled();
  });

  it("favorites → refreshFavorites + refreshBooks", async () => {
    const fns = makeFns();
    await refreshForActiveTab("favorites", true, fns);
    expect(fns.refreshFavorites).toHaveBeenCalledTimes(1);
    expect(fns.refreshBooks).toHaveBeenCalledTimes(1);
    expect(fns.refreshOrders).not.toHaveBeenCalled();
    expect(fns.refreshChats).not.toHaveBeenCalled();
  });

  it("orders → refreshOrders only", async () => {
    const fns = makeFns();
    await refreshForActiveTab("orders", true, fns);
    expect(fns.refreshOrders).toHaveBeenCalledTimes(1);
    expect(fns.refreshBooks).not.toHaveBeenCalled();
    expect(fns.refreshFavorites).not.toHaveBeenCalled();
    expect(fns.refreshChats).not.toHaveBeenCalled();
  });

  it("messages → refreshChats only", async () => {
    const fns = makeFns();
    await refreshForActiveTab("messages", true, fns);
    expect(fns.refreshChats).toHaveBeenCalledTimes(1);
    expect(fns.refreshBooks).not.toHaveBeenCalled();
    expect(fns.refreshOrders).not.toHaveBeenCalled();
  });

  it("skips refreshProfile when logged out", async () => {
    const fns = makeFns();
    await refreshForActiveTab("listings", false, fns);
    expect(fns.refreshProfile).not.toHaveBeenCalled();
    expect(fns.refreshBooks).toHaveBeenCalledTimes(1);
  });

  it("survives a rejecting refreshProfile (never throws)", async () => {
    const fns = makeFns();
    fns.refreshProfile.mockRejectedValue(new Error("boom"));
    await expect(refreshForActiveTab("orders", true, fns)).resolves.toBeUndefined();
    expect(fns.refreshOrders).toHaveBeenCalledTimes(1);
  });
});
