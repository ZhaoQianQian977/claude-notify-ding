import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs-extra';
import os from 'node:os';
import path from 'node:path';
import { runUninstall } from '../../src/commands/uninstall.js';

let tmpHome: string;
const originalHome = os.homedir;

beforeEach(async () => {
  tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'un-test-'));
  await fs.ensureDir(path.join(tmpHome, '.claude'));
  await fs.ensureDir(path.join(tmpHome, '.claude-notify'));
  await fs.writeJson(path.join(tmpHome, '.claude-notify', 'config.json'), {
    webhook: 'https://x', keyword: 'Claude',
  });
  await fs.writeJson(path.join(tmpHome, '.claude', 'settings.json'), {
    hooks: { Stop: [{ command: 'claude-notify hook on-stop' }] },
    theme: 'dark',
  });
  Object.defineProperty(os, 'homedir', { value: () => tmpHome, configurable: true });
});

afterEach(async () => {
  Object.defineProperty(os, 'homedir', { value: originalHome, configurable: true });
  await fs.remove(tmpHome);
});

describe('runUninstall', () => {
  it('removes config and Stop hook, preserves unrelated settings', async () => {
    await runUninstall();
    expect(await fs.pathExists(path.join(tmpHome, '.claude-notify', 'config.json'))).toBe(false);
    const settings = await fs.readJson(path.join(tmpHome, '.claude', 'settings.json'));
    expect(settings.theme).toBe('dark');
    expect(settings.hooks?.Stop).toBeUndefined();
  });

  it('removes current + legacy hooks (Stop / Notification / SessionStart / UserPromptSubmit)', async () => {
    await fs.writeJson(path.join(tmpHome, '.claude', 'settings.json'), {
      hooks: {
        Stop: [
          { matcher: '', hooks: [{ type: 'command', command: 'claude-notify hook on-stop' }] },
        ],
        SessionStart: [
          { matcher: '', hooks: [{ type: 'command', command: 'claude-notify hook on-session-start' }] },
        ],
        UserPromptSubmit: [
          { matcher: '', hooks: [{ type: 'command', command: 'claude-notify hook on-user-prompt-submit' }] },
        ],
        Notification: [
          { matcher: '', hooks: [{ type: 'command', command: 'claude-notify hook on-notification' }] },
        ],
      },
      theme: 'dark',
    });
    await runUninstall();
    const settings = await fs.readJson(path.join(tmpHome, '.claude', 'settings.json'));
    expect(settings.theme).toBe('dark');
    expect(settings.hooks).toBeUndefined();
  });

  it('preserves third-party hooks while removing claude-notify ones', async () => {
    await fs.writeJson(path.join(tmpHome, '.claude', 'settings.json'), {
      hooks: {
        Stop: [
          {
            matcher: '',
            hooks: [
              { type: 'command', command: 'other-tool stop' },
              { type: 'command', command: 'claude-notify hook on-stop' },
            ],
          },
        ],
      },
    });
    await runUninstall();
    const settings = await fs.readJson(path.join(tmpHome, '.claude', 'settings.json'));
    const stopCmds = (settings.hooks.Stop as any[]).flatMap((g) =>
      g.hooks.map((h: any) => h.command),
    );
    expect(stopCmds).toEqual(['other-tool stop']);
  });

  it('is safe to run when nothing is installed', async () => {
    await fs.remove(path.join(tmpHome, '.claude-notify'));
    await fs.remove(path.join(tmpHome, '.claude', 'settings.json'));
    await expect(runUninstall()).resolves.not.toThrow();
  });
});
