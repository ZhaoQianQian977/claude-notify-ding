import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as os from 'node:os';
import path from 'node:path';

vi.mock('node:os', async () => {
  const actual = await vi.importActual<typeof import('node:os')>('node:os');
  const homedir = vi.fn(() => '/fake/home');
  return { ...actual, homedir, default: { ...actual, homedir } };
});

import { paths } from '../../src/config/paths.js';

describe('paths', () => {
  beforeEach(() => {
    vi.mocked(os.homedir).mockReturnValue('/fake/home');
  });

  it('exposes claude-notify root', () => {
    expect(paths.root()).toBe(path.join('/fake/home', '.claude-notify'));
  });

  it('exposes config file path', () => {
    expect(paths.configFile()).toBe(path.join('/fake/home', '.claude-notify', 'config.json'));
  });

  it('exposes logs dir', () => {
    expect(paths.logsDir()).toBe(path.join('/fake/home', '.claude-notify', 'logs'));
  });

  it('exposes claude settings file', () => {
    expect(paths.claudeSettingsFile()).toBe(path.join('/fake/home', '.claude', 'settings.json'));
  });
});
