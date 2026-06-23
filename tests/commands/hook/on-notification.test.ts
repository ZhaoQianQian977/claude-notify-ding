import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs-extra';
import os from 'node:os';
import path from 'node:path';
import {
  runOnNotification,
  classifyNotification,
} from '../../../src/commands/hook/on-notification.js';

const sendMock = vi.fn();
vi.mock('../../../src/dingtalk/client.js', () => ({
  sendToWebhook: (...args: unknown[]) => sendMock(...args),
  DingTalkError: class extends Error {},
}));

let tmpHome: string;
const originalHome = os.homedir;

beforeEach(async () => {
  tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'on-notif-'));
  Object.defineProperty(os, 'homedir', { value: () => tmpHome, configurable: true });
  sendMock.mockReset();
  sendMock.mockResolvedValue(undefined);
});

afterEach(async () => {
  Object.defineProperty(os, 'homedir', { value: originalHome, configurable: true });
  for (let i = 0; i < 5; i++) {
    try { await fs.remove(tmpHome); return; }
    catch (err) {
      if (i === 4) throw err;
      await new Promise((r) => setTimeout(r, 50 * (i + 1)));
    }
  }
});

async function writeConfig(extra: Partial<{ idleReminder: boolean }> = {}) {
  await fs.ensureDir(path.join(tmpHome, '.claude-notify'));
  await fs.writeJson(path.join(tmpHome, '.claude-notify', 'config.json'), {
    webhook: 'https://oapi.dingtalk.com/robot/send?access_token=X',
    keyword: 'Claude',
    notifications: { idleReminder: extra.idleReminder ?? false },
  });
}

// ---- classifyNotification ----

describe('classifyNotification', () => {
  it('detects "permission to use ..." as permission', () => {
    expect(classifyNotification('Claude needs your permission to use Bash')).toBe('permission');
    expect(classifyNotification('Claude is requesting permission to use Edit')).toBe('permission');
  });

  it('detects the short "Claude needs your permission" wording (current Claude Code)', () => {
    expect(classifyNotification('Claude needs your permission')).toBe('permission');
  });

  it('detects "waiting for your input" as idle', () => {
    expect(classifyNotification('Claude is waiting for your input')).toBe('idle');
    expect(classifyNotification('Waiting for input...')).toBe('idle');
  });

  it('classifies anything else as unknown', () => {
    expect(classifyNotification('Some new wording we have not seen')).toBe('unknown');
    expect(classifyNotification('')).toBe('unknown');
  });

  it('is case insensitive', () => {
    expect(classifyNotification('CLAUDE NEEDS YOUR PERMISSION TO USE Bash')).toBe('permission');
  });
});

// ---- permission ----

describe('runOnNotification: permission', () => {
  it('sends a text reminder including the tool name from the hook message', async () => {
    await writeConfig();
    const code = await runOnNotification({
      session_id: 'sid',
      transcript_path: '',
      cwd: '/proj/my-app',
      message: 'Claude needs your permission to use Bash',
    });
    expect(code).toBe(0);
    const payload = sendMock.mock.calls[0][1] as any;
    expect(payload.msgtype).toBe('markdown');
    expect(payload.markdown.text).toContain('授权');
    expect(payload.markdown.text).toContain('Bash');
    expect(payload.markdown.title).toContain('my-app');
  });
});

// ---- idle reminder gating ----

describe('runOnNotification: idle reminder', () => {
  it('SUPPRESSES idle reminders by default', async () => {
    await writeConfig({ idleReminder: false });
    await runOnNotification({
      session_id: 'sid',
      transcript_path: '',
      cwd: '/x',
      message: 'Claude is waiting for your input',
    });
    expect(sendMock).not.toHaveBeenCalled();
  });

  it('PUSHES idle reminders when notifications.idleReminder=true', async () => {
    await writeConfig({ idleReminder: true });
    await runOnNotification({
      session_id: 'sid',
      transcript_path: '',
      cwd: '/x/myproj',
      message: 'Claude is waiting for your input',
    });
    const payload = sendMock.mock.calls[0][1] as any;
    expect(payload.msgtype).toBe('markdown');
    expect(payload.markdown.text).toContain('waiting for your input');
    expect(payload.markdown.title).toContain('myproj');
  });
});

// ---- unknown / not-configured ----

describe('runOnNotification: edge paths', () => {
  it('still pushes a plain text reminder for unknown message wording', async () => {
    await writeConfig();
    await runOnNotification({
      session_id: 'sid',
      transcript_path: '',
      cwd: '/x',
      message: 'Some future Claude notification format',
    });
    const payload = sendMock.mock.calls[0][1] as any;
    expect(payload.msgtype).toBe('markdown');
    expect(payload.markdown.text).toContain('Some future Claude notification format');
  });

  it('silently does nothing when not configured', async () => {
    await runOnNotification({
      session_id: 'sid',
      transcript_path: '',
      cwd: '/x',
      message: 'Claude needs your permission to use Bash',
    });
    expect(sendMock).not.toHaveBeenCalled();
  });
});
