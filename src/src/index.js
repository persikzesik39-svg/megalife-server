import 'dotenv/config';
import http from 'http';
import express from 'express';
import cors from 'cors';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { pool } from './db.js';
import authRoutes from './auth.js';
import crownsRoutes from './crowns.js';
import adminRoutes from './admin.js';
import walletRoutes from './wallet.js';
import chatsRoutes from './chats.js';
import messagesRoutes from './messages.js';

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
});

app.set('io', io);
app.use(cors());
app.use(express.json());

const JWT_SECRET = process.env.JWT_SECRET || 'megalife_secret';

async function initDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username VARCHAR(50) UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role VARCHAR(20) NOT NULL DEFAULT 'user',
      stars BIGINT NOT NULL DEFAULT 10,
      gems BIGINT NOT NULL DEFAULT 0,
      coins BIGINT NOT NULL DEFAULT 100,
      is_banned BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMP DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS crowns (
      crown_number INT PRIMARY KEY CHECK (crown_number >= 1 AND crown_number <= 100),
      title VARCHAR(100) NOT NULL,
      owner_id INT REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS chats (
      id SERIAL PRIMARY KEY,
      title VARCHAR(120),
      is_group BOOLEAN NOT NULL DEFAULT FALSE,
      created_by INT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMP DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS chat_members (
      chat_id INT REFERENCES chats(id) ON DELETE CASCADE,
      user_id INT REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (chat_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS messages (
      id SERIAL PRIMARY KEY,
      chat_id INT REFERENCES chats(id) ON DELETE CASCADE,
      sender_id INT REFERENCES users(id) ON DELETE SET NULL,
      content TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT NOW()
    );
  `);

  for (let i = 1; i <= 100; i++) {
    await pool.query(
      `INSERT INTO crowns (crown_number, title)
       VALUES ($1, $2)
       ON CONFLICT (crown_number) DO NOTHING`,
      [i, `Crown #${i}`]
    );
  }
}

io.use((socket, next) => {
  const token = socket.handshake.auth?.token || socket.handshake.query?.token;
  if (!token) return next(new Error('Unauthorized'));
  try {
    socket.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    next(new Error('Invalid token'));
  }
});

io.on('connection', (socket) => {
  socket.on('chat:join', (chatId) => {
    if (chatId) socket.join(`chat:${Number(chatId)}`);
  });

  socket.on('chat:leave', (chatId) => {
    if (chatId) socket.leave(`chat:${Number(chatId)}`);
  });
});

app.get('/', (_req, res) => {
  res.json({ status: 'Megalife server is running' });
});

app.use('/api/auth', authRoutes);
app.use('/api/crowns', crownsRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/chats', chatsRoutes);
app.use('/api/messages', messagesRoutes);

const PORT = process.env.PORT || 3000;

initDatabase()
  .then(() => {
    server.listen(PORT, () => {
      console.log(`Megalife server listening on port ${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Failed to initialize database:', err);
    process.exit(1);
  });
  
