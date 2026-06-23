import prompts from 'prompts';
import { saveConfig } from '../config/config-store.js';
import { registerAllHooks } from '../config/hooks.js';
import { sendToWebhook } from '../dingtalk/client.js';
import { buildMarkdownMessage } from '../dingtalk/message-builder.js';

export interface InitAnswers {
  webhook: string;
  keyword: string;
}

export interface InitResult {
  ok: boolean;
  error?: string;
}

export async function runInit(answers: InitAnswers): Promise<InitResult> {
  // 1. Send a test message FIRST so we don't write config for a broken webhook
  try {
    await sendToWebhook(
      answers.webhook,
      buildMarkdownMessage({
        keyword: answers.keyword,
        cwd: 'claude-notify',
        preview: 'claude-notify 配置成功 ✅',
      }),
    );
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }

  // 2. Persist config (v3 — text-only schema, no bridge knobs)
  await saveConfig({
    webhook: answers.webhook,
    keyword: answers.keyword,
  });

  // 3. Register hooks — always Stop + Notification, and wipe any legacy
  // bridge-era hooks that might still be in settings.json from a pre-0.2
  // install. See config/hooks.ts.
  await registerAllHooks();

  return { ok: true };
}

export async function promptInit(): Promise<InitAnswers> {
  const answers = await prompts(
    [
      {
        type: 'text',
        name: 'webhook',
        message: '钉钉机器人 webhook URL:',
        validate: (v: string) =>
          v.startsWith('https://oapi.dingtalk.com/robot/send') ||
          '需以 https://oapi.dingtalk.com/robot/send 开头',
      },
      {
        type: 'text',
        name: 'keyword',
        message: '关键词 (须与机器人安全设置一致):',
        initial: 'Claude',
      },
    ],
    {
      onCancel: () => {
        throw new Error('init cancelled by user');
      },
    },
  );
  return answers as InitAnswers;
}
