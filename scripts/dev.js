#!/usr/bin/env node
/** Starts the Vite dev server and the Express API together for local work. */
import { spawn } from 'node:child_process';

const children = [];
function start(command, args) {
  const child = spawn(command, args, { stdio: 'inherit', shell: process.platform === 'win32' });
  children.push(child);
  child.on('exit', (code) => {
    for (const other of children) if (other !== child) other.kill('SIGTERM');
    process.exit(code ?? 0);
  });
  return child;
}

start('node', ['server/index.js']);
start('npx', ['vite', '--host', '127.0.0.1', '--port', '5173']);
