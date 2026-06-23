import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs-extra';
import os from 'node:os';
import path from 'node:path';
import { extractLastAssistantText } from '../../src/transcript/parser.js';

let tmpDir: string;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'tp-test-'));
});

afterEach(async () => {
  await fs.remove(tmpDir);
});

async function writeTranscript(lines: object[]): Promise<string> {
  const file = path.join(tmpDir, 'transcript.jsonl');
  await fs.writeFile(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  return file;
}

describe('extractLastAssistantText', () => {
  it('returns empty when file missing', async () => {
    expect(await extractLastAssistantText('/nope/missing.jsonl', 100)).toBe('');
  });

  it('returns empty when file has no assistant messages', async () => {
    const file = await writeTranscript([
      { role: 'user', content: [{ type: 'text', text: 'hi' }] },
    ]);
    expect(await extractLastAssistantText(file, 100)).toBe('');
  });

  it('returns last assistant text content', async () => {
    const file = await writeTranscript([
      { role: 'user', content: [{ type: 'text', text: 'q1' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'a1' }] },
      { role: 'user', content: [{ type: 'text', text: 'q2' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'final answer' }] },
    ]);
    expect(await extractLastAssistantText(file, 100)).toBe('final answer');
  });

  it('joins multiple text blocks with newline', async () => {
    const file = await writeTranscript([
      {
        role: 'assistant',
        content: [
          { type: 'text', text: 'part1' },
          { type: 'tool_use', id: 'x', name: 'Bash', input: {} },
          { type: 'text', text: 'part2' },
        ],
      },
    ]);
    expect(await extractLastAssistantText(file, 100)).toBe('part1\npart2');
  });

  it('truncates to maxLength with ellipsis', async () => {
    const long = 'x'.repeat(200);
    const file = await writeTranscript([
      { role: 'assistant', content: [{ type: 'text', text: long }] },
    ]);
    const out = await extractLastAssistantText(file, 100);
    expect(out.length).toBe(101); // 100 chars + ellipsis
    expect(out.endsWith('…')).toBe(true);
  });

  it('returns empty when maxLength is 0', async () => {
    const file = await writeTranscript([
      { role: 'assistant', content: [{ type: 'text', text: 'hello' }] },
    ]);
    expect(await extractLastAssistantText(file, 0)).toBe('');
  });

  it('returns empty when maxLength is negative', async () => {
    const file = await writeTranscript([
      { role: 'assistant', content: [{ type: 'text', text: 'hello' }] },
    ]);
    expect(await extractLastAssistantText(file, -5)).toBe('');
  });

  it('does not split a UTF-16 surrogate pair at the boundary', async () => {
    // 🎉 is U+1F389, 2 UTF-16 code units.
    // Build a string where the cut would fall between the two halves.
    const text = 'x'.repeat(99) + '🎉' + 'y'.repeat(50);
    const file = await writeTranscript([
      { role: 'assistant', content: [{ type: 'text', text }] },
    ]);
    const out = await extractLastAssistantText(file, 100);
    // Output should NOT end with a lone surrogate. It should end with '…' and
    // be 99 chars + '…' (the emoji's high surrogate was dropped).
    expect(out.endsWith('…')).toBe(true);
    // Confirm no unpaired surrogate at the end (the char before '…' should NOT be a high surrogate)
    const beforeEllipsis = out.slice(0, -1);
    expect(/[\uD800-\uDBFF]$/.test(beforeEllipsis)).toBe(false);
    expect(out.length).toBe(100); // 99 'x's + '…'
  });

  it('skips malformed JSON lines', async () => {
    const file = path.join(tmpDir, 'bad.jsonl');
    await fs.writeFile(
      file,
      [
        'not json',
        JSON.stringify({ role: 'assistant', content: [{ type: 'text', text: 'good' }] }),
        '',
      ].join('\n'),
    );
    expect(await extractLastAssistantText(file, 100)).toBe('good');
  });

  it('handles string content (legacy shape)', async () => {
    const file = await writeTranscript([
      { role: 'assistant', content: 'plain string answer' },
    ]);
    expect(await extractLastAssistantText(file, 100)).toBe('plain string answer');
  });
});
