import { Command } from 'commander';
import { promptInit, runInit } from './commands/init.js';
import { collectStatus, renderStatus } from './commands/status.js';
import { runUninstall } from './commands/uninstall.js';
import { runOnStop, readStdinPayload } from './commands/hook/on-stop.js';
import {
  runOnNotification,
  readStdinPayload as readNotificationPayload,
} from './commands/hook/on-notification.js';

export async function main(argv: string[]): Promise<number> {
  const program = new Command();
  program
    .name('claude-notify')
    .description('Claude Code 触发 hook 时推送钉钉文本提醒')
    .version('0.0.1');

  program
    .command('init')
    .description('交互式配置 webhook 和关键词')
    .action(async () => {
      try {
        const answers = await promptInit();
        const result = await runInit(answers);
        if (!result.ok) {
          console.error(`✗ 测试消息发送失败：${result.error}`);
          console.error('   请检查 webhook URL 和关键词是否正确，未写入配置。');
          process.exit(1);
        }
        console.log('✅ 配置成功，已注册 Stop / Notification hook。');
        console.log('   下次 Claude Code 停下或请求工具授权时，你的钉钉会收到提醒。');
      } catch (err) {
        console.error(`init 失败：${err instanceof Error ? err.message : String(err)}`);
        process.exit(1);
      }
    });

  program
    .command('status')
    .description('显示当前配置与 hook 注册情况')
    .action(async () => {
      const s = await collectStatus();
      console.log(renderStatus(s));
    });

  program
    .command('uninstall')
    .description('撤销 hook 注册并删除配置（保留日志）')
    .action(async () => {
      await runUninstall();
      console.log('✅ 已卸载。日志保留在 ~/.claude-notify/logs/');
    });

  const hook = program.command('hook').description('内部命令，被 Claude Code hook 调用');
  hook
    .command('on-stop')
    .description('Stop hook 入口（从 stdin 读 payload）')
    .action(async () => {
      const payload = await readStdinPayload();
      const code = await runOnStop(payload);
      process.exit(code);
    });
  hook
    .command('on-notification')
    .description('Notification hook 入口（工具授权 / 长闲置提醒）')
    .action(async () => {
      const payload = await readNotificationPayload();
      const code = await runOnNotification(payload);
      process.exit(code);
    });

  await program.parseAsync(argv);
  return 0;
}
