import os from 'node:os';
import path from 'node:path';

export const paths = {
  root: () => path.join(os.homedir(), '.claude-notify'),
  configFile: () => path.join(os.homedir(), '.claude-notify', 'config.json'),
  logsDir: () => path.join(os.homedir(), '.claude-notify', 'logs'),
  claudeSettingsFile: () => path.join(os.homedir(), '.claude', 'settings.json'),
};
