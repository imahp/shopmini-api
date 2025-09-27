// server/routes/auth.js
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { body, validationResult } = require('express-validator');
const { sql, getPool } = require('../db');
const auth = require('../middleware/auth');

const router = express.Router();

function makeToken(user) {
  return jwt.sign(
    { userId: user.UserID, name: user.FullName },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES || '7d' }
  );
}

/**
 * POST /api/auth/register
 * body: { fullName, email?, phone?, password }
 */
router.post('/register',
  body('fullName').trim().isLength({ min: 2 }),
  body('password').isLength({ min: 6 }),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty())
      return res.status(400).json({ error: 'Dữ liệu không hợp lệ', details: errors.array() });

    const { fullName, email = null, phone = null, password } = req.body;
    if (!email && !phone) return res.status(400).json({ error: 'Cần Email hoặc SĐT' });

    try {
      const pool = await getPool();
      // kiểm tra trùng
      if (email) {
        const r = await pool.request().input('email', sql.NVarChar(160), email)
          .query('SELECT 1 FROM dbo.Users WHERE Email=@email');
        if (r.recordset.length) return res.status(400).json({ error: 'Email đã tồn tại' });
      }
      if (phone) {
        const r = await pool.request().input('phone', sql.NVarChar(30), phone)
          .query('SELECT 1 FROM dbo.Users WHERE Phone=@phone');
        if (r.recordset.length) return res.status(400).json({ error: 'SĐT đã tồn tại' });
      }

      const hash = await bcrypt.hash(password, 10);

      // dùng SP nếu đã tạo:
      // const r2 = await pool.request()
      //   .input('FullName', sql.NVarChar(120), fullName)
      //   .input('Email', sql.NVarChar(160), email)
      //   .input('Phone', sql.NVarChar(30), phone)
      //   .input('PasswordHash', sql.NVarChar(200), hash)
      //   .execute('dbo.spUser_Register');
      // const userId = r2.recordset[0].UserID;

      // hoặc insert trực tiếp:
      const r2 = await pool.request()
        .input('FullName', sql.NVarChar(120), fullName)
        .input('Email', sql.NVarChar(160), email)
        .input('Phone', sql.NVarChar(30), phone)
        .input('PasswordHash', sql.NVarChar(200), hash)
        .query(`INSERT INTO dbo.Users(FullName,Email,Phone,PasswordHash)
                OUTPUT inserted.UserID
                VALUES(@FullName,@Email,@Phone,@PasswordHash)`);
      const userId = r2.recordset[0].UserID;

      const token = makeToken({ UserID: userId, FullName: fullName });
      return res.json({ ok: true, token, user: { userId, fullName, email, phone } });
    } catch (e) {
      console.error(e);
      return res.status(400).json({ error: e.message || 'Register failed' });
    }
  }
);

/**
 * POST /api/auth/login
 * body: { emailOrPhone, password }
 */
router.post('/login', async (req, res) => {
  const { emailOrPhone, password } = req.body || {};
  if (!emailOrPhone || !password) return res.status(400).json({ error: 'Thiếu thông tin' });

  try {
    const pool = await getPool();
    const r = await pool.request().input('v', sql.NVarChar(160), emailOrPhone)
      .query(`SELECT TOP 1 * FROM dbo.Users WHERE (Email=@v OR Phone=@v) AND IsActive=1`);
    if (!r.recordset.length) return res.status(400).json({ error: 'Tài khoản không tồn tại' });

    const user = r.recordset[0];
    const ok = await bcrypt.compare(password, user.PasswordHash);
    if (!ok) return res.status(400).json({ error: 'Mật khẩu không đúng' });

    const token = makeToken(user);
    return res.json({ ok: true, token, user: { userId: user.UserID, fullName: user.FullName, email: user.Email, phone: user.Phone } });
  } catch (e) {
    console.error(e);
    return res.status(400).json({ error: e.message || 'Login failed' });
  }
});

/**
 * GET /api/auth/me  (cần token)
 */
router.get('/me', auth, async (req, res) => {
  try {
    const pool = await getPool();
    const r = await pool.request().input('id', sql.Int, req.user.userId)
      .query('SELECT UserID, FullName, Email, Phone, CreatedAt FROM dbo.Users WHERE UserID=@id');
    return res.json(r.recordset[0] || null);
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
});

module.exports = router;
