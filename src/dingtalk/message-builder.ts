export interface MarkdownMessageInput {
  keyword: string;
  cwd: string;
  preview: string;
}

export interface DingTalkMarkdownMessage {
  msgtype: 'markdown';
  markdown: { title: string; text: string };
}

function basenameCrossPlatform(p: string): string {
  // Handle both / and \ separators regardless of host platform
  const normalized = p.replace(/\\/g, '/').replace(/\/+$/, '');
  const parts = normalized.split('/');
  return parts[parts.length - 1] || p;
}

/**
 * Build a DingTalk markdown message. The keyword is placed in BOTH `title`
 * and `text` because DingTalk's custom-keyword security check scans both
 * fields — putting it only in one risks silent rejection if the user's
 * robot is configured strictly.
 *
 * The preview body is wrapped in a `>` blockquote for readability; Claude's
 * replies often already contain markdown (lists, code fences), which the
 * DingTalk client renders inline.
 */
export function buildMarkdownMessage(input: MarkdownMessageInput): DingTalkMarkdownMessage {
  const project = basenameCrossPlatform(input.cwd);
  const preview = input.preview.trim() || '(无预览内容)';
  const title = `【${input.keyword}】${project} 提醒`;
  // Prefix every preview line with `> ` so multi-line replies stay inside
  // the same blockquote — a bare `>` line would terminate it.
  const quoted = preview
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n');
  const text = `### ${title}\n\n${quoted}`;
  return {
    msgtype: 'markdown',
    markdown: { title, text },
  };
}
