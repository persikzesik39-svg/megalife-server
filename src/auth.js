import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { pool } from './db.js';

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'megalife_secret';
const ADMIN_USERNAME = 'Halta6767';

router.post('/register', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password required' });
    }

    const cleanName = String(username).trim();
    const existing = await pool.query(
      'SELECT id FROM users WHERE LOWER(username) = LOWER($1)',
      [cleanName]
    );
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'Username already taken' });
    }

    const hash = await bcrypt.hash(password, 10);
    const isAdmin = cleanName.toLowerCase() === ADMIN_USERNAME.toLowerCase();

    const created = await pool.query(
      `INSERT INTO users (username, password_hash, role, stars, gems, coins)
       VALUES ($1, $2, $3, 10, 0, 100)
       RETURNING id, username, role, stars, gems, coins, is_banned`,
      [cleanName, hash, isAdmin ? 'admin' : 'user']
    );

    const user = created.rows[0];
    const token = jwt.sign(
      { id: user.id, username: user.username, role: user.role },
      JWT_SECRET,
      { expiresIn: '30d' }
    );

    res.status(201).json({ token, user });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    const result = await pool.query(
      'SELECT * FROM users WHERE LOWER(username) = LOWER($1)',
      [String(username || '').trim()]
    );
    const user = result.rows[0];
    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    if (user.is_banned) {
      return res.status(403).json({ error: 'Account is banned' });
    }

    const valid = await bcrypt.compare(password || '', user.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const role =
      user.username.toLowerCase() === ADMIN_USERNAME.toLowerCase()
        ? 'admin'
        : user.role;

    const token = jwt.sign(
      { id: user.id, username: user.username, role },
      JWT_SECRET,
      { expiresIn: '30d' }
    );

    res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        role,
        stars: user.stars,
        gems: user.gems,
        coins: user.coins,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
}

export function requireAdmin(req, res, next) {
  if (
    req.user?.role === 'admin' ||
    String(req.user?.username || '').toLowerCase() === ADMIN_USERNAME.toLowerCase()
  ) {
    return next();
  }
  return res.status(403).json({ error: 'Admin access only' });
}

export default router;
       
