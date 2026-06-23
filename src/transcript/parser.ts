import fs from 'fs-extra';

/**
 * Claude Code's transcript jsonl wraps each assistant turn as:
 *
 *   { "type": "assistant", "message": { "role": "assistant", "content": [...] }, ... }
 *
 * Older Anthropic SDK transcript dumps put role at the top level:
 *
 *   { "role": "assistant", "content": [...] }
 *
 * We accept both. The shape we hand back to callers is the same: an array of
 * content blocks.
 */
export interface TextBlock {
  type: 'text';
  text: string;
}

export interface ToolUseBlock {
  type: 'tool_use';
  name: string;
  input?: Record<string, unknown>;
}

export interface ThinkingBlock {
  type: 'thinking';
  thinking?: string;
}

export type ContentBlock =
  | TextBlock
  | ToolUseBlock
  | ThinkingBlock
  | { type: string; [k: string]: unknown };

export interface AssistantTurn {
  content: ContentBlock[];
  /** Raw timestamp string if the entry carried one, else null. */
  timestamp: string | null;
}

interface ClaudeCodeEntry {
  type?: string;
  message?: {
    role?: string;
    content?: ContentBlock[] | string;
  };
  timestamp?: string;
  // Legacy flat shape:
  role?: string;
  content?: ContentBlock[] | string;
}

function normaliseContent(c: unknown): ContentBlock[] {
  if (Array.isArray(c)) return c as ContentBlock[];
  if (typeof c === 'string') return [{ type: 'text', text: c }];
  return [];
}

function extractTurn(obj: ClaudeCodeEntry): AssistantTurn | null {
  // Claude Code (current) shape
  if (obj.type === 'assistant' && obj.message?.role === 'assistant') {
    return {
      content: normaliseContent(obj.message.content),
      timestamp: typeof obj.timestamp === 'string' ? obj.timestamp : null,
    };
  }
  // Legacy SDK dump shape
  if (obj.role === 'assistant') {
    return {
      content: normaliseContent(obj.content),
      timestamp: typeof obj.timestamp === 'string' ? obj.timestamp : null,
    };
  }
  return null;
}

/**
 * Stream-read `path` and return the last assistant turn. Returns null when
 * no assistant turn is present (empty transcript, only user messages, etc.).
 *
 * `lastN` (default 1) lets callers pull a small recent window when context
 * matters — e.g. state detection wants to know whether the most recent
 * assistant turn ended with a tool_use that has no matching tool_result yet.
 */
export async function loadLastAssistantTurn(path: string): Promise<AssistantTurn | null> {
  if (!(await fs.pathExists(path))) return null;
  const raw = await fs.readFile(path, 'utf8');
  const lines = raw.split(/\r?\n/);
  let last: AssistantTurn | null = null;
  for (const line of lines) {
    if (!line.trim()) continue;
    let obj: ClaudeCodeEntry;
    try {
      obj = JSON.parse(line) as ClaudeCodeEntry;
    } catch {
      continue;
    }
    const t = extractTurn(obj);
    if (t) last = t;
  }
  return last;
}

/**
 * All entries in the transcript, parsed. Used by state-detector to walk both
 * `assistant` (tool_use) and `user` (tool_result) entries to decide whether
 * the latest tool call is still pending approval.
 */
export interface TranscriptEntry {
  type: string;
  message: { role: string; content: ContentBlock[] } | null;
  timestamp: string | null;
}

export async function loadAllEntries(path: string): Promise<TranscriptEntry[]> {
  if (!(await fs.pathExists(path))) return [];
  const raw = await fs.readFile(path, 'utf8');
  const out: TranscriptEntry[] = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let obj: ClaudeCodeEntry;
    try {
      obj = JSON.parse(line) as ClaudeCodeEntry;
    } catch {
      continue;
    }
    let role: string | undefined;
    let content: ContentBlock[] | undefined;
    if (obj.message && (obj.type === 'assistant' || obj.type === 'user')) {
      role = obj.message.role;
      content = normaliseContent(obj.message.content);
    } else if (obj.role === 'assistant' || obj.role === 'user') {
      role = obj.role;
      content = normaliseContent(obj.content);
    }
    out.push({
      type: typeof obj.type === 'string' ? obj.type : (role ?? 'unknown'),
      message: role && content ? { role, content } : null,
      timestamp: typeof obj.timestamp === 'string' ? obj.timestamp : null,
    });
  }
  return out;
}

function truncateWithEllipsis(text: string, maxLength: number): string {
  if (maxLength <= 0) return '';
  if (text.length <= maxLength) return text;
  let cut = text.slice(0, maxLength);
  if (/[\uD800-\uDBFF]$/.test(cut)) cut = cut.slice(0, -1);
  return cut + '…';
}

/**
 * Return the joined text of all `text` blocks in the last assistant turn,
 * truncated. Tool use blocks are summarised in a separate state-detector
 * function — this one stays focused on "what did Claude say".
 */
export async function extractLastAssistantText(
  transcriptPath: string,
  maxLength: number,
): Promise<string> {
  const turn = await loadLastAssistantTurn(transcriptPath);
  if (!turn) return '';
  const text = turn.content
    .filter((b): b is TextBlock => b.type === 'text' && typeof (b as TextBlock).text === 'string')
    .map((b) => b.text)
    .join('\n');
  return truncateWithEllipsis(text, maxLength);
}
