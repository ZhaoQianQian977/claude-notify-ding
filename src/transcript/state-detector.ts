import {
  loadAllEntries,
  type TranscriptEntry,
  type ContentBlock,
} from './parser.js';

/**
 * Classification of *what Claude is doing* at the moment the **Stop** hook
 * fires.
 *
 * Stop fires only when the assistant turn is fully complete — every emitted
 * tool_use already has its matching tool_result. Pending tool approvals are
 * never visible from Stop (they go through the Notification hook instead),
 * so Stop's state space collapses to a single bucket. We keep the StopState
 * union (instead of returning a bare preview string) so future
 * sub-classifications stay structurally compatible.
 */
export type StopState = {
  kind: 'awaiting_input';
  /** Last assistant text, already truncated to `maxPreviewLength`. */
  preview: string;
};

export interface DetectStopStateOptions {
  /** Hard cap on returned preview text length. */
  maxPreviewLength?: number;
}

const DEFAULT_PREVIEW_MAX = 100;

/**
 * Extract the text of the last assistant turn for inclusion in the push.
 * Returns `awaiting_input` with empty preview when the transcript is empty
 * or unreadable — never throws.
 */
export async function detectStopState(
  transcriptPath: string,
  opts: DetectStopStateOptions = {},
): Promise<StopState> {
  const maxLen = opts.maxPreviewLength ?? DEFAULT_PREVIEW_MAX;
  const entries = await loadAllEntries(transcriptPath);
  if (entries.length === 0) return { kind: 'awaiting_input', preview: '' };

  const lastAssistantIdx = findLastAssistantIndex(entries);
  if (lastAssistantIdx === -1) return { kind: 'awaiting_input', preview: '' };

  const blocks = entries[lastAssistantIdx]!.message!.content;
  return {
    kind: 'awaiting_input',
    preview: truncate(extractText(blocks), maxLen),
  };
}

function findLastAssistantIndex(entries: TranscriptEntry[]): number {
  for (let i = entries.length - 1; i >= 0; i--) {
    if (entries[i]!.message?.role === 'assistant') return i;
  }
  return -1;
}

function extractText(blocks: ContentBlock[]): string {
  return blocks
    .filter((b): b is { type: 'text'; text: string } =>
      b.type === 'text' && typeof (b as any).text === 'string',
    )
    .map((b) => b.text)
    .join('\n')
    .trim();
}

function truncate(s: string, max: number): string {
  if (max <= 0) return '';
  if (s.length <= max) return s;
  let cut = s.slice(0, max);
  if (/[\uD800-\uDBFF]$/.test(cut)) cut = cut.slice(0, -1);
  return cut + '…';
}
