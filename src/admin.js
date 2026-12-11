import express from 'express';
import { pool } from './db.js';
import { requireAuth, requireAdmin } from './auth.js';

const router = express.Router();

// Усі маршрути нижче доступні лише авторизованому адміну (Halta6767)
router.use(requireAuth, requireAdmin);

// Отримати список усіх користувачів
router.get('/users', async (_req, res) => {
  try {
    const result = await pool.query(
      `SELECT u.id, u.username, u.role, u.stars, u.gems, u.coins, u.is_banned, u.created_at,
              COALESCE(array_agg(c.crown_number) FILTER (WHERE c.crown_number IS NOT NULL), '{}') AS crowns
       FROM users u
       LEFT JOIN crowns c ON c.owner_id = u.id
       GROUP BY u.id
       ORDER BY u.id ASC`
    );
    res.json({ users: result.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Нарахувати або списати валюту користувачу
router.post('/grant-currency', async (req, res) => {
  try {
    const { username, stars = 0, gems = 0, coins = 0 } = req.body;
    if (!username) {
      return res.status(400).json({ error: 'username required' });
    }

    const updated = await pool.query(
      `UPDATE users
       SET stars = GREATEST(0, stars + $1),
           gems  = GREATEST(0, gems + $2),
           coins = GREATEST(0, coins + $3)
       WHERE LOWER(username) = LOWER($4)
       RETURNING id, username, stars, gems, coins`,
      [Number(stars), Number(gems), Number(coins), String(username).trim()]
    );

    if (updated.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({ user: updated.rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Видати будь-яку корону конкретному користувачу
router.post('/grant-crown', async (req, res) => {
  try {
    const { username, crownNumber } = req.body;
    if (!username || !crownNumber) {
      return res.status(400).json({ error: 'username and crownNumber required' });
    }

    const userRes = await pool.query(
      'SELECT id, username FROM users WHERE LOWER(username) = LOWER($1)',
      [String(username).trim()]
    );
    const target = userRes.rows[0];
    if (!target) {
      return res.status(404).json({ error: 'User not found' });
    }

    const crownRes = await pool.query(
      `UPDATE crowns
       SET owner_id = $1
       WHERE crown_number = $2
       RETURNING crown_number, title, owner_id`,
      [target.id, Number(crownNumber)]
    );

    if (crownRes.rows.length === 0) {
      return res.status(404).json({ error: 'Crown not found' });
    }

    res.json({
      message: `Crown #${crownNumber} granted to ${target.username}`,
      crown: crownRes.rows[0],
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Забанити або розбанити користувача
router.post('/ban', async (req, res) => {
  try {
    const { username, banned = true } = req.body;
    if (!username) {
      return res.status(400).json({ error: 'username required' });
    }

    const updated = await pool.query(
      `UPDATE users
       SET is_banned = $1
       WHERE LOWER(username) = LOWER($2) AND LOWER(username) <> 'halta6767'
       RETURNING id, username, is_banned`,
      [Boolean(banned), String(username).trim()]
    );

    if (updated.rows.length === 0) {
      return res.status(404).json({ error: 'User not found or cannot ban main admin' });
    }

    res.json({ user: updated.rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Видалити акаунт користувача
router.delete('/users/:username', async (req, res) => {
  try {
    const targetName = String(req.params.username || '').trim();
    if (targetName.toLowerCase() === 'halta6767') {
      return res.status(403).json({ error: 'Cannot delete main admin account' });
    }

    await pool.query(
      'UPDATE crowns SET owner_id = NULL WHERE owner_id IN (SELECT id FROM users WHERE LOWER(username) = LOWER($1))',
      [targetName]
    );
    const deleted = await pool.query(
      'DELETE FROM users WHERE LOWER(username) = LOWER($1) RETURNING id, username',
      [targetName]
    );

    if (deleted.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({ deleted: deleted.rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
  
