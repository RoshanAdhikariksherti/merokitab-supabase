import test from "node:test";
import assert from "node:assert/strict";

test("Admin role-to-admin-flag logic", () => {
    const validRoles = ["owner", "admin", "staff", "seller", "buyer", "user"];
    
    const computeAdminFlag = (role: string | null, is_admin: any) => {
        const safeRole = role && validRoles.includes(role) ? role : null;
        let computedIsAdmin = is_admin !== undefined ? (is_admin ? 1 : 0) : null;
        if (safeRole) {
            computedIsAdmin = (safeRole === "owner" || safeRole === "admin") ? 1 : 0;
        }
        return computedIsAdmin;
    };

    assert.equal(computeAdminFlag("owner", false), 1);
    assert.equal(computeAdminFlag("admin", false), 1);
    assert.equal(computeAdminFlag("staff", true), 0, "Staff role should override is_admin flag to 0 if role logic is enforced");
    assert.equal(computeAdminFlag("user", true), 0);
    assert.equal(computeAdminFlag(null, true), 1);
    assert.equal(computeAdminFlag(null, false), 0);
    assert.equal(computeAdminFlag("invalid", true), 1, "Invalid role should fall back to is_admin flag");
});
