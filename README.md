# claude-notify-ding

Claude Code 触发 hook 时给钉钉推送一条**文本**提醒——只做提示，不做注入。

## 它能做什么

- Claude 一轮回答结束 → 钉钉收到一条带项目名 + 回复预览的提醒
- Claude 请求工具授权 → 钉钉收到一条「🔐 工具授权请求」提醒（你自己走到终端按 1 / 2 / Esc）
- Claude 长时间等输入 → 可选，默认关

消息格式是钉钉群机器人原生的 markdown 消息（关键词同时放在 `title` 和正文里以过安全校验），不带按钮、不开端口、不连外网隧道。

## 安装

需要 Node ≥ 18 和一个开了「自定义关键词」的钉钉群机器人。

```bash
npm install -g claude-notify-ding
claude-notify init
```

`init` 会问两件事：

- 钉钉机器人 webhook URL
- 关键词（须与机器人安全设置里的关键词完全一致）

然后向你的钉钉发一条「配置成功 ✅」测试消息；测试通过后才会写配置和注册 hook。webhook 不通就拒绝写入，避免留一份永远发不出的配置。

## 命令

```
claude-notify init        交互式配置 + 注册 hook
claude-notify status      查看配置与 hook 注册状态
claude-notify uninstall   撤销 hook 注册 + 删除配置（日志保留）
```

`hook on-stop` 和 `hook on-notification` 是 Claude Code 内部调用的子命令，不需要手动跑。

## 推送时机

所有推送都是 markdown，标题统一是 `【关键词】<项目名> 提醒`，正文是用 `>` 引起来的预览块：

| 触发                                     | 预览正文                                       |
| ---------------------------------------- | ---------------------------------------------- |
| Claude 一轮回复结束（Stop hook）         | 最后一条回复的预览                             |
| Claude 请求工具授权（Notification hook） | `🔐 工具授权请求` + 原始 hook 消息（含工具名） |
| Claude 长时间等输入（默认关闭）          | `⏳ ` + 原始 hook 消息                         |
| 其他未知 Notification                    | 原文透传                                       |

## 配置文件

位于 `~/.claude-notify/config.json`：

```json
{
  "schemaVersion": 3,
  "webhook": "https://oapi.dingtalk.com/robot/send?access_token=...",
  "keyword": "Claude",
  "preview": { "maxLength": 100, "includeCwd": true },
  "notifications": { "idleReminder": false },
  "logs": { "retentionDays": 7 }
}
```

- `preview.maxLength`：Stop 推送中回复预览的字符上限，超出截断加 `…`
- `notifications.idleReminder`：是否在 Claude 长闲置时也推送（默认关；Stop 已经为同一轮发过一次提醒）
- `logs.retentionDays`：事件日志保留天数，超过这个天数的 `YYYY-MM-DD.log` 自动删除；设为 `0` 或负数则永久保留

直接编辑这个文件即可生效，无需重启任何东西。

## 它会改你机器上的什么

- `~/.claude-notify/config.json`：配置本体
- `~/.claude-notify/logs/<YYYY-MM-DD>.log`：每天一份的事件日志（hook 触发、推送结果、失败原因）；默认保留 7 天，到期文件在下次 hook 触发时自动清理（每 24h 至多扫一次，见 `logs.retentionDays`）
- `~/.claude/settings.json`：注册两条 hook 命令到 `hooks.Stop` 和 `hooks.Notification`，已有的其他工具和顶层字段不动

`uninstall` 会撤销 hook 注册并删 config，**保留日志**。

## 卸载

```bash
claude-notify uninstall
npm uninstall -g claude-notify-ding
```
