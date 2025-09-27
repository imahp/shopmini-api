// server/middleware/authAdmin.js
module.exports = function authAdmin(req, res, next) {
  // Demo đơn giản: dùng header X-Admin-Key = ADMIN_KEY (env)
  const key = req.header('x-admin-key');
  if (!key || key !== (process.env.ADMIN_KEY || 'changeme')) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
};
