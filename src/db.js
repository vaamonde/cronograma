const mysql = require('mysql2/promise');
const config = require('./config');

const pool = mysql.createPool({
  ...config.db, connectionLimit: 10, dateStrings: true, decimalNumbers: true,
  charset: 'utf8mb4',
});

const q = async (sql, params) => (await pool.query(sql, params))[0];
const um = async (sql, params) => (await q(sql, params))[0];

async function transacao(fn) {
  const c = await pool.getConnection();
  try {
    await c.beginTransaction();
    const r = await fn(async (sql, params) => (await c.query(sql, params))[0]);
    await c.commit();
    return r;
  } catch (err) {
    await c.rollback();
    throw err;
  } finally {
    c.release();
  }
}
module.exports = { pool, q, um, transacao };
