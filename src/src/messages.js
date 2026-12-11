import express from 'express';
import { pool } from './db.js';
import { requireAuth } from './auth.js';

const router = express.Router();

// Получить историю сообщений конкретного чата
router.get('/:chatId', requireAuth, async (req, res) => {
  try {
    const chatId = Number(req.params.chatId);
    if (!Number.isInteger(chatId) || chatId <= 0) {
      return res.status(400).json({ error: 'Invalid chatId' });
    }

    const memberCheck = await pool.query(
      'SELECT 1 FROM chat_members WHERE chat_id = $1 AND user_id = $2',
      [chatId, req.user.id]
    );
    if (memberCheck.rows.length === 0) {
      return res.status(403).json({ error: 'Access denied to this chat' });
    }

    const result = await pool.query(
      `SELECT m.id, m.chat_id, m.sender_id, u.username AS sender_username, m.content, m.created_at
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       WHERE m.chat_id = $1
       ORDER BY m.created_at ASC
       LIMIT 100`,
      [chatId]
    );

    res.json({ messages: result.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Отправить сообщение в чат
router.post('/:chatId', requireAuth, async (req, res) => {
  try {
    const chatId = Number(req.params.chatId);
    const { content } = req.body;

    if (!Number.isInteger(chatId) || chatId <= 0 || !String(content || '').trim()) {
      return res.status(400).json({ error: 'Valid chatId and non-empty content required' });
    }

    const memberCheck = await pool.query(
      'SELECT 1 FROM chat_members WHERE chat_id = $1 AND user_id = $2',
      [chatId, req.user.id]
    );
    if (memberCheck.rows.length === 0) {
      return res.status(403).json({ error: 'Access denied to this chat' });
    }

    const inserted = await pool.query(
      `INSERT INTO messages (chat_id, sender_id, content)
       VALUES ($1, $2, $3)
       RETURNING id, chat_id, sender_id, content, created_at`,
      [chatId, req.user.id, String(content).trim()]
    );

    const message = {
      ...inserted.rows[0],
      sender_username: req.user.username,
    };

    const io = req.app.get('io');
    if (io) {
      io.to(`chat:${chatId}`).emit('message:new', message);
    }

    res.status(201).json({ message });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
