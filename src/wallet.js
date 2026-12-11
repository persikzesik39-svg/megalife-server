import express from 'express';
import { pool } from './db.js';
import { requireAuth } from './auth.js';

const router = express.Router();

const ALLOWED_CURRENCIES = new Set(['stars', 'gems', 'coins']);

// Получить свой текущий баланс и список своих корон
router.get('/me', requireAuth, async (req, res) => {
  try {
    const userRes = await pool.query(
      'SELECT id, username, role, stars, gems, coins FROM users WHERE id = $1',
      [req.user.id]
    );
    const user = userRes.rows[0];
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const crownsRes = await pool.query(
      'SELECT crown_number, title FROM crowns WHERE owner_id = $1 ORDER BY crown_number ASC',
      [req.user.id]
    );

    res.json({
      user,
      crowns: crownsRes.rows,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Перевести / подарить валюту (stars, gems или coins) другому пользователю
router.post('/transfer', requireAuth, async (req, res) => {
  const client = await pool.connect();
  try {
    const { toUsername, currency = 'coins', amount } = req.body;
    const col = String(currency).toLowerCase();
    const qty = Number(amount);

    if (!toUsername || !ALLOWED_CURRENCIES.has(col) || !Number.isFinite(qty) || qty <= 0) {
      return res.status(400).json({
        error: 'Provide valid toUsername, currency (stars|gems|coins), and positive amount',
      });
    }

    await client.query('BEGIN');

    const senderRes = await client.query(
      `SELECT id, username, ${col} AS balance FROM users WHERE id = $1 FOR UPDATE`,
      [req.user.id]
    );
    const sender = senderRes.rows[0];
    if (!sender || Number(sender.balance) < qty) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: `Insufficient ${col}` });
    }

    const recipientRes = await client.query(
      'SELECT id, username FROM users WHERE LOWER(username) = LOWER($1) FOR UPDATE',
      [String(toUsername).trim()]
    );
    const recipient = recipientRes.rows[0];
    if (!recipient) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Recipient not found' });
    }

    if (recipient.id === sender.id) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Cannot send currency to yourself' });
    }

    await client.query(
      `UPDATE users SET ${col} = ${col} - $1 WHERE id = $2`,
      [qty, sender.id]
    );
    const updatedRecipient = await client.query(
      `UPDATE users SET ${col} = ${col} + $1 WHERE id = $2 RETURNING id, username, stars, gems, coins`,
      [qty, recipient.id]
    );

    await client.query('COMMIT');
    res.json({
      message: `Sent ${qty} ${col} to ${recipient.username}`,
      recipient: updatedRecipient.rows[0],
    });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

export default router;
