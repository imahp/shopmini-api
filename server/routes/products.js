const express = require('express');
const { sql, getPool } = require('../db');
const router = express.Router();

/**
 * GET /api/products
 * Query: search, categoryId, priceMin, priceMax, sort, page, pageSize
 */
// LIST PRODUCTS + rating (AvgRating/RatingCount) cho trang chủ
// LIST PRODUCTS + rating (AvgRating/RatingCount) cho trang chủ
// LIST PRODUCTS + rating (AvgRating/RatingCount) cho trang chủ
router.get('/', async (req, res) => {
  try {
    const {
      search = null,
      categoryId = null,
      priceMin = null,
      priceMax = null,
      sort = 'newest',
      page = 1,
      pageSize = 12,
    } = req.query;

    const p  = Number(page) || 1;
    const sz = Math.min(60, Number(pageSize) || 12);
    const off = (p - 1) * sz;

    // Chỉ dùng tên cột KHÔNG tiền tố p. vì ORDER BY chạy ở ngoài CTE
    let orderBy = 'CreatedAt DESC';
    switch ((sort || '').toLowerCase()) {
      case 'priceasc':
      case 'price_asc':   orderBy = 'Price ASC'; break;
      case 'pricedesc':
      case 'price_desc':  orderBy = 'Price DESC'; break;
      case 'ratingdesc':
      case 'rating_desc': orderBy = 'AvgRating DESC'; break;
      case 'nameasc':
      case 'name_asc':    orderBy = 'Name ASC'; break;
      case 'namedesc':
      case 'name_desc':   orderBy = 'Name DESC'; break;
      case 'oldest':      orderBy = 'CreatedAt ASC'; break;
      default:            orderBy = 'CreatedAt DESC';
    }

    const where = ['p.IsActive = 1'];
    const pool = await getPool();
    const rq = pool.request();

    if (search && search.trim()) {
      where.push("(p.Name LIKE N'%' + @kw + N'%' OR p.Slug LIKE '%' + @kw + '%')");
      rq.input('kw', sql.NVarChar(200), search.trim());
    }
    if (categoryId) { where.push('p.CategoryID = @cat'); rq.input('cat', sql.Int, Number(categoryId)); }
    if (priceMin)   { where.push('p.Price >= @pmin');    rq.input('pmin', sql.Decimal(12,2), Number(priceMin)); }
    if (priceMax)   { where.push('p.Price <= @pmax');    rq.input('pmax', sql.Decimal(12,2), Number(priceMax)); }

    const whereSql = 'WHERE ' + where.join(' AND ');
    rq.input('off', sql.Int, off).input('sz', sql.Int, sz);

    // Lấy ImageUrl từ ProductImages (ảnh chính) + rating động (fallback)
    const q = `
      WITH data AS (
        SELECT
          p.ProductID,
          p.Name,
          p.Slug,
          p.Price,
          p.DiscountPrice,
          COALESCE(img.Url, N'/images/products/' + p.Slug + N'.jpg') AS ImageUrl,
          c.Name AS CategoryName,
          ISNULL(p.RatingAvg,  stat.AvgRating)    AS AvgRating,
          ISNULL(p.RatingCount, stat.RatingCount) AS RatingCount,
          p.CreatedAt,
          COUNT(1) OVER() AS TotalRows
        FROM dbo.Products p
        INNER JOIN dbo.Categories c ON c.CategoryID = p.CategoryID
        OUTER APPLY (
          SELECT AVG(CAST(r.Stars AS float)) AS AvgRating,
                 COUNT(*)                    AS RatingCount
          FROM dbo.ProductReviews r
          WHERE r.ProductID = p.ProductID
        ) stat
        OUTER APPLY (
          SELECT TOP 1 i.Url
          FROM dbo.ProductImages i
          WHERE i.ProductID = p.ProductID
          ORDER BY i.IsPrimary DESC, i.SortOrder ASC, i.ImageID ASC
        ) img
        ${whereSql}
      )
      SELECT *
      FROM data
      ORDER BY ${orderBy}
      OFFSET @off ROWS FETCH NEXT @sz ROWS ONLY;
    `;

    const rs = await rq.query(q);
    const items = rs.recordset || [];
    const total = items[0]?.TotalRows ? Number(items[0].TotalRows) : 0;

    res.json({ total, page: p, pageSize: sz, items });
  } catch (err) {
    console.error('GET /api/products error:', err);
    res.status(500).json({ error: 'Server error', detail: err.message });
  }
});

// CHI TIẾT SẢN PHẨM THEO ID (đặt TRƯỚC /slug/:slug)
router.get('/:id(\\d+)', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const pool = await getPool();

    const r = await pool.request()
      .input('id', sql.Int, id)
      .query(`
        SELECT TOP 1
          p.ProductID, p.[Name], p.Slug, p.[Description],
          p.CategoryID, p.Price, p.DiscountPrice, p.Stock, p.SKU,
          p.IsActive, p.CreatedAt, p.UpdatedAt,
          c.[Name] AS CategoryName,
          -- rating: ưu tiên cột tổng hợp, fallback từ reviews
          COALESCE(NULLIF(p.RatingAvg, 0), stat.AvgRating, 0)    AS AvgRating,
          COALESCE(NULLIF(p.RatingCount, 0), stat.RatingCount, 0) AS RatingCount,
          -- ảnh đại diện (có fallback theo slug)
          COALESCE(img.[Url], N'/images/products/' + p.Slug + N'.jpg') AS ImageUrl
        FROM dbo.Products p
        INNER JOIN dbo.Categories c ON c.CategoryID = p.CategoryID
        OUTER APPLY (
          SELECT AVG(CAST(r.Stars AS float)) AS AvgRating,
                COUNT(*)                    AS RatingCount
          FROM dbo.ProductReviews r
          WHERE r.ProductID = p.ProductID
        ) stat
        OUTER APPLY (
          SELECT TOP 1 i.[Url]
          FROM dbo.ProductImages i
          WHERE i.ProductID = p.ProductID
          ORDER BY i.IsPrimary DESC, i.SortOrder ASC, i.ImageID ASC
        ) img
        WHERE p.ProductID = @id AND p.IsActive = 1;
      `);

    if (!r.recordset.length) return res.status(404).json({ error: 'Not found' });

    const prod = r.recordset[0];

    let images = [];
    try {
      const imgRs = await pool.request()
        .input('pid', sql.Int, prod.ProductID)
        .query(`
          SELECT ImageID, [Url], IsPrimary, SortOrder
          FROM dbo.ProductImages
          WHERE ProductID = @pid
          ORDER BY IsPrimary DESC, SortOrder ASC, ImageID ASC
        `);
      images = imgRs.recordset || [];
    } catch (_) {}

    res.json({ ...prod, images });
  } catch (err) {
    console.error('GET /api/products/:id error:', err);
    res.status(500).json({ error: 'Server error', detail: err.message });
  }
});


/**
 * (Tuỳ chọn) Chi tiết theo slug – dùng /slug/:slug để tránh “nuốt” route :id
 * Vẫn alias AvgRating từ p.RatingAvg để khớp frontend.
 */
// Chi tiết theo slug — tính động AvgRating/RatingCount từ ProductReviews
router.get('/slug/:slug', async (req, res) => {
  try {
    const { slug } = req.params;
    const pool = await getPool();

    const r = await pool.request()
      .input('slug', sql.VarChar(200), slug)
      .query(`
        SELECT TOP 1
          p.ProductID, p.[Name], p.Slug, p.[Description],
          p.CategoryID, p.Price, p.DiscountPrice, p.Stock, p.SKU,
          p.IsActive, p.CreatedAt, p.UpdatedAt,
          c.[Name] AS CategoryName,
          COALESCE(NULLIF(p.RatingAvg, 0), stat.AvgRating, 0)     AS AvgRating,
          COALESCE(NULLIF(p.RatingCount, 0), stat.RatingCount, 0) AS RatingCount,
          COALESCE(img.[Url], N'/images/products/' + p.Slug + N'.jpg') AS ImageUrl
        FROM dbo.Products p
        INNER JOIN dbo.Categories c ON c.CategoryID = p.CategoryID
        OUTER APPLY (
          SELECT AVG(CAST(r.Stars AS float)) AS AvgRating,
                COUNT(*)                    AS RatingCount
          FROM dbo.ProductReviews r
          WHERE r.ProductID = p.ProductID
        ) stat
        OUTER APPLY (
          SELECT TOP 1 i.[Url]
          FROM dbo.ProductImages i
          WHERE i.ProductID = p.ProductID
          ORDER BY i.IsPrimary DESC, i.SortOrder ASC, i.ImageID ASC
        ) img
        WHERE p.Slug = @slug AND p.IsActive = 1;
      `);

    if (!r.recordset.length) return res.status(404).json({ error: 'Not found' });

    const prod = r.recordset[0];

    const imgRs = await pool.request()
      .input('pid', sql.Int, prod.ProductID)
      .query(`
        SELECT ImageID, [Url], IsPrimary, SortOrder
        FROM dbo.ProductImages
        WHERE ProductID = @pid
        ORDER BY IsPrimary DESC, SortOrder ASC, ImageID ASC
      `);

    return res.json({ ...prod, images: imgRs.recordset || [] });
  } catch (err) {
    console.error('GET /api/products/slug/:slug error:', err);
    return res.status(500).json({ error: 'Server error', detail: err.message });
  }
});

/**
 * ====== REVIEWS (GET & POST) dùng đúng bảng dbo.ProductReviews ======
 */
router.get('/:id(\\d+)/reviews', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const page = Number(req.query.page) || 1;
    const size = Number(req.query.pageSize) || 5;

    const pool = await getPool();
    const rs = await pool.request()
      .input('id', sql.Int, id)
      .input('off', sql.Int, (page - 1) * size)
      .input('size', sql.Int, size)
      .query(`
        SELECT ReviewID, ProductID, Stars, Comment, CreatedAt
        FROM dbo.ProductReviews
        WHERE ProductID = @id
        ORDER BY Stars DESC, CreatedAt DESC
        OFFSET @off ROWS FETCH NEXT @size ROWS ONLY;
      `);

    return res.json({ items: rs.recordset || [] });
  } catch (e) {
    console.error('GET /:id/reviews error:', e);
    return res.status(500).json({ error: 'Server error', detail: e.message });
  }
});

router.post('/:id(\\d+)/reviews', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { Stars, Comment } = req.body || {};
    if (!Stars || Stars < 1 || Stars > 5) {
      return res.status(400).json({ error: 'Số sao không hợp lệ' });
    }

    const pool = await getPool();
    await pool.request()
      .input('id', sql.Int, id)
      .input('stars', sql.Int, Stars)
      .input('comment', sql.NVarChar(sql.MAX), Comment || null)
      .query(`
        INSERT INTO dbo.ProductReviews(ProductID, Stars, Comment, CreatedAt)
        VALUES(@id, @stars, @comment, SYSUTCDATETIME());
      `);

    // (Khuyến nghị) Cập nhật cột tổng hợp trong Products để tăng tốc liệt kê
    await pool.request()
      .input('id', sql.Int, id)
      .query(`
        UPDATE dbo.Products
        SET
          RatingAvg   = ISNULL((SELECT AVG(CAST(Stars AS float)) FROM dbo.ProductReviews WHERE ProductID=@id), 0),
          RatingCount = ISNULL((SELECT COUNT(*) FROM dbo.ProductReviews WHERE ProductID=@id), 0)
        WHERE ProductID = @id;
      `);

    return res.json({ success: true });
  } catch (e) {
    console.error('POST /:id/reviews error:', e);
    return res.status(500).json({ error: 'Server error', detail: e.message });
  }
});

module.exports = router;
