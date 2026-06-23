import { loadConfig } from '../config/config-store.js';
import {
  getRegisteredHookStatus,
  type HookRegistrationStatus,
} from '../config/hooks.js';

export interface StatusInfo {
  configured: boolean;
  keyword?: string;
  webhookMasked?: string;
  hooks: HookRegistrationStatus[];
}

function maskWebhook(url: string): string {
  return url.replace(/access_token=([^&]+)/, (_m, t) => {
    const last = t.slice(-1);
    return `access_token=${'*'.repeat(Math.max(t.length - 1, 1))}${last}`;
  });
}

export async function collectStatus(): Promise<StatusInfo> {
  const config = await loadConfig();
  const hooks = await getRegisteredHookStatus();

  if (!config) {
    return { configured: false, hooks };
  }

  return {
    configured: true,
    keyword: config.keyword,
    webhookMasked: maskWebhook(config.webhook),
    hooks,
  };
}

export function renderStatus(s: StatusInfo): string {
  const lines: string[] = [];
  lines.push(`配置文件: ${s.configured ? '✓ 已存在' : '✗ 未配置 (运行 claude-notify init)'}`);
  if (s.configured) {
    lines.push(`关键词:   ${s.keyword}`);
    lines.push(`Webhook:  ${s.webhookMasked}`);
  }

  lines.push('');
  lines.push('Hooks:');
  for (const h of s.hooks) {
    const mark = h.registered ? '✓' : '✗';
    lines.push(`  ${mark} ${h.event.padEnd(18)} ${h.command}`);
  }

  return lines.join('\n');
}
