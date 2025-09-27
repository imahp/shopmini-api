const sql = require('mssql');

let pool; // singleton connection pool

async function getPool() {
  if (pool) return pool;

  const {
    DB_SERVER,
    DB_NAME,
    DB_USER,
    DB_PASS,
    DB_ENCRYPT = 'false',
    DB_TRUST_SERVER_CERT = 'true',
  } = process.env;

  const config = {
    server: DB_SERVER,
    database: DB_NAME,
    user: DB_USER,
    password: DB_PASS,
    options: {
      encrypt: DB_ENCRYPT === 'true',
      trustServerCertificate: DB_TRUST_SERVER_CERT === 'true',
    },
    pool: {
      max: 10,
      min: 0,
      idleTimeoutMillis: 30000,
    },
  };

  pool = await sql.connect(config);
  return pool;
}

module.exports = { sql, getPool };
