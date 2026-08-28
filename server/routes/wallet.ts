/**
 * @module routes/wallet
 * Wallet routes: balance, withdrawal.
 *
 * @route GET  /api/wallet
 * @route POST /api/wallet/withdraw
 */
import type { Express } from "express";
import { v4 as uuidv4 } from "uuid";
import { db } from "../database";
import { authMiddleware } from "./middleware";
import t from "../i18n";

const WITHDRAWAL_METHODS = new Set(["esewa", "khalti", "bank"]);
const MIN_WITHDRAWAL_AMOUNT = 100;

export function registerWalletRoutes(app: Express) {
  /** @route GET /api/wallet — Get wallet balance and recent transactions */
  app.get("/api/wallet", authMiddleware, async (req, res) => {
    const user = await db.prepare("SELECT wallet_balance, wallet_pending, total_earned, total_spent FROM users WHERE id = ?").get(req.userId);
    const transactions = await db.prepare("SELECT * FROM transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 20").all(req.userId);
    res.json({ ...user, transactions });
  });

  /** @route POST /api/wallet/withdraw — Withdraw wallet balance (validated + atomic) */
  app.post("/api/wallet/withdraw", authMiddleware, async (req, res) => {
    const rawAmount = Number(req.body?.amount);
    if (!Number.isFinite(rawAmount)) {
      return res.status(400).json({ error: "Invalid withdrawal amount." });
    }
    // Round to paisa precision and enforce a sane floor.
    const amount = Math.round(rawAmount * 100) / 100;
    if (amount < MIN_WITHDRAWAL_AMOUNT) {
      return res.status(400).json({ error: `Minimum withdrawal is Rs. ${MIN_WITHDRAWAL_AMOUNT}.` });
    }

    const method = String(req.body?.method || "esewa").trim().toLowerCase();
    if (!WITHDRAWAL_METHODS.has(method)) {
      return res.status(400).json({ error: `Unsupported withdrawal method. Allowed: ${[...WITHDRAWAL_METHODS].join(", ")}.` });
    }

    try {
      await db.transaction(async () => {
        // Row-level guard inside the transaction prevents double-spend races:
        // the UPDATE only succeeds while the balance still covers the amount.
        const debit = await db.prepare(
          "UPDATE users SET wallet_balance = wallet_balance - ? WHERE id = ? AND wallet_balance >= ?"
        ).run(amount, req.userId, amount);
        if (debit.changes === 0) {
          throw Object.assign(new Error(t("wallet.insufficient")), { statusCode: 400 });
        }
        await db.prepare(
          "INSERT INTO transactions (id, user_id, type, amount, description, status) VALUES (?, ?, 'debit', ?, ?, 'completed')"
        ).run(uuidv4(), req.userId, amount, `Withdrawal to ${method}`);
      });
    } catch (error: any) {
      if (error?.statusCode === 400) {
        return res.status(400).json({ error: error.message });
      }
      throw error;
    }

    const updated = await db.prepare("SELECT wallet_balance FROM users WHERE id = ?").get(req.userId);
    res.json({ message: `Rs. ${amount} withdrawal to ${method} initiated!`, balance: updated?.wallet_balance });
  });
}
