import {
  registerHook,
  unregisterHook,
  isHookRegistered,
} from './claude-settings.js';

/**
 * The Claude Code hook events claude-notify integrates with, paired with the
 * exact command string we register in `~/.claude/settings.json`.
 *
 * Keeping this table the single source of truth means:
 *   - `init` registers exactly what `uninstall` will remove
 *   - `status` can iterate over the same list
 */
export type HookEvent = 'Stop' | 'SessionStart' | 'UserPromptSubmit' | 'Notification';

export interface HookCommand {
  event: HookEvent;
  command: string;
}

/**
 * The set of hooks claude-notify registers today. Stop → text recap when a
 * turn finishes; Notification → text recap when Claude needs permission or
 * is idle waiting on input.
 */
export const HOOK_COMMANDS: readonly HookCommand[] = [
  { event: 'Stop', command: 'claude-notify hook on-stop' },
  { event: 'Notification', command: 'claude-notify hook on-notification' },
];

/**
 * Hooks earlier versions of claude-notify (pre-0.2) used to register but no
 * longer ship a command for. `uninstall` and `init` both wipe these so a
 * user upgrading from a bridge-era install doesn't end up with stale entries
 * in `~/.claude/settings.json` that point at non-existent commands.
 */
export const LEGACY_HOOK_COMMANDS: readonly HookCommand[] = [
  { event: 'SessionStart', command: 'claude-notify hook on-session-start' },
  { event: 'UserPromptSubmit', command: 'claude-notify hook on-user-prompt-submit' },
];

/**
 * Idempotently register every hook in `HOOK_COMMANDS`, after first wiping
 * any legacy hook entries left over from a pre-0.2 install. Returns the list
 * that's now present.
 */
export async function registerAllHooks(): Promise<HookCommand[]> {
  // Clean up legacy hooks first so settings.json doesn't keep pointing at
  // commands that no longer exist.
  for (const h of LEGACY_HOOK_COMMANDS) {
    await unregisterHook(h.event, h.command);
  }
  for (const h of HOOK_COMMANDS) {
    await registerHook(h.event, h.command);
  }
  return [...HOOK_COMMANDS];
}

/**
 * Remove every hook claude-notify could ever have registered — current and
 * legacy — regardless of which version originally wrote it. Idempotent.
 */
export async function unregisterAllHooks(): Promise<HookCommand[]> {
  const all = [...HOOK_COMMANDS, ...LEGACY_HOOK_COMMANDS];
  for (const h of all) {
    await unregisterHook(h.event, h.command);
  }
  return all;
}

export interface HookRegistrationStatus extends HookCommand {
  registered: boolean;
}

/**
 * Snapshot of which claude-notify hooks are currently present in
 * `~/.claude/settings.json`. Reports the current (post-0.2) hook set only;
 * legacy hooks are intentionally excluded from status output.
 */
export async function getRegisteredHookStatus(): Promise<HookRegistrationStatus[]> {
  const out: HookRegistrationStatus[] = [];
  for (const h of HOOK_COMMANDS) {
    out.push({ ...h, registered: await isHookRegistered(h.event, h.command) });
  }
  return out;
}
