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

export function registerWalletRoutes(app: Express) {
  /** @route GET /api/wallet — Get wallet balance and recent transactions */
  app.get("/api/wallet", authMiddleware, async (req, res) => {
    const user = await db.prepare("SELECT wallet_balance, wallet_pending, total_earned, total_spent FROM users WHERE id = ?").get(req.userId);
    const transactions = await db.prepare("SELECT * FROM transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 20").all(req.userId);
    res.json({ ...user, transactions });
  });

  /** @route POST /api/wallet/withdraw — Withdraw wallet balance */
  app.post("/api/wallet/withdraw", authMiddleware, async (req, res) => {
    const { amount, method = "esewa" } = req.body;
    const user = await db.prepare("SELECT wallet_balance FROM users WHERE id = ?").get(req.userId);
    if (Number(amount) > user.wallet_balance) return res.status(400).json({ error: t("wallet.insufficient") });
    await db.prepare("UPDATE users SET wallet_balance = wallet_balance - ? WHERE id = ?").run(Number(amount), req.userId);
    await db.prepare("INSERT INTO transactions (id, user_id, type, amount, description, status) VALUES (?, ?, 'debit', ?, ?, 'completed')").run(uuidv4(), req.userId, Number(amount), `Withdrawal to ${method}`);
    res.json({ message: `Rs. ${amount} withdrawal to ${method} initiated!` });
  });
}
