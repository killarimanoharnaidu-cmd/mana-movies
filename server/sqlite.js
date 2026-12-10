import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { DB_FILE } from './config.js';

const require = createRequire(import.meta.url);
const initSqlJs = require('sql.js');

const distDir = path.dirname(require.resolve('sql.js'));
const SQL = await initSqlJs({ locateFile: (file) => path.join(distDir, file) });

const database = fs.existsSync(DB_FILE)
  ? new SQL.Database(fs.readFileSync(DB_FILE))
  : new SQL.Database();

/** Durably write the SQLite image to disk (atomic rename). */
function persist() {
  const image = Buffer.from(database.export());
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, image);
  fs.renameSync(tmp, DB_FILE);
}

function bindParams(stmt, params) {
  if (params === undefined || params === null) return;
  if (Array.isArray(params)) {
    stmt.bind(params);
    return;
  }
  const named = {};
  for (const [key, value] of Object.entries(params)) {
    const prefixed = /^[:@$]/.test(key) ? key : `:${key}`;
    named[prefixed] = value === undefined ? null : value;
  }
  stmt.bind(named);
}

/** Run one or more statements (DDL / migrations). */
export function exec(sql) {
  database.exec(sql);
  persist();
}

/** INSERT / UPDATE / DELETE. Returns { changes, lastInsertRowid }. */
export function run(sql, params) {
  const stmt = database.prepare(sql);
  try {
    bindParams(stmt, params);
    stmt.step();
  } finally {
    stmt.free();
  }
  const changes = database.getRowsModified();
  const idRow = database.exec('SELECT last_insert_rowid() AS id');
  const lastInsertRowid = idRow?.[0]?.values?.[0]?.[0] ?? null;
  persist();
  return { changes, lastInsertRowid };
}

/** Single row or undefined. */
export function get(sql, params) {
  const stmt = database.prepare(sql);
  try {
    bindParams(stmt, params);
    if (!stmt.step()) return undefined;
    return stmt.getAsObject();
  } finally {
    stmt.free();
  }
}

/** All rows. */
export function all(sql, params) {
  const stmt = database.prepare(sql);
  const rows = [];
  try {
    bindParams(stmt, params);
    while (stmt.step()) rows.push(stmt.getAsObject());
  } finally {
    stmt.free();
  }
  return rows;
}

export default { exec, run, get, all };
