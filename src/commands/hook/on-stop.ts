import { loadConfig, type ClaudeNotifyConfig } from '../../config/config-store.js';
import { buildMarkdownMessage } from '../../dingtalk/message-builder.js';
import { sendToWebhook } from '../../dingtalk/client.js';
import { detectStopState } from '../../transcript/state-detector.js';
import { logEvent, maybeCleanupOldLogs } from '../../util/logger.js';

export interface StopHookPayload {
  session_id: string;
  transcript_path: string;
  cwd: string;
}

const DEFAULT_PREVIEW_MAX = 100;

/**
 * Stop hook entry.
 *
 * Stop fires only when the assistant turn is fully complete — by then every
 * tool_use has its matching tool_result. We push a plain text reminder with
 * the tail of Claude's last reply so the user knows the turn finished.
 *
 * Tool-approval and idle-waiting notifications are owned by the Notification
 * hook (`on-notification.ts`) instead.
 */
export async function runOnStop(payload: StopHookPayload): Promise<number> {
  let retentionDays = 0;
  try {
    const config = await loadConfig();
    if (!config) return 0;
    retentionDays = config.logs.retentionDays;

    const maxLen = config.preview?.maxLength ?? DEFAULT_PREVIEW_MAX;
    const state = await detectStopState(payload.transcript_path, {
      maxPreviewLength: maxLen,
    });

    await sendText(payload, state.preview, config);
  } catch (err) {
    await logEvent('error', 'stop_hook_failed', {
      session_id: payload.session_id,
      message: err instanceof Error ? err.message : String(err),
    }).catch(() => {});
  }
  // Throttled — at most once per 24h per install. Awaited so failures
  // surface in the same log, but errors are swallowed: cleanup must never
  // break the hook contract.
  await maybeCleanupOldLogs(retentionDays).catch(() => {});
  return 0;
}

async function sendText(
  payload: StopHookPayload,
  preview: string,
  config: ClaudeNotifyConfig,
): Promise<void> {
  const msg = buildMarkdownMessage({
    keyword: config.keyword,
    cwd: payload.cwd,
    preview,
  });
  await sendToWebhook(config.webhook, msg);
  await logEvent('info', 'stop_notified', {
    session_id: payload.session_id,
    cwd: payload.cwd,
    mode: 'markdown',
  }).catch(() => {});
}

export async function readStdinPayload(): Promise<StopHookPayload> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  const empty: StopHookPayload = {
    session_id: '',
    transcript_path: '',
    cwd: process.cwd(),
  };
  if (!raw) return empty;
  let parsed: Partial<StopHookPayload>;
  try {
    parsed = JSON.parse(raw) as Partial<StopHookPayload>;
  } catch {
    return empty;
  }
  return {
    session_id: parsed.session_id ?? '',
    transcript_path: parsed.transcript_path ?? '',
    cwd: parsed.cwd ?? process.cwd(),
  };
}
