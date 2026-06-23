import fs from 'fs-extra';
import { paths } from '../config/paths.js';
import { unregisterAllHooks } from '../config/hooks.js';

/**
 * Tear down the claude-notify installation:
 *   1. Unregister every hook claude-notify could have written to
 *      ~/.claude/settings.json (current + legacy bridge-era ones)
 *   2. Delete config.json
 *   3. Keep logs/ for forensics
 */
export async function runUninstall(): Promise<void> {
  // 1. Unregister every hook we could have written.
  await unregisterAllHooks();

  // 2. Remove config.
  if (await fs.pathExists(paths.configFile())) {
    await fs.remove(paths.configFile());
  }
  // logs/ deliberately preserved.
}
