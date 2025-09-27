require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const productsRouter = require('./routes/products');
const categoriesRouter = require('./routes/categories');
const authRouter = require('./routes/auth');
const ordersRouter = require('./routes/orders'); 
const adminRoutes = require('./routes/admin');

const app = express();
app.use(cors());
app.use(express.json());

// 👉 PHỤC VỤ TOÀN BỘ THƯ MỤC public
const staticRoot = path.join(__dirname, '..', 'public');
console.log('STATIC ROOT =', staticRoot);
app.use(express.static(staticRoot));

// (tuỳ chọn) Ảnh theo slug - không cần đuôi
app.get('/images/by-slug/:slug', (req, res) => {
  const slug = req.params.slug;
  const exts = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];
  for (const ext of exts) {
    const abs = path.join(staticRoot, 'images', 'products', slug + ext);
    if (fs.existsSync(abs)) return res.sendFile(abs);
  }
  return res.status(404).json({ error: 'Not found' });
});

// Health
app.get('/api/health', (_req, res) => res.json({ ok: true }));

// Routes
app.use('/api/products', productsRouter);
app.use('/api/categories', categoriesRouter);
app.use('/api/auth', authRouter);
app.use('/api/orders', ordersRouter);
app.use('/api/admin', adminRoutes); 

// 404 cuối cùng
app.use((req, res) => res.status(404).json({ error: 'Not found' }));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('Server listening on', PORT));
