import fs from 'fs-extra';
import path from 'node:path';
import { paths } from './paths.js';

type HookEvent = 'Stop' | 'SessionStart' | 'UserPromptSubmit' | 'Notification';

interface HookCommandEntry {
  type: 'command';
  command: string;
  timeout?: number;
}

interface HookMatcherGroup {
  matcher?: string;
  hooks: HookCommandEntry[];
  [k: string]: unknown;
}

// Permissive type: also tolerates legacy { command } entries from a buggy earlier version.
interface LegacyOrCurrentHookEntry {
  type?: 'command';
  command?: string;
  matcher?: string;
  hooks?: HookCommandEntry[];
  [k: string]: unknown;
}

interface ClaudeSettings {
  hooks?: Partial<Record<HookEvent, LegacyOrCurrentHookEntry[]>>;
  [key: string]: unknown;
}

async function readSettings(): Promise<ClaudeSettings> {
  const file = paths.claudeSettingsFile();
  if (!(await fs.pathExists(file))) return {};
  return (await fs.readJson(file)) as ClaudeSettings;
}

async function writeSettings(s: ClaudeSettings): Promise<void> {
  const file = paths.claudeSettingsFile();
  await fs.ensureDir(path.dirname(file));
  await fs.writeJson(file, s, { spaces: 2 });
}

/**
 * Returns true if `entry` is a properly-shaped matcher group whose inner hooks
 * include the given command. Tolerates the legacy buggy shape `{ command }`.
 */
function entryHasCommand(entry: LegacyOrCurrentHookEntry, command: string): boolean {
  // Legacy buggy shape: { command: '...' } at the top level.
  if (entry.command === command && !entry.hooks) return true;
  // Current correct shape: { matcher?, hooks: [{ type, command }] }
  if (Array.isArray(entry.hooks)) {
    return entry.hooks.some(
      (h) => h && h.type === 'command' && h.command === command,
    );
  }
  return false;
}

export async function registerHook(event: HookEvent, command: string): Promise<void> {
  const settings = await readSettings();
  settings.hooks ??= {};
  settings.hooks[event] ??= [];
  const arr = settings.hooks[event]!;

  // Idempotent: skip if any existing entry already contains this command (in either shape).
  if (arr.some((e) => entryHasCommand(e, command))) {
    await writeSettings(settings);
    return;
  }

  const newGroup: HookMatcherGroup = {
    matcher: '',
    hooks: [{ type: 'command', command }],
  };
  arr.push(newGroup);
  await writeSettings(settings);
}

export async function unregisterHook(event: HookEvent, command: string): Promise<void> {
  const settings = await readSettings();
  const evtArr = settings.hooks?.[event];
  if (!evtArr) return;

  // Strip our command from each entry, accommodating both legacy and current shapes.
  const remaining: LegacyOrCurrentHookEntry[] = [];
  for (const entry of evtArr) {
    // Legacy shape: drop the whole entry if it matches.
    if (entry.command === command && !entry.hooks) continue;

    // Current shape: filter inner hooks.
    if (Array.isArray(entry.hooks)) {
      const filteredInner = entry.hooks.filter(
        (h) => !(h && h.type === 'command' && h.command === command),
      );
      if (filteredInner.length === 0) continue; // drop emptied matcher group
      remaining.push({ ...entry, hooks: filteredInner });
      continue;
    }

    // Unknown shape: leave it alone.
    remaining.push(entry);
  }

  if (remaining.length === 0) {
    delete settings.hooks![event];
  } else {
    settings.hooks![event] = remaining;
  }

  if (settings.hooks && Object.keys(settings.hooks).length === 0) {
    delete settings.hooks;
  }
  await writeSettings(settings);
}

export async function isHookRegistered(event: HookEvent, command: string): Promise<boolean> {
  const settings = await readSettings();
  const evtArr = settings.hooks?.[event];
  if (!evtArr) return false;
  return evtArr.some((e) => entryHasCommand(e, command));
}
