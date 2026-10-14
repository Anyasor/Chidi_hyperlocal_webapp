/**
 * LocalPros · config/db.js
 * Shared PostgreSQL connection pool.
 */
import 'dotenv/config';
import pkg from 'pg';

const { Pool } = pkg;

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT,
  database: process.env.DB_NAME || 'localpros',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD ,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 2000,
});

pool.on('error', (err) => {
  console.error('[db] Unexpected idle client error:', err.message);
});

export default pool;
