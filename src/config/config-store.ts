import fs from 'fs-extra';
import { paths } from './paths.js';

/**
 * v3 = text-only schema. v1/v2 had `bridge`, `delay`, `actions` fields for
 * the now-removed remote-injection path; we silently drop them on read.
 */
export const CONFIG_SCHEMA_VERSION = 3;

export interface PreviewConfig {
  maxLength: number;
  includeCwd: boolean;
}

export interface NotificationsConfig {
  /**
   * Push when Claude's `Notification` hook fires with "waiting for your
   * input" — the long-idle reminder. Off by default because the user has
   * already been pinged by the Stop hook for the same session; opt in if
   * you want a re-ping for very stale prompts.
   */
  idleReminder: boolean;
}

export interface LogsConfig {
  /**
   * Auto-delete `~/.claude-notify/logs/YYYY-MM-DD.log` files older than this
   * many days. Cleanup runs at most once per 24h, piggybacking on hook
   * invocations — no separate daemon. `<= 0` keeps logs forever.
   */
  retentionDays: number;
}

export interface ClaudeNotifyConfig {
  schemaVersion: number;
  webhook: string;
  keyword: string;
  preview: PreviewConfig;
  notifications: NotificationsConfig;
  logs: LogsConfig;
}

/**
 * Input accepted by `saveConfig`. webhook + keyword are required;
 * everything else is optional and will be backfilled with defaults.
 */
export type SaveConfigInput = Partial<Omit<ClaudeNotifyConfig, 'schemaVersion'>> &
  Pick<ClaudeNotifyConfig, 'webhook' | 'keyword'>;

export function defaultNotificationsConfig(): NotificationsConfig {
  return { idleReminder: false };
}

export function defaultPreviewConfig(): PreviewConfig {
  return { maxLength: 100, includeCwd: true };
}

export function defaultLogsConfig(): LogsConfig {
  return { retentionDays: 7 };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function mergePreview(input: unknown): PreviewConfig {
  const def = defaultPreviewConfig();
  if (!isPlainObject(input)) return def;
  return {
    maxLength: typeof input.maxLength === 'number' ? input.maxLength : def.maxLength,
    includeCwd: typeof input.includeCwd === 'boolean' ? input.includeCwd : def.includeCwd,
  };
}

function mergeNotifications(input: unknown): NotificationsConfig {
  const def = defaultNotificationsConfig();
  if (!isPlainObject(input)) return def;
  return {
    idleReminder:
      typeof input.idleReminder === 'boolean' ? input.idleReminder : def.idleReminder,
  };
}

function mergeLogs(input: unknown): LogsConfig {
  const def = defaultLogsConfig();
  if (!isPlainObject(input)) return def;
  return {
    retentionDays:
      typeof input.retentionDays === 'number' && Number.isFinite(input.retentionDays)
        ? input.retentionDays
        : def.retentionDays,
  };
}

/**
 * Normalise a parsed JSON blob (or a partial input from a caller) into a fully
 * populated v3 config object. Legacy `bridge` / `delay` / `actions` fields from
 * v1/v2 configs are silently dropped — we no longer support remote injection.
 */
function normalize(raw: unknown): ClaudeNotifyConfig {
  const obj = isPlainObject(raw) ? raw : {};
  return {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    webhook: typeof obj.webhook === 'string' ? obj.webhook : '',
    keyword: typeof obj.keyword === 'string' ? obj.keyword : 'Claude',
    preview: mergePreview(obj.preview),
    notifications: mergeNotifications(obj.notifications),
    logs: mergeLogs(obj.logs),
  };
}

export async function loadConfig(): Promise<ClaudeNotifyConfig | null> {
  const file = paths.configFile();
  if (!(await fs.pathExists(file))) return null;
  const raw = (await fs.readJson(file)) as unknown;
  // In-memory migration only — reads must not produce writes.
  return normalize(raw);
}

export async function saveConfig(cfg: SaveConfigInput): Promise<void> {
  const merged = normalize(cfg);
  const file = paths.configFile();
  await fs.ensureDir(paths.root());
  await fs.writeJson(file, merged, { spaces: 2 });
}

export async function configExists(): Promise<boolean> {
  return fs.pathExists(paths.configFile());
}
