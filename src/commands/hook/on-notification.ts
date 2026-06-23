import { loadConfig, type ClaudeNotifyConfig } from '../../config/config-store.js';
import { buildMarkdownMessage } from '../../dingtalk/message-builder.js';
import { sendToWebhook } from '../../dingtalk/client.js';
import { logEvent, maybeCleanupOldLogs } from '../../util/logger.js';

/**
 * Claude Code's Notification hook fires in two situations we care about:
 *
 *   1. Pending tool approval — `message` looks like
 *      "Claude needs your permission to use Bash"
 *   2. Long idle — `message` looks like
 *      "Claude is waiting for your input"
 *
 * (Different Claude Code versions have slightly different wording, so we
 * match on `permission to use` and `waiting for your input` substrings.)
 *
 * Both produce plain text DingTalk messages — there is no remote
 * one-click-approve flow; the user walks over to the terminal and presses
 * 1 / 2 / Esc themselves.
 */

export interface NotificationHookPayload {
  session_id: string;
  transcript_path: string;
  cwd: string;
  message: string;
}

export async function runOnNotification(payload: NotificationHookPayload): Promise<number> {
  let retentionDays = 0;
  try {
    const config = await loadConfig();
    if (!config) return 0;
    retentionDays = config.logs.retentionDays;

    const kind = classifyNotification(payload.message);
    await logEvent('info', 'notification_received', {
      session_id: payload.session_id,
      message: payload.message,
      kind,
    }).catch(() => {});

    switch (kind) {
      case 'permission':
        await sendPermissionText(payload, config);
        break;
      case 'idle':
        if (config.notifications.idleReminder) {
          await sendIdleReminder(payload, config);
        } else {
          await logEvent('info', 'notification_idle_suppressed', {
            session_id: payload.session_id,
          }).catch(() => {});
        }
        break;
      case 'unknown':
        // Don't drop on the floor — log and fall through to a plain text
        // message so future Claude Code message wordings still notify.
        await sendUnknownNotification(payload, config);
        break;
    }
  } catch (err) {
    await logEvent('error', 'notification_hook_failed', {
      session_id: payload.session_id,
      message: err instanceof Error ? err.message : String(err),
    }).catch(() => {});
  }
  // Throttled cleanup — see on-stop.ts for the same call. Must never break
  // the hook contract, so errors are swallowed.
  await maybeCleanupOldLogs(retentionDays).catch(() => {});
  return 0;
}

export type NotificationKind = 'permission' | 'idle' | 'unknown';

export function classifyNotification(message: string): NotificationKind {
  const lower = message.toLowerCase();
  // Match permission asks across Claude Code wording variants:
  //   "Claude needs your permission"                 (current Claude Code)
  //   "Claude needs your permission to use Bash"     (older / longer form)
  //   "Claude is requesting permission to use Edit"  (some builds)
  if (
    lower.includes('needs your permission') ||
    lower.includes('requesting permission') ||
    lower.includes('permission to use')
  ) {
    return 'permission';
  }
  if (lower.includes('waiting for your input') || lower.includes('waiting for input')) {
    return 'idle';
  }
  return 'unknown';
}

async function sendPermissionText(
  payload: NotificationHookPayload,
  config: ClaudeNotifyConfig,
): Promise<void> {
  // Pass the hook's own message through — Claude Code already includes the
  // tool name in current wordings ("needs your permission to use Bash"),
  // and we no longer parse the transcript here.
  await sendToWebhook(
    config.webhook,
    buildMarkdownMessage({
      keyword: config.keyword,
      cwd: payload.cwd,
      preview: `🔐 工具授权请求\n${payload.message}`,
    }),
  );
  await logEvent('info', 'notification_permission_pushed', {
    session_id: payload.session_id,
  }).catch(() => {});
}

async function sendIdleReminder(
  payload: NotificationHookPayload,
  config: ClaudeNotifyConfig,
): Promise<void> {
  await sendToWebhook(
    config.webhook,
    buildMarkdownMessage({
      keyword: config.keyword,
      cwd: payload.cwd,
      preview: `⏳ ${payload.message}`,
    }),
  );
  await logEvent('info', 'notification_idle_pushed', {
    session_id: payload.session_id,
  }).catch(() => {});
}

async function sendUnknownNotification(
  payload: NotificationHookPayload,
  config: ClaudeNotifyConfig,
): Promise<void> {
  await sendToWebhook(
    config.webhook,
    buildMarkdownMessage({
      keyword: config.keyword,
      cwd: payload.cwd,
      preview: payload.message,
    }),
  );
  await logEvent('info', 'notification_unknown_pushed', {
    session_id: payload.session_id,
    message: payload.message,
  }).catch(() => {});
}

export async function readStdinPayload(): Promise<NotificationHookPayload> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  const empty: NotificationHookPayload = {
    session_id: '',
    transcript_path: '',
    cwd: process.cwd(),
    message: '',
  };
  if (!raw) return empty;
  let parsed: Partial<NotificationHookPayload>;
  try {
    parsed = JSON.parse(raw) as Partial<NotificationHookPayload>;
  } catch {
    return empty;
  }
  return {
    session_id: parsed.session_id ?? '',
    transcript_path: parsed.transcript_path ?? '',
    cwd: parsed.cwd ?? process.cwd(),
    message: typeof parsed.message === 'string' ? parsed.message : '',
  };
}
