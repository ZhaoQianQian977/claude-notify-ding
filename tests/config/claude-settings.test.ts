import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs-extra';
import os from 'node:os';
import path from 'node:path';
import {
  registerHook,
  unregisterHook,
  isHookRegistered,
} from '../../src/config/claude-settings.js';

let tmpHome: string;
const originalHome = os.homedir;

beforeEach(async () => {
  tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'cs-test-'));
  await fs.ensureDir(path.join(tmpHome, '.claude'));
  Object.defineProperty(os, 'homedir', { value: () => tmpHome, configurable: true });
});

afterEach(async () => {
  Object.defineProperty(os, 'homedir', { value: originalHome, configurable: true });
  await fs.remove(tmpHome);
});

describe('claude-settings', () => {
  it('registers a hook into empty settings using Claude Code schema', async () => {
    await registerHook('Stop', 'claude-notify hook on-stop');
    const settings = await fs.readJson(path.join(tmpHome, '.claude', 'settings.json'));
    expect(settings.hooks.Stop).toEqual([
      {
        matcher: '',
        hooks: [{ type: 'command', command: 'claude-notify hook on-stop' }],
      },
    ]);
  });

  it('is idempotent — registering twice does not duplicate', async () => {
    await registerHook('Stop', 'claude-notify hook on-stop');
    await registerHook('Stop', 'claude-notify hook on-stop');
    const settings = await fs.readJson(path.join(tmpHome, '.claude', 'settings.json'));
    // Either the same matcher group with one hook entry, or two matcher groups with the same hook.
    // Implementation should preserve the first form (no duplicate group, no duplicate command).
    expect(settings.hooks.Stop).toHaveLength(1);
    expect(settings.hooks.Stop[0].hooks).toHaveLength(1);
    expect(settings.hooks.Stop[0].hooks[0].command).toBe('claude-notify hook on-stop');
  });

  it('preserves unrelated matcher groups of the same event', async () => {
    await fs.writeJson(path.join(tmpHome, '.claude', 'settings.json'), {
      hooks: {
        Stop: [
          {
            matcher: '',
            hooks: [{ type: 'command', command: 'other-tool stop' }],
          },
        ],
      },
    });
    await registerHook('Stop', 'claude-notify hook on-stop');
    const settings = await fs.readJson(path.join(tmpHome, '.claude', 'settings.json'));
    // The 'other-tool stop' entry must survive.
    const allCommands = settings.hooks.Stop.flatMap((g: any) =>
      g.hooks.map((h: any) => h.command),
    );
    expect(allCommands).toContain('other-tool stop');
    expect(allCommands).toContain('claude-notify hook on-stop');
  });

  it('preserves unrelated top-level settings', async () => {
    await fs.writeJson(path.join(tmpHome, '.claude', 'settings.json'), {
      theme: 'dark',
      model: 'sonnet',
    });
    await registerHook('Stop', 'claude-notify hook on-stop');
    const settings = await fs.readJson(path.join(tmpHome, '.claude', 'settings.json'));
    expect(settings.theme).toBe('dark');
    expect(settings.model).toBe('sonnet');
  });

  it('isHookRegistered detects presence in new schema', async () => {
    expect(await isHookRegistered('Stop', 'claude-notify hook on-stop')).toBe(false);
    await registerHook('Stop', 'claude-notify hook on-stop');
    expect(await isHookRegistered('Stop', 'claude-notify hook on-stop')).toBe(true);
  });

  it('isHookRegistered detects presence in a pre-existing nested matcher group', async () => {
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
    expect(await isHookRegistered('Stop', 'claude-notify hook on-stop')).toBe(true);
    expect(await isHookRegistered('Stop', 'never-registered')).toBe(false);
  });

  it('unregisterHook removes only the matching entry from a shared group', async () => {
    await fs.writeJson(path.join(tmpHome, '.claude', 'settings.json'), {
      hooks: {
        Stop: [
          {
            matcher: '',
            hooks: [
              { type: 'command', command: 'other' },
              { type: 'command', command: 'claude-notify hook on-stop' },
            ],
          },
        ],
      },
    });
    await unregisterHook('Stop', 'claude-notify hook on-stop');
    const settings = await fs.readJson(path.join(tmpHome, '.claude', 'settings.json'));
    expect(settings.hooks.Stop).toEqual([
      {
        matcher: '',
        hooks: [{ type: 'command', command: 'other' }],
      },
    ]);
  });

  it('unregisterHook drops empty matcher groups and the event key', async () => {
    await registerHook('Stop', 'claude-notify hook on-stop');
    await unregisterHook('Stop', 'claude-notify hook on-stop');
    const settings = await fs.readJson(path.join(tmpHome, '.claude', 'settings.json'));
    expect(settings.hooks?.Stop).toBeUndefined();
  });

  it('is robust against the OLD broken schema in pre-existing files', async () => {
    // A previous buggy version of claude-notify wrote: hooks.Stop = [{ command }]
    // After uninstall+reregister, the result should be valid.
    await fs.writeJson(path.join(tmpHome, '.claude', 'settings.json'), {
      hooks: {
        Stop: [
          { command: 'claude-notify hook on-stop' }, // OLD broken shape
        ],
      },
    });
    // unregisterHook must still find and remove it, so users can recover.
    await unregisterHook('Stop', 'claude-notify hook on-stop');
    const settings = await fs.readJson(path.join(tmpHome, '.claude', 'settings.json'));
    expect(settings.hooks?.Stop).toBeUndefined();
  });
});
