// server/routes/orders.js
const express = require('express');
const router = express.Router();
const { sql, getPool } = require('../db');
const jwt = require('jsonwebtoken');

function getUserIdFromAuth(req){
  try {
    const h = req.headers.authorization || '';
    const t = h.startsWith('Bearer ') ? h.slice(7) : null;
    if (!t) return null;

    const payload = jwt.verify(
      t,
      process.env.JWT_SECRET || 'supersecret_please_change'
    );

    // Đọc đủ mọi kiểu có thể có trong token
    return (
      payload?.uid ??
      payload?.userId ??
      payload?.UserID ??
      payload?.id ??
      null
    );
  } catch {
    return null;
  }
}

// body: { fullName, phone, address, note, paymentMethod, items:[{ProductID, Qty}] }
router.post('/', async (req, res) => {
  const { fullName, phone, address, note = '', paymentMethod = 'cod', items } = req.body || {};

  const userId = getUserIdFromAuth(req);
  if (!userId) {
    return res.status(401).json({ error: 'Bạn cần đăng nhập để đặt hàng' });
  }

  try {
    if (!fullName || !phone || !address || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Thiếu dữ liệu đơn hàng' });
    }

    const pool = await getPool();
    const tx = new sql.Transaction(pool);
    await tx.begin();

    try {
      // 1) Lấy danh sách id sản phẩm từ items
      const pids = [...new Set(items.map(x => Number(x.ProductID || x.productId || x.id)))].filter(Boolean);
      if (!pids.length) throw new Error('No valid product ids');

      // 2) Lấy thông tin sản phẩm từ DB
      const rsProducts = await new sql.Request(tx).query(`
        SELECT ProductID, [Name], Price, DiscountPrice
        FROM dbo.Products
        WHERE ProductID IN (${pids.join(',')})
      `);
      const prodMap = new Map(rsProducts.recordset.map(r => [Number(r.ProductID), r]));

      // 3) Tính tổng tiền/tổng số lượng từ giá DB
      let grand = 0;
      let itemsTotal = 0;
      for (const it of items) {
        const pid = Number(it.ProductID || it.productId || it.id);
        const qty = Number(it.Qty || it.qty || 0);
        if (!pid || qty <= 0) continue;

        const prod = prodMap.get(pid);
        if (!prod) throw new Error(`Product ${pid} not found`);

        const unit = Number(prod.DiscountPrice) > 0 ? Number(prod.DiscountPrice) : Number(prod.Price);
        grand += unit * qty;
        itemsTotal += qty;
      }

      // 4) Insert Orders
      const rqOrder = new sql.Request(tx);
      rqOrder.input('UserID', sql.Int, userId);
      rqOrder.input('FullName', sql.NVarChar(160), fullName);
      rqOrder.input('Phone', sql.VarChar(30), phone);
      rqOrder.input('Address', sql.NVarChar(300), address);
      rqOrder.input('Note', sql.NVarChar(sql.MAX), note || null);
      rqOrder.input('PaymentMethod', sql.VarChar(20), paymentMethod);
      rqOrder.input('ItemsTotal', sql.Int, itemsTotal);
      rqOrder.input('ShippingFee', sql.Decimal(12,2), 0);
      rqOrder.input('GrandTotal', sql.Decimal(12,2), grand);

      const ins = await rqOrder.query(`
        INSERT INTO dbo.Orders
          (UserID, FullName, Phone, Address, Note,
           PaymentMethod, Status, ItemsTotal, ShippingFee, GrandTotal, CreatedAt)
        VALUES
          (@UserID, @FullName, @Phone, @Address, @Note,
           @PaymentMethod, 'pending', @ItemsTotal, @ShippingFee, @GrandTotal, SYSUTCDATETIME());
        SELECT SCOPE_IDENTITY() AS OrderID;
      `);
      const orderId = Number(ins.recordset[0].OrderID);

      // 5) Insert OrderItems
      for (const it of items) {
        const pid = Number(it.ProductID || it.productId || it.id);
        const qty = Number(it.Qty || it.qty || 0);
        if (!pid || qty <= 0) continue;

        const prod = prodMap.get(pid);
        if (!prod) throw new Error(`Product ${pid} not found`);

        const unit = Number(prod.DiscountPrice) > 0 ? Number(prod.DiscountPrice) : Number(prod.Price);

        const rqIt = new sql.Request(tx);
        rqIt.input('OrderID', sql.Int, orderId);
        rqIt.input('ProductID', sql.Int, pid);
        rqIt.input('Name', sql.NVarChar(200), prod.Name);
        rqIt.input('Qty', sql.Int, qty);
        rqIt.input('UnitPrice', sql.Decimal(12,2), unit);

        await rqIt.query(`
          INSERT INTO dbo.OrderItems (OrderID, ProductID, [Name], Qty, UnitPrice)
          VALUES (@OrderID, @ProductID, @Name, @Qty, @UnitPrice);
        `);
      }

      await tx.commit();
      return res.status(201).json({ ok: true, OrderID: orderId, GrandTotal: grand, ItemsTotal: itemsTotal });
    } catch (e) {
      await tx.rollback();
      console.error('CREATE ORDER failed:', e);
      return res.status(500).json({ error: 'Server error' });
    }
  } catch (e) {
    console.error('POST /api/orders error:', e);
    return res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
