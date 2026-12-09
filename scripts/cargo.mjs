#!/usr/bin/env node
/**
 * Run a cargo subcommand against every Rust crate in the repo.
 * Without a Rust toolchain the run is skipped locally (web-only contributors), but fails in CI.
 *
 * Usage: node scripts/cargo.mjs fmt [-- --check]
 *        node scripts/cargo.mjs clippy --all-targets --locked -- -D warnings -A dead_code
 */

import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MANIFESTS = ['apps/desktop-tauri/src-tauri/Cargo.toml', 'apps/desktop-tauri/tools/read-daily/Cargo.toml'];
const [subcommand, ...rest] = process.argv.slice(2);

if (!subcommand) {
  console.error('usage: node scripts/cargo.mjs <subcommand> [args...]');
  process.exit(1);
}

if (spawnSync('cargo', ['--version'], { stdio: 'ignore', shell: process.platform === 'win32' }).status !== 0) {
  if (process.env.CI) {
    console.error('cargo not found');
    process.exit(1);
  }
  console.warn(`cargo not found, skipping \`cargo ${subcommand}\``);
  process.exit(0);
}

for (const manifest of MANIFESTS) {
  const { status } = spawnSync('cargo', [subcommand, '--manifest-path', manifest, ...rest], {
    cwd: ROOT,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (status !== 0) process.exit(status ?? 1);
}
