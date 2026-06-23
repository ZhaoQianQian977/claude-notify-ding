import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs-extra';
import os from 'node:os';
import path from 'node:path';
import { collectStatus, renderStatus } from '../../src/commands/status.js';

let tmpHome: string;
const originalHome = os.homedir;

beforeEach(async () => {
  tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'st-test-'));
  await fs.ensureDir(path.join(tmpHome, '.claude'));
  Object.defineProperty(os, 'homedir', { value: () => tmpHome, configurable: true });
});

afterEach(async () => {
  Object.defineProperty(os, 'homedir', { value: originalHome, configurable: true });
  for (let i = 0; i < 5; i++) {
    try {
      await fs.remove(tmpHome);
      return;
    } catch (err) {
      if (i === 4) throw err;
      await new Promise((r) => setTimeout(r, 50 * (i + 1)));
    }
  }
});

async function writeConfig() {
  await fs.ensureDir(path.join(tmpHome, '.claude-notify'));
  await fs.writeJson(path.join(tmpHome, '.claude-notify', 'config.json'), {
    webhook: 'https://oapi.dingtalk.com/robot/send?access_token=X',
    keyword: 'Claude',
  });
}

describe('collectStatus: no config', () => {
  it('reports configured=false and lists hooks with registered=false', async () => {
    const s = await collectStatus();
    expect(s.configured).toBe(false);
    expect(s.hooks).toHaveLength(2); // Stop + Notification
    expect(s.hooks.every((h) => h.registered === false)).toBe(true);
  });
});

describe('collectStatus: configured', () => {
  it('reports configured=true with masked webhook and hook state', async () => {
    await writeConfig();
    await fs.writeJson(path.join(tmpHome, '.claude', 'settings.json'), {
      hooks: {
        Stop: [
          { matcher: '', hooks: [{ type: 'command', command: 'claude-notify hook on-stop' }] },
        ],
        Notification: [
          {
            matcher: '',
            hooks: [{ type: 'command', command: 'claude-notify hook on-notification' }],
          },
        ],
      },
    });
    const s = await collectStatus();
    expect(s.configured).toBe(true);
    expect(s.keyword).toBe('Claude');
    expect(s.webhookMasked).toMatch(/access_token=\*+X?/);

    const stop = s.hooks.find((h) => h.event === 'Stop');
    const notif = s.hooks.find((h) => h.event === 'Notification');
    expect(stop?.registered).toBe(true);
    expect(notif?.registered).toBe(true);
  });

  it('reports a missing hook as not registered', async () => {
    await writeConfig();
    await fs.writeJson(path.join(tmpHome, '.claude', 'settings.json'), {
      hooks: {
        Stop: [
          { matcher: '', hooks: [{ type: 'command', command: 'claude-notify hook on-stop' }] },
        ],
      },
    });
    const s = await collectStatus();
    expect(s.hooks.find((h) => h.event === 'Stop')?.registered).toBe(true);
    expect(s.hooks.find((h) => h.event === 'Notification')?.registered).toBe(false);
  });
});

describe('renderStatus', () => {
  it('renders a not-configured status', () => {
    const out = renderStatus({
      configured: false,
      hooks: [
        { event: 'Stop', command: 'claude-notify hook on-stop', registered: false },
        { event: 'Notification', command: 'claude-notify hook on-notification', registered: false },
      ],
    });
    expect(out).toContain('未配置');
    expect(out).toContain('Hooks:');
    expect(out).toMatch(/✗\s+Stop/);
    expect(out).toMatch(/✗\s+Notification/);
  });

  it('renders a fully-configured status', () => {
    const out = renderStatus({
      configured: true,
      keyword: 'Claude',
      webhookMasked: 'https://oapi.dingtalk.com/robot/send?access_token=****X',
      hooks: [
        { event: 'Stop', command: 'claude-notify hook on-stop', registered: true },
        { event: 'Notification', command: 'claude-notify hook on-notification', registered: true },
      ],
    });
    expect(out).toContain('✓ 已存在');
    expect(out).toContain('Claude');
    expect(out).toContain('access_token=****X');
    expect(out).toMatch(/✓\s+Stop/);
    expect(out).toMatch(/✓\s+Notification/);
  });
});
