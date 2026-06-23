import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs-extra';
import os from 'node:os';
import path from 'node:path';
import { logEvent, cleanupOldLogs, maybeCleanupOldLogs } from '../../src/util/logger.js';

let tmpHome: string;
const originalHome = os.homedir;

beforeEach(async () => {
  tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'log-test-'));
  Object.defineProperty(os, 'homedir', { value: () => tmpHome, configurable: true });
});

afterEach(async () => {
  Object.defineProperty(os, 'homedir', { value: originalHome, configurable: true });
  await fs.remove(tmpHome);
});

describe('logger', () => {
  it('appends a JSON line to today log file', async () => {
    await logEvent('info', 'test_event', { foo: 'bar' });
    const files = await fs.readdir(path.join(tmpHome, '.claude-notify', 'logs'));
    expect(files).toHaveLength(1);
    const content = await fs.readFile(
      path.join(tmpHome, '.claude-notify', 'logs', files[0]),
      'utf8',
    );
    const obj = JSON.parse(content.trim());
    expect(obj.level).toBe('info');
    expect(obj.event).toBe('test_event');
    expect(obj.foo).toBe('bar');
  });

  it('meta fields override conflicting data keys', async () => {
    await logEvent('error', 'real_event', {
      ts: 'fake-ts',
      level: 'info',
      event: 'fake_event',
      msg: 'real',
    });
    const files = await fs.readdir(path.join(tmpHome, '.claude-notify', 'logs'));
    const content = await fs.readFile(
      path.join(tmpHome, '.claude-notify', 'logs', files[0]),
      'utf8',
    );
    const obj = JSON.parse(content.trim());
    expect(obj.level).toBe('error');
    expect(obj.event).toBe('real_event');
    expect(obj.ts).not.toBe('fake-ts');
    expect(obj.msg).toBe('real'); // non-conflicting field preserved
  });
});

describe('cleanupOldLogs', () => {
  const logsDir = () => path.join(tmpHome, '.claude-notify', 'logs');

  async function writeLogWithMtime(name: string, ageDays: number) {
    await fs.ensureDir(logsDir());
    const full = path.join(logsDir(), name);
    await fs.writeFile(full, 'x\n');
    const mtime = new Date(Date.now() - ageDays * 24 * 60 * 60 * 1000);
    await fs.utimes(full, mtime, mtime);
    return full;
  }

  it('removes only .log files older than retentionDays', async () => {
    await writeLogWithMtime('2020-01-01.log', 30);
    await writeLogWithMtime('2020-01-02.log', 10);
    await writeLogWithMtime('2099-12-31.log', 1);

    const removed = await cleanupOldLogs(7);
    expect(removed).toBe(2);

    const left = await fs.readdir(logsDir());
    expect(left.sort()).toEqual(['2099-12-31.log']);
  });

  it('leaves non-conforming filenames alone', async () => {
    await writeLogWithMtime('2020-01-01.log', 30);
    await writeLogWithMtime('notes.txt', 30);
    await writeLogWithMtime('cleanup-script.sh', 30);

    await cleanupOldLogs(7);
    const left = (await fs.readdir(logsDir())).sort();
    expect(left).toEqual(['cleanup-script.sh', 'notes.txt']);
  });

  it('retentionDays <= 0 is a no-op (keep forever)', async () => {
    await writeLogWithMtime('2020-01-01.log', 9999);
    expect(await cleanupOldLogs(0)).toBe(0);
    expect(await cleanupOldLogs(-5)).toBe(0);
    const left = await fs.readdir(logsDir());
    expect(left).toContain('2020-01-01.log');
  });

  it('returns 0 when logs dir does not exist', async () => {
    expect(await cleanupOldLogs(7)).toBe(0);
  });
});

describe('maybeCleanupOldLogs', () => {
  const logsDir = () => path.join(tmpHome, '.claude-notify', 'logs');

  it('runs once then no-ops within the 24h throttle window', async () => {
    await fs.ensureDir(logsDir());
    const stale = path.join(logsDir(), '2020-01-01.log');
    await fs.writeFile(stale, 'x');
    const old = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    await fs.utimes(stale, old, old);

    expect(await maybeCleanupOldLogs(7)).toBe(1);
    // second call within the window — stamp file blocks the rescan
    const stale2 = path.join(logsDir(), '2020-01-02.log');
    await fs.writeFile(stale2, 'x');
    await fs.utimes(stale2, old, old);
    expect(await maybeCleanupOldLogs(7)).toBe(0);
    expect(await fs.pathExists(stale2)).toBe(true);
  });

  it('does nothing when retentionDays <= 0', async () => {
    expect(await maybeCleanupOldLogs(0)).toBe(0);
    // No stamp file should be written either
    expect(await fs.pathExists(path.join(logsDir(), '.last-cleanup'))).toBe(false);
  });
});
