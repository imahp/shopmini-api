const express = require('express');
const { getPool } = require('../db');
const router = express.Router();

/**
 * GET /api/categories
 */
router.get('/', async (_req, res) => {
  try {
    const pool = await getPool();
    const rs = await pool.query(`
      SELECT CategoryID, [Name], Slug
      FROM dbo.Categories
      WHERE IsActive = 1
      ORDER BY SortOrder ASC, [Name] ASC
    `);
    res.json(rs.recordset);
  } catch (err) {
    console.error('GET /api/categories error:', err);
    res.status(500).json({ error: 'Server error', detail: err.message });
  }
});

module.exports = router;
