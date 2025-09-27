// server/routes/admin.js
const express = require('express');
const { sql, getPool } = require('../db');
const authAdmin = require('../middleware/authAdmin');
const router = express.Router();

// tất cả endpoint admin đều cần auth
router.use(authAdmin);

/* ================== TỔNG QUAN (dashboard) ================== */
router.get('/overview', async (req, res) => {
  try {
    const pool = await getPool();
    const rs = await pool.request().query(`
      SELECT 
        (SELECT COUNT(*) FROM dbo.Products WHERE IsActive=1)           AS Products,
        (SELECT COUNT(*) FROM dbo.Categories WHERE IsActive=1)         AS Categories,
        (SELECT COUNT(*) FROM dbo.Orders)                               AS Orders,
        (SELECT COUNT(*) FROM dbo.Users WHERE IsActive=1)               AS Users,
        (SELECT COUNT(*) FROM dbo.ProductReviews)                       AS Reviews
    `);
    res.json(rs.recordset[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/* ================== CATEGORIES ================== */
router.get('/categories', async (req, res) => {
  try {
    const pool = await getPool();
    const rs = await pool.request().query(`
      SELECT CategoryID, [Name], Slug, [Description], IsActive, SortOrder
      FROM dbo.Categories ORDER BY SortOrder, CategoryID
    `);
    res.json(rs.recordset);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/categories', async (req, res) => {
  try {
    const { Name, Slug, Description, SortOrder = 0, IsActive = 1 } = req.body || {};
    if (!Name || !Slug) return res.status(400).json({ error: 'Name/Slug required' });

    const pool = await getPool();
    await pool.request()
      .input('Name', sql.NVarChar(100), Name)
      .input('Slug', sql.VarChar(120), Slug)
      .input('Description', sql.NVarChar(400), Description || null)
      .input('SortOrder', sql.Int, SortOrder|0)
      .input('IsActive', sql.Bit, IsActive?1:0)
      .query(`
        INSERT INTO dbo.Categories([Name],Slug,[Description],SortOrder,IsActive)
        VALUES(@Name,@Slug,@Description,@SortOrder,@IsActive)
      `);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.put('/categories/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { Name, Slug, Description, SortOrder, IsActive } = req.body || {};
    const pool = await getPool();
    await pool.request()
      .input('id', sql.Int, id)
      .input('Name', sql.NVarChar(100), Name)
      .input('Slug', sql.VarChar(120), Slug)
      .input('Description', sql.NVarChar(400), Description || null)
      .input('SortOrder', sql.Int, SortOrder)
      .input('IsActive', sql.Bit, IsActive?1:0)
      .query(`
        UPDATE dbo.Categories
        SET [Name]=@Name, Slug=@Slug, [Description]=@Description,
            SortOrder=@SortOrder, IsActive=@IsActive, UpdatedAt=SYSDATETIME()
        WHERE CategoryID=@id
      `);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.delete('/categories/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const pool = await getPool();

    // chặn xóa nếu còn sản phẩm
    const chk = await pool.request().input('id', sql.Int, id)
      .query(`SELECT COUNT(*) AS n FROM dbo.Products WHERE CategoryID=@id`);
    if (chk.recordset[0].n > 0) {
      return res.status(400).json({ error: 'Không thể xóa: còn sản phẩm thuộc danh mục này.' });
    }

    await pool.request().input('id', sql.Int, id)
      .query(`DELETE FROM dbo.Categories WHERE CategoryID=@id`);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

/* ================== PRODUCTS ================== */
router.get('/products', async (req, res) => {
  try {
    const { search = '', categoryId = null, page = 1, pageSize = 20 } = req.query;
    const p = Number(page) || 1, sz = Math.min(100, Number(pageSize) || 20);
    const off = (p-1)*sz;

    const pool = await getPool();
    const rq = pool.request().input('off', sql.Int, off).input('sz', sql.Int, sz);
    const where = ['1=1'];
    if (search.trim()) { where.push("(p.[Name] LIKE N'%' + @kw + N'%' OR p.Slug LIKE '%' + @kw + '%')"); rq.input('kw', sql.NVarChar(200), search.trim()); }
    if (categoryId)   { where.push('p.CategoryID=@cat'); rq.input('cat', sql.Int, Number(categoryId)); }

    const rs = await rq.query(`
      WITH data AS (
        SELECT p.ProductID, p.[Name], p.Slug, p.Price, p.DiscountPrice, p.IsActive,
               p.CategoryID, c.[Name] AS CategoryName, p.CreatedAt,
               ISNULL(p.RatingAvg, 0) AS RatingAvg, ISNULL(p.RatingCount,0) AS RatingCount,
               (SELECT TOP 1 [Url] FROM dbo.ProductImages i 
                WHERE i.ProductID=p.ProductID ORDER BY IsPrimary DESC, SortOrder, ImageID) AS ImageUrl,
               COUNT(1) OVER() AS TotalRows
        FROM dbo.Products p
        INNER JOIN dbo.Categories c ON c.CategoryID=p.CategoryID
        WHERE ${where.join(' AND ')}
      )
      SELECT * FROM data
      ORDER BY CreatedAt DESC
      OFFSET @off ROWS FETCH NEXT @sz ROWS ONLY;
    `);

    const items = rs.recordset || [];
    res.json({ total: items[0]?.TotalRows || 0, page: p, pageSize: sz, items });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/products', async (req, res) => {
  try {
    const { Name, Slug, Description, CategoryID, Price, DiscountPrice=0, Stock=0, SKU=null, IsActive=1 } = req.body || {};
    if (!Name || !Slug || !CategoryID || !Price) return res.status(400).json({ error: 'Thiếu dữ liệu bắt buộc.' });

    const pool = await getPool();
    const ins = await pool.request()
      .input('Name', sql.NVarChar(200), Name)
      .input('Slug', sql.VarChar(200), Slug)
      .input('Description', sql.NVarChar(1000), Description || null)
      .input('CategoryID', sql.Int, Number(CategoryID))
      .input('Price', sql.Decimal(12,2), Number(Price))
      .input('DiscountPrice', sql.Decimal(12,2), Number(DiscountPrice||0))
      .input('Stock', sql.Int, Number(Stock||0))
      .input('SKU', sql.VarChar(50), SKU || null)
      .input('IsActive', sql.Bit, IsActive?1:0)
      .query(`
        INSERT INTO dbo.Products([Name],Slug,[Description],CategoryID,Price,DiscountPrice,Stock,SKU,IsActive)
        VALUES(@Name,@Slug,@Description,@CategoryID,@Price,@DiscountPrice,@Stock,@SKU,@IsActive);
        SELECT SCOPE_IDENTITY() AS ProductID;
      `);
    res.json({ success: true, ProductID: ins.recordset[0].ProductID });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.put('/products/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { Name, Slug, Description, CategoryID, Price, DiscountPrice, Stock, SKU, IsActive } = req.body || {};
    const pool = await getPool();
    await pool.request()
      .input('id', sql.Int, id)
      .input('Name', sql.NVarChar(200), Name)
      .input('Slug', sql.VarChar(200), Slug)
      .input('Description', sql.NVarChar(1000), Description || null)
      .input('CategoryID', sql.Int, Number(CategoryID))
      .input('Price', sql.Decimal(12,2), Number(Price))
      .input('DiscountPrice', sql.Decimal(12,2), Number(DiscountPrice||0))
      .input('Stock', sql.Int, Number(Stock||0))
      .input('SKU', sql.VarChar(50), SKU || null)
      .input('IsActive', sql.Bit, IsActive?1:0)
      .query(`
        UPDATE dbo.Products 
        SET [Name]=@Name, Slug=@Slug, [Description]=@Description, CategoryID=@CategoryID,
            Price=@Price, DiscountPrice=@DiscountPrice, Stock=@Stock, SKU=@SKU, 
            IsActive=@IsActive, UpdatedAt=SYSDATETIME()
        WHERE ProductID=@id;
      `);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.delete('/products/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const pool = await getPool();
    // soft-delete
    await pool.request().input('id', sql.Int, id)
      .query(`UPDATE dbo.Products SET IsActive=0, UpdatedAt=SYSDATETIME() WHERE ProductID=@id`);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

/* ================== REVIEWS ================== */
router.get('/reviews', async (req, res) => {
  try {
    const { productId = null, page=1, pageSize=20 } = req.query;
    const p = Number(page)||1, sz = Math.min(100, Number(pageSize)||20), off=(p-1)*sz;
    const pool = await getPool();
    const rq = pool.request().input('off', sql.Int, off).input('sz', sql.Int, sz);
    const where = ['1=1'];
    if (productId) { where.push('r.ProductID=@pid'); rq.input('pid', sql.Int, Number(productId)); }
    const rs = await rq.query(`
      WITH data AS (
        SELECT r.ReviewID, r.ProductID, p.Name AS ProductName, r.Stars, r.Comment, r.CreatedAt,
               COUNT(1) OVER() AS TotalRows
        FROM dbo.ProductReviews r
        INNER JOIN dbo.Products p ON p.ProductID=r.ProductID
        WHERE ${where.join(' AND ')}
      )
      SELECT * FROM data ORDER BY CreatedAt DESC
      OFFSET @off ROWS FETCH NEXT @sz ROWS ONLY;
    `);
    const items = rs.recordset || [];
    res.json({ total: items[0]?.TotalRows||0, page:p, pageSize:sz, items });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.delete('/reviews/:rid', async (req, res) => {
  try {
    const rid = Number(req.params.rid);
    const pool = await getPool();
    // xóa review
    const prod = await pool.request().input('rid', sql.Int, rid)
      .query(`DECLARE @pid INT;
              SELECT @pid = ProductID FROM dbo.ProductReviews WHERE ReviewID=@rid;
              DELETE FROM dbo.ProductReviews WHERE ReviewID=@rid;
              IF @pid IS NOT NULL
                UPDATE dbo.Products
                  SET RatingAvg = ISNULL((SELECT AVG(CAST(Stars AS float)) FROM dbo.ProductReviews WHERE ProductID=@pid), 0),
                      RatingCount = ISNULL((SELECT COUNT(*) FROM dbo.ProductReviews WHERE ProductID=@pid), 0)
                  WHERE ProductID=@pid;`);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

/* ================== ORDERS (cơ bản) ================== */
router.get('/orders', async (req, res) => {
  try {
    const { status = null, page=1, pageSize=20 } = req.query;
    const p = Number(page)||1, sz = Math.min(100, Number(pageSize)||20), off=(p-1)*sz;
    const pool = await getPool();
    const rq = pool.request().input('off', sql.Int, off).input('sz', sql.Int, sz);
    const where = ['1=1'];
    if (status) { where.push('o.Status=@st'); rq.input('st', sql.VarChar(20), status); }
    const rs = await rq.query(`
      WITH data AS (
        SELECT o.OrderID, o.FullName, o.Phone, o.GrandTotal, o.Status, o.CreatedAt,
               COUNT(1) OVER() AS TotalRows
        FROM dbo.Orders o
        WHERE ${where.join(' AND ')}
      )
      SELECT * FROM data ORDER BY CreatedAt DESC
      OFFSET @off ROWS FETCH NEXT @sz ROWS ONLY;
    `);
    const items = rs.recordset || [];
    res.json({ total: items[0]?.TotalRows||0, page:p, pageSize:sz, items });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.get('/orders/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const pool = await getPool();
    const order = await pool.request().input('id', sql.Int, id)
      .query(`SELECT * FROM dbo.Orders WHERE OrderID=@id`);
    if (!order.recordset.length) return res.status(404).json({ error: 'Not found' });

    const items = await pool.request().input('id', sql.Int, id)
      .query(`SELECT * FROM dbo.OrderItems WHERE OrderID=@id`);
    res.json({ order: order.recordset[0], items: items.recordset });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.put('/orders/:id/status', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { status } = req.body || {};
    if (!['pending','paid','cancelled'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }
    const pool = await getPool();
    await pool.request().input('id', sql.Int, id).input('st', sql.VarChar(20), status)
      .query(`UPDATE dbo.Orders SET Status=@st WHERE OrderID=@id`);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

/* ================== USERS (nhẹ) ================== */
router.get('/users', async (req, res) => {
  try {
    const { search = '' } = req.query;
    const pool = await getPool();
    const rq = pool.request();
    const where = ['1=1'];
    if (search.trim()) { where.push("(FullName LIKE N'%' + @kw + N'%' OR Email LIKE '%' + @kw + '%' OR Phone LIKE '%' + @kw + '%')"); rq.input('kw', sql.NVarChar(160), search.trim()); }
    const rs = await rq.query(`
      SELECT TOP 100 UserID, FullName, Email, Phone, IsActive, CreatedAt
      FROM dbo.Users WHERE ${where.join(' AND ')} ORDER BY CreatedAt DESC
    `);
    res.json(rs.recordset);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.put('/users/:id/active', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { isActive } = req.body || {};
    const pool = await getPool();
    await pool.request().input('id', sql.Int, id).input('a', sql.Bit, isActive?1:0)
      .query(`UPDATE dbo.Users SET IsActive=@a WHERE UserID=@id`);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;
