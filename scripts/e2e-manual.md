# 手动验证清单（0.0.1，text-only）

执行前需要：一个钉钉群机器人，关键词设为 `Claude`。

## 1. 全量回归

```bash
npm test
npm run typecheck
npm run build
```

期望：所有测试 PASS，typecheck 无错。

## 2. 本地 link 安装

```bash
npm link
which claude-notify   # 应指向 link 后的路径
claude-notify --version
```

期望：版本号 `0.0.1`。

## 3. init 流程

```bash
claude-notify init
```

- 输入真实的 webhook URL 和关键词 `Claude`
- 期望：钉钉收到「【Claude】claude-notify 配置成功 ✅」
- `~/.claude-notify/config.json` 已生成，`schemaVersion: 3`，**无** `bridge` / `delay` 字段
- `~/.claude/settings.json` 的 `hooks.Stop` 和 `hooks.Notification` 都包含对应的 `claude-notify hook on-*` 命令
- 旧 `hooks.SessionStart` / `hooks.UserPromptSubmit` 如有，**应已被自动清掉**

## 4. init 错误路径

- 重新跑一次 init，关键词改成 `WrongWord`
- 期望：测试消息被钉钉拒绝（errcode 310000），CLI 报错且**不**覆盖原配置

## 5. status

```bash
claude-notify status
```

期望：

- ✓ 配置文件存在
- 关键词、脱敏 webhook
- `Stop` 和 `Notification` 都显示 `✓ 已注册`

## 6. 真实 Claude Code 触发——Stop

- 在任意项目里跑 `claude` 进入 Claude Code
- 发一条简单消息（如「说 hi」），等它回完停下来
- 期望：钉钉收到「【Claude】<项目名> 提醒\n\nhi」类似消息（预览来自 Claude 最后回复）

## 7. 真实 Claude Code 触发——Notification（工具授权）

- 在 Claude 里让它跑一个需要授权的工具（如 `Bash` 跑没批准过的命令）
- 期望：钉钉收到「【Claude】<项目名> 提醒\n\n🔐 工具授权请求\nClaude needs your permission to use Bash」类似的纯文本提示
- **没有按钮**，需要你走到终端按 1 / 2 / Esc

## 8. transcript 缺失容错

- 在 `~/.claude-notify/config.json` 设置一个无效 webhook（如 access_token=BAD）
- 在 Claude Code 中再触发一次 stop
- 期望：Claude 端无任何报错或阻塞；`~/.claude-notify/logs/<today>.log` 含 `stop_hook_failed` 一行

## 9. uninstall

```bash
claude-notify uninstall
```

- 期望：config.json 删除，`settings.json` 的 `Stop` 和 `Notification` hook 被移除；旧的 `SessionStart` / `UserPromptSubmit`（若有）也会一并被清；其他顶层字段保留
- `~/.claude-notify/logs/` 保留

## 10. 升级路径模拟（从 0.1.x bridge 模式升上来）

```bash
# 手工把 settings.json 改成 0.1.x 的 4-hook 形态，并往 config.json 里加 bridge/delay 块
# 然后跑：
claude-notify init
```

期望：

- 4 个旧 hook 中只剩 `Stop` + `Notification`，`SessionStart` / `UserPromptSubmit` 自动清掉
- config.json 重写为 v3，`bridge` / `delay` 字段消失

## 11. 清理

```bash
npm unlink -g claude-notify-ding
```
