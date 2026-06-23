import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs-extra';
import os from 'node:os';
import path from 'node:path';
import { runInit } from '../../src/commands/init.js';

const sendMock = vi.fn();
vi.mock('../../src/dingtalk/client.js', () => ({
  sendToWebhook: (...args: unknown[]) => sendMock(...args),
  DingTalkError: class extends Error {},
}));

let tmpHome: string;
const originalHome = os.homedir;

beforeEach(async () => {
  tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'init-test-'));
  await fs.ensureDir(path.join(tmpHome, '.claude'));
  Object.defineProperty(os, 'homedir', { value: () => tmpHome, configurable: true });
  sendMock.mockReset();
  sendMock.mockResolvedValue(undefined);
});

afterEach(async () => {
  Object.defineProperty(os, 'homedir', { value: originalHome, configurable: true });
  await fs.remove(tmpHome);
});

describe('runInit', () => {
  it('writes config and registers Stop + Notification hooks', async () => {
    const result = await runInit({
      webhook: 'https://oapi.dingtalk.com/robot/send?access_token=X',
      keyword: 'Claude',
    });
    expect(result.ok).toBe(true);

    const cfg = await fs.readJson(path.join(tmpHome, '.claude-notify', 'config.json'));
    expect(cfg.webhook).toContain('access_token=X');
    expect(cfg.keyword).toBe('Claude');
    expect(cfg.schemaVersion).toBe(3);
    // v3 schema dropped these
    expect(cfg.bridge).toBeUndefined();
    expect(cfg.delay).toBeUndefined();

    const settings = await fs.readJson(path.join(tmpHome, '.claude', 'settings.json'));
    const allCommands = (event: string) =>
      (settings.hooks[event] as any[]).flatMap((g) =>
        g.hooks.map((h: any) => h.command),
      );
    expect(allCommands('Stop')).toContain('claude-notify hook on-stop');
    expect(allCommands('Notification')).toContain('claude-notify hook on-notification');
    // Legacy bridge hooks not registered
    expect(settings.hooks.SessionStart).toBeUndefined();
    expect(settings.hooks.UserPromptSubmit).toBeUndefined();
  });

  it('sends a test message during init', async () => {
    await runInit({
      webhook: 'https://oapi.dingtalk.com/robot/send?access_token=X',
      keyword: 'Claude',
    });
    expect(sendMock).toHaveBeenCalledTimes(1);
    const [, payload] = sendMock.mock.calls[0];
    expect((payload as any).msgtype).toBe('markdown');
    expect((payload as any).markdown.title).toContain('Claude');
    expect((payload as any).markdown.text).toContain('配置成功');
  });

  it('reports failure when test webhook fails — does NOT write config', async () => {
    sendMock.mockRejectedValue(new Error('invalid token'));
    const result = await runInit({
      webhook: 'https://bad',
      keyword: 'Claude',
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain('invalid token');
    expect(
      await fs.pathExists(path.join(tmpHome, '.claude-notify', 'config.json')),
    ).toBe(false);
  });

  it('wipes legacy bridge-era hooks left over from a pre-0.2 install', async () => {
    // Seed settings.json with the 4-hook bridge-era setup.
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
    await runInit({
      webhook: 'https://oapi.dingtalk.com/robot/send?access_token=X',
      keyword: 'Claude',
    });
    const settings = await fs.readJson(path.join(tmpHome, '.claude', 'settings.json'));
    expect(settings.theme).toBe('dark');
    expect(settings.hooks.Stop).toBeDefined();
    expect(settings.hooks.Notification).toBeDefined();
    // Legacy hooks gone
    expect(settings.hooks.SessionStart).toBeUndefined();
    expect(settings.hooks.UserPromptSubmit).toBeUndefined();
  });
});
