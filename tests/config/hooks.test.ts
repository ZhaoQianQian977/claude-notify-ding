import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs-extra';
import os from 'node:os';
import path from 'node:path';
import {
  HOOK_COMMANDS,
  LEGACY_HOOK_COMMANDS,
  registerAllHooks,
  unregisterAllHooks,
  getRegisteredHookStatus,
} from '../../src/config/hooks.js';

let tmpHome: string;
const originalHome = os.homedir;

beforeEach(async () => {
  tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'hooks-test-'));
  await fs.ensureDir(path.join(tmpHome, '.claude'));
  Object.defineProperty(os, 'homedir', { value: () => tmpHome, configurable: true });
});

afterEach(async () => {
  Object.defineProperty(os, 'homedir', { value: originalHome, configurable: true });
  await fs.remove(tmpHome);
});

const settingsFile = () => path.join(tmpHome, '.claude', 'settings.json');

function allCommandsForEvent(settings: any, event: string): string[] {
  const arr = settings.hooks?.[event];
  if (!Array.isArray(arr)) return [];
  return arr.flatMap((g: any) =>
    Array.isArray(g.hooks) ? g.hooks.map((h: any) => h.command) : [],
  );
}

describe('HOOK_COMMANDS table', () => {
  it('registers Stop + Notification today', () => {
    const events = HOOK_COMMANDS.map((h) => h.event).sort();
    expect(events).toEqual(['Notification', 'Stop']);
  });

  it('every command begins with "claude-notify hook " to keep namespace clean', () => {
    for (const h of HOOK_COMMANDS) {
      expect(h.command.startsWith('claude-notify hook ')).toBe(true);
    }
  });
});

describe('LEGACY_HOOK_COMMANDS table', () => {
  it('lists the bridge-era hooks pre-0.2 registered but we no longer ship', () => {
    const events = LEGACY_HOOK_COMMANDS.map((h) => h.event).sort();
    expect(events).toEqual(['SessionStart', 'UserPromptSubmit']);
  });
});

describe('registerAllHooks', () => {
  it('registers Stop + Notification', async () => {
    const wrote = await registerAllHooks();
    expect(wrote.map((h) => h.event).sort()).toEqual(['Notification', 'Stop']);

    const settings = await fs.readJson(settingsFile());
    expect(allCommandsForEvent(settings, 'Stop')).toContain('claude-notify hook on-stop');
    expect(allCommandsForEvent(settings, 'Notification')).toContain(
      'claude-notify hook on-notification',
    );
    expect(settings.hooks?.SessionStart).toBeUndefined();
    expect(settings.hooks?.UserPromptSubmit).toBeUndefined();
  });

  it('is idempotent across repeated calls (no duplicates)', async () => {
    await registerAllHooks();
    await registerAllHooks();
    const settings = await fs.readJson(settingsFile());
    for (const evt of ['Stop', 'Notification']) {
      const cmds = allCommandsForEvent(settings, evt);
      const ours = cmds.filter((c) => c.startsWith('claude-notify hook '));
      expect(ours).toHaveLength(1);
    }
  });

  it('wipes legacy bridge-era hooks before registering current ones', async () => {
    // Seed settings.json with a pre-0.2 install.
    await fs.writeJson(settingsFile(), {
      hooks: {
        SessionStart: [
          { matcher: '', hooks: [{ type: 'command', command: 'claude-notify hook on-session-start' }] },
        ],
        UserPromptSubmit: [
          { matcher: '', hooks: [{ type: 'command', command: 'claude-notify hook on-user-prompt-submit' }] },
        ],
      },
    });
    await registerAllHooks();
    const settings = await fs.readJson(settingsFile());
    expect(settings.hooks.SessionStart).toBeUndefined();
    expect(settings.hooks.UserPromptSubmit).toBeUndefined();
    expect(settings.hooks.Stop).toBeDefined();
    expect(settings.hooks.Notification).toBeDefined();
  });

  it('preserves unrelated entries in the same event', async () => {
    await fs.writeJson(settingsFile(), {
      hooks: {
        Stop: [
          { matcher: '', hooks: [{ type: 'command', command: 'other-tool stop' }] },
        ],
      },
      theme: 'dark',
    });
    await registerAllHooks();
    const settings = await fs.readJson(settingsFile());
    expect(allCommandsForEvent(settings, 'Stop')).toEqual(
      expect.arrayContaining(['other-tool stop', 'claude-notify hook on-stop']),
    );
    expect(settings.theme).toBe('dark');
  });
});

describe('unregisterAllHooks', () => {
  it('removes every claude-notify hook (current + legacy)', async () => {
    // Seed both current and legacy hooks.
    await fs.writeJson(settingsFile(), {
      hooks: {
        Stop: [
          { matcher: '', hooks: [{ type: 'command', command: 'claude-notify hook on-stop' }] },
        ],
        Notification: [
          { matcher: '', hooks: [{ type: 'command', command: 'claude-notify hook on-notification' }] },
        ],
        SessionStart: [
          { matcher: '', hooks: [{ type: 'command', command: 'claude-notify hook on-session-start' }] },
        ],
        UserPromptSubmit: [
          { matcher: '', hooks: [{ type: 'command', command: 'claude-notify hook on-user-prompt-submit' }] },
        ],
      },
    });
    await unregisterAllHooks();
    const settings = await fs.readJson(settingsFile());
    expect(settings.hooks).toBeUndefined();
  });

  it('preserves third-party hooks in the same event', async () => {
    await fs.writeJson(settingsFile(), {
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
    await unregisterAllHooks();
    const settings = await fs.readJson(settingsFile());
    expect(allCommandsForEvent(settings, 'Stop')).toEqual(['other-tool stop']);
  });

  it('is safe to run when nothing is registered', async () => {
    await expect(unregisterAllHooks()).resolves.not.toThrow();
  });
});

describe('getRegisteredHookStatus', () => {
  it('reports current hooks as not-registered on a clean machine', async () => {
    const status = await getRegisteredHookStatus();
    expect(status).toHaveLength(HOOK_COMMANDS.length);
    expect(status.every((s) => s.registered === false)).toBe(true);
  });

  it('reflects what registerAllHooks() wrote', async () => {
    await registerAllHooks();
    const status = await getRegisteredHookStatus();
    expect(status.every((s) => s.registered === true)).toBe(true);
  });

  it('does NOT list legacy hooks even if they happen to still be present', async () => {
    await fs.writeJson(settingsFile(), {
      hooks: {
        SessionStart: [
          { matcher: '', hooks: [{ type: 'command', command: 'claude-notify hook on-session-start' }] },
        ],
      },
    });
    const status = await getRegisteredHookStatus();
    const events = status.map((s) => s.event);
    expect(events).not.toContain('SessionStart');
  });
});
