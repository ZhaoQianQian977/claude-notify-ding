import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs-extra';
import os from 'node:os';
import path from 'node:path';
import {
  loadConfig,
  saveConfig,
  configExists,
  defaultNotificationsConfig,
  defaultPreviewConfig,
  defaultLogsConfig,
  CONFIG_SCHEMA_VERSION,
} from '../../src/config/config-store.js';

let tmpHome: string;
const originalHome = os.homedir;

beforeEach(async () => {
  tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'cn-test-'));
  Object.defineProperty(os, 'homedir', { value: () => tmpHome, configurable: true });
});

afterEach(async () => {
  Object.defineProperty(os, 'homedir', { value: originalHome, configurable: true });
  await fs.remove(tmpHome);
});

const configFile = () => path.join(tmpHome, '.claude-notify', 'config.json');

describe('config-store (v3 schema, text-only)', () => {
  it('exposes schemaVersion = 3', () => {
    expect(CONFIG_SCHEMA_VERSION).toBe(3);
  });

  it('returns null when config missing', async () => {
    expect(await loadConfig()).toBeNull();
  });

  it('configExists reflects file presence', async () => {
    expect(await configExists()).toBe(false);
    await saveConfig({ webhook: 'https://example.com/x', keyword: 'Claude' });
    expect(await configExists()).toBe(true);
  });

  it('saveConfig writes a v3-shaped file (no bridge / delay)', async () => {
    await saveConfig({ webhook: 'https://example.com/x', keyword: 'Claude' });
    const raw = await fs.readJson(configFile());
    expect(raw.schemaVersion).toBe(CONFIG_SCHEMA_VERSION);
    expect(raw.preview).toEqual(defaultPreviewConfig());
    expect(raw.notifications).toEqual(defaultNotificationsConfig());
    expect(raw.logs).toEqual(defaultLogsConfig());
    expect(raw.bridge).toBeUndefined();
    expect(raw.delay).toBeUndefined();
  });

  it('round-trips a minimal config', async () => {
    await saveConfig({ webhook: 'https://example.com/x', keyword: 'Claude' });
    const loaded = await loadConfig();
    expect(loaded?.webhook).toBe('https://example.com/x');
    expect(loaded?.keyword).toBe('Claude');
    expect(loaded?.schemaVersion).toBe(CONFIG_SCHEMA_VERSION);
  });

  it('round-trips a fully-populated config', async () => {
    await saveConfig({
      webhook: 'https://example.com/x',
      keyword: 'CL',
      preview: { maxLength: 200, includeCwd: false },
      notifications: { idleReminder: true },
      logs: { retentionDays: 30 },
    });
    const loaded = await loadConfig();
    expect(loaded?.preview).toEqual({ maxLength: 200, includeCwd: false });
    expect(loaded?.notifications).toEqual({ idleReminder: true });
    expect(loaded?.logs).toEqual({ retentionDays: 30 });
  });

  it('defaults logs.retentionDays=7 when missing', async () => {
    await saveConfig({ webhook: 'https://example.com/x', keyword: 'Claude' });
    const loaded = await loadConfig();
    expect(loaded?.logs).toEqual(defaultLogsConfig());
    expect(loaded?.logs.retentionDays).toBe(7);
  });

  it('tolerates retentionDays = 0 (kept verbatim — means keep forever)', async () => {
    await fs.ensureDir(path.dirname(configFile()));
    await fs.writeJson(configFile(), {
      webhook: 'https://example.com/x',
      keyword: 'Claude',
      logs: { retentionDays: 0 },
    });
    const loaded = await loadConfig();
    expect(loaded?.logs.retentionDays).toBe(0);
  });

  it('drops legacy v1/v2 fields (bridge / delay / actions) on load', async () => {
    await fs.ensureDir(path.dirname(configFile()));
    await fs.writeJson(configFile(), {
      schemaVersion: 2,
      webhook: 'https://example.com/x',
      keyword: 'Claude',
      bridge: { enabled: true, port: 7788 },
      delay: { stopDebounceMs: 3000 },
      preview: { maxLength: 80, includeCwd: false },
    });
    const loaded = await loadConfig();
    expect(loaded?.schemaVersion).toBe(CONFIG_SCHEMA_VERSION);
    expect((loaded as any).bridge).toBeUndefined();
    expect((loaded as any).delay).toBeUndefined();
    // Still picks up legitimate v2 preview / notifications fields
    expect(loaded?.preview).toEqual({ maxLength: 80, includeCwd: false });

    // Reads MUST NOT cause writes — file on disk still has the legacy fields.
    const onDisk = await fs.readJson(configFile());
    expect(onDisk.bridge).toBeDefined();
    expect(onDisk.delay).toBeDefined();
  });

  it('upgrades on next save: load v2 → save → file has schemaVersion=3 and no legacy fields', async () => {
    await fs.ensureDir(path.dirname(configFile()));
    await fs.writeJson(configFile(), {
      schemaVersion: 2,
      webhook: 'https://example.com/x',
      keyword: 'Claude',
      bridge: { enabled: true, port: 7788 },
      delay: { stopDebounceMs: 3000 },
    });
    const loaded = await loadConfig();
    await saveConfig(loaded!);
    const onDisk = await fs.readJson(configFile());
    expect(onDisk.schemaVersion).toBe(CONFIG_SCHEMA_VERSION);
    expect(onDisk.bridge).toBeUndefined();
    expect(onDisk.delay).toBeUndefined();
  });

  it('migrates a legacy v1 file (no schemaVersion) in memory on load', async () => {
    await fs.ensureDir(path.dirname(configFile()));
    await fs.writeJson(configFile(), {
      webhook: 'https://example.com/x',
      keyword: 'Claude',
    });
    const loaded = await loadConfig();
    expect(loaded?.schemaVersion).toBe(CONFIG_SCHEMA_VERSION);
    expect(loaded?.preview).toEqual(defaultPreviewConfig());
    expect(loaded?.notifications).toEqual(defaultNotificationsConfig());

    // Reads MUST NOT cause writes.
    const onDisk = await fs.readJson(configFile());
    expect(onDisk.schemaVersion).toBeUndefined();
  });

  it('backfills missing nested fields with defaults', async () => {
    await fs.ensureDir(path.dirname(configFile()));
    await fs.writeJson(configFile(), {
      webhook: 'https://example.com/x',
      keyword: 'Claude',
      preview: { maxLength: 80 }, // partial — missing includeCwd
    });
    const loaded = await loadConfig();
    expect(loaded?.preview.maxLength).toBe(80);
    expect(loaded?.preview.includeCwd).toBe(defaultPreviewConfig().includeCwd);
    expect(loaded?.notifications).toEqual(defaultNotificationsConfig());
  });

  it('tolerates garbage values in known fields by falling back to defaults', async () => {
    await fs.ensureDir(path.dirname(configFile()));
    await fs.writeJson(configFile(), {
      webhook: 'https://example.com/x',
      keyword: 'Claude',
      preview: null,
      notifications: 'oops',
    });
    const loaded = await loadConfig();
    expect(loaded?.preview).toEqual(defaultPreviewConfig());
    expect(loaded?.notifications).toEqual(defaultNotificationsConfig());
  });

  it('defaults notifications.idleReminder=false (opt-in)', () => {
    expect(defaultNotificationsConfig().idleReminder).toBe(false);
  });
});
