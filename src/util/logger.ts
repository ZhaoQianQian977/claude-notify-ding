import fs from 'fs-extra';
import path from 'node:path';
import { paths } from '../config/paths.js';

function todayFile(): string {
  const d = new Date();
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return path.join(paths.logsDir(), `${yyyy}-${mm}-${dd}.log`);
}

export async function logEvent(
  level: 'info' | 'warn' | 'error',
  event: string,
  data?: Record<string, unknown>,
): Promise<void> {
  await fs.ensureDir(paths.logsDir());
  const line = JSON.stringify({
    ...(data ?? {}),
    ts: new Date().toISOString(),
    level,
    event,
  });
  await fs.appendFile(todayFile(), line + '\n');
}

/**
 * Log retention helpers — keep ~/.claude-notify/logs/ bounded so a long-running
 * install doesn't accumulate years of `.log` files. Only files matching the
 * canonical `YYYY-MM-DD.log` pattern are touched — anything else the user (or
 * a future feature) drops in the dir is left alone.
 */

const CLEANUP_STAMP_FILE = '.last-cleanup';
const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;
const LOG_FILE_PATTERN = /^\d{4}-\d{2}-\d{2}\.log$/;

/**
 * Delete `YYYY-MM-DD.log` files whose mtime is older than `retentionDays` days.
 * Returns the number of files removed. `retentionDays <= 0` is treated as
 * "keep forever" and is a no-op.
 */
export async function cleanupOldLogs(retentionDays: number): Promise<number> {
  if (!Number.isFinite(retentionDays) || retentionDays <= 0) return 0;

  const dir = paths.logsDir();
  if (!(await fs.pathExists(dir))) return 0;

  const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  const entries = await fs.readdir(dir);
  let removed = 0;
  for (const name of entries) {
    if (!LOG_FILE_PATTERN.test(name)) continue;
    const full = path.join(dir, name);
    try {
      const stat = await fs.stat(full);
      if (stat.mtimeMs < cutoff) {
        await fs.remove(full);
        removed++;
      }
    } catch {
      // best-effort — if a file vanishes mid-scan or perms block stat, skip it
    }
  }
  return removed;
}

/**
 * Throttled wrapper around `cleanupOldLogs` — at most one scan per 24h per
 * install, tracked by mtime on `~/.claude-notify/logs/.last-cleanup`. Safe to
 * call on every hook invocation; meant for fire-and-forget use.
 */
export async function maybeCleanupOldLogs(retentionDays: number): Promise<number> {
  if (!Number.isFinite(retentionDays) || retentionDays <= 0) return 0;

  const dir = paths.logsDir();
  const stamp = path.join(dir, CLEANUP_STAMP_FILE);
  try {
    if (await fs.pathExists(stamp)) {
      const st = await fs.stat(stamp);
      if (Date.now() - st.mtimeMs < CLEANUP_INTERVAL_MS) return 0;
    }
  } catch {
    // fall through and attempt cleanup anyway
  }

  // Refresh the stamp BEFORE scanning so concurrent hook invocations don't
  // double-scan. Worst case on a write failure: we scan again next call.
  await fs.ensureDir(dir);
  try {
    await fs.writeFile(stamp, new Date().toISOString());
  } catch {
    // ignore — stamp is an optimisation, not load-bearing
  }

  return cleanupOldLogs(retentionDays);
}
