import express from 'express';
import { pool } from './db.js';
import { requireAuth } from './auth.js';

const router = express.Router();

// Получить все короны (1..100) и их текущих владельцев
router.get('/', async (_req, res) => {
  try {
    const result = await pool.query(
      `SELECT c.crown_number, c.title, c.owner_id, u.username AS owner_username
       FROM crowns c
       LEFT JOIN users u ON c.owner_id = u.id
       ORDER BY c.crown_number ASC`
    );
    res.json({ crowns: result.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Получить следующую свободную корону (из первых 100) для текущего пользователя
router.post('/claim', requireAuth, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const already = await client.query(
      'SELECT crown_number, title FROM crowns WHERE owner_id = $1 ORDER BY crown_number ASC',
      [req.user.id]
    );
    if (already.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.json({ message: 'You already own a crown', crowns: already.rows });
    }

    const freeCrown = await client.query(
      `SELECT crown_number, title
       FROM crowns
       WHERE owner_id IS NULL AND crown_number <= 100
       ORDER BY crown_number ASC
       LIMIT 1
       FOR UPDATE`
    );

    if (freeCrown.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'All 100 initial crowns have been claimed' });
    }

    const number = freeCrown.rows[0].crown_number;
    const updated = await client.query(
      `UPDATE crowns
       SET owner_id = $1
       WHERE crown_number = $2
       RETURNING crown_number, title, owner_id`,
      [req.user.id, number]
    );

    await client.query('COMMIT');
    res.status(201).json({ crown: updated.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

// Подарить / передать свою корону другому пользователю по username
router.post('/gift', requireAuth, async (req, res) => {
  const client = await pool.connect();
  try {
    const { crownNumber, toUsername } = req.body;
    if (!crownNumber || !toUsername) {
      return res.status(400).json({ error: 'crownNumber and toUsername required' });
    }

    await client.query('BEGIN');

    const crownRes = await client.query(
      'SELECT * FROM crowns WHERE crown_number = $1 FOR UPDATE',
      [Number(crownNumber)]
    );
    const crown = crownRes.rows[0];
    if (!crown) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Crown not found' });
    }
    if (crown.owner_id !== req.user.id) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'You do not own this crown' });
    }

    const targetRes = await client.query(
      'SELECT id, username FROM users WHERE LOWER(username) = LOWER($1)',
      [String(toUsername).trim()]
    );
    const targetUser = targetRes.rows[0];
    if (!targetUser) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Recipient user not found' });
    }

    const updated = await client.query(
      `UPDATE crowns
       SET owner_id = $1
       WHERE crown_number = $2
       RETURNING crown_number, title, owner_id`,
      [targetUser.id, crown.crown_number]
    );

    await client.query('COMMIT');
    res.json({
      message: `Crown #${crown.crown_number} gifted to ${targetUser.username}`,
      crown: updated.rows[0],
    });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

export default router;
