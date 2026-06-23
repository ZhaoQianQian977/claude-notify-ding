import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs-extra';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { runOnStop, readStdinPayload } from '../../../src/commands/hook/on-stop.js';

const sendMock = vi.fn();
vi.mock('../../../src/dingtalk/client.js', () => ({
  sendToWebhook: (...args: unknown[]) => sendMock(...args),
  DingTalkError: class extends Error {},
}));

let tmpHome: string;
const originalHome = os.homedir;

beforeEach(async () => {
  tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'os-test-'));
  Object.defineProperty(os, 'homedir', { value: () => tmpHome, configurable: true });
  sendMock.mockReset();
  sendMock.mockResolvedValue(undefined);
});

afterEach(async () => {
  Object.defineProperty(os, 'homedir', { value: originalHome, configurable: true });
  await fs.remove(tmpHome);
});

async function writeConfig() {
  await fs.ensureDir(path.join(tmpHome, '.claude-notify'));
  await fs.writeJson(path.join(tmpHome, '.claude-notify', 'config.json'), {
    webhook: 'https://oapi.dingtalk.com/robot/send?access_token=X',
    keyword: 'Claude',
  });
}

async function writeTranscript(text = 'finished the task'): Promise<string> {
  const file = path.join(tmpHome, 'transcript.jsonl');
  await fs.writeFile(
    file,
    JSON.stringify({
      role: 'assistant',
      content: [{ type: 'text', text }],
    }) + '\n',
  );
  return file;
}

describe('runOnStop', () => {
  it('returns exit code 0 with no config (silent)', async () => {
    const code = await runOnStop({
      session_id: 'abc',
      transcript_path: '/nope',
      cwd: '/x/y',
    });
    expect(code).toBe(0);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it('sends a webhook on normal flow', async () => {
    await writeConfig();
    const tr = await writeTranscript();
    const code = await runOnStop({
      session_id: 'abc',
      transcript_path: tr,
      cwd: '/home/me/my-app',
    });
    expect(code).toBe(0);
    expect(sendMock).toHaveBeenCalledTimes(1);
    const [url, payload] = sendMock.mock.calls[0];
    expect(url).toContain('access_token=X');
    expect((payload as any).msgtype).toBe('markdown');
    expect((payload as any).markdown.title).toContain('my-app');
    expect((payload as any).markdown.text).toContain('my-app');
    expect((payload as any).markdown.text).toContain('finished the task');
  });

  it('still returns 0 when webhook fails', async () => {
    await writeConfig();
    const tr = await writeTranscript();
    sendMock.mockRejectedValue(new Error('boom'));
    const code = await runOnStop({
      session_id: 'abc',
      transcript_path: tr,
      cwd: '/x/y',
    });
    expect(code).toBe(0);
  });

  it('handles missing transcript gracefully', async () => {
    await writeConfig();
    const code = await runOnStop({
      session_id: 'abc',
      transcript_path: '/does/not/exist.jsonl',
      cwd: '/x/y',
    });
    expect(code).toBe(0);
    expect(sendMock).toHaveBeenCalled();
    const payload = sendMock.mock.calls[0][1];
    expect((payload as any).markdown.text).toContain('(无预览内容)');
  });

  it('honours preview.maxLength from config', async () => {
    await fs.ensureDir(path.join(tmpHome, '.claude-notify'));
    await fs.writeJson(path.join(tmpHome, '.claude-notify', 'config.json'), {
      webhook: 'https://oapi.dingtalk.com/robot/send?access_token=X',
      keyword: 'Claude',
      preview: { maxLength: 10, includeCwd: true },
    });
    const tr = await writeTranscript('a-very-long-assistant-reply-that-should-be-cut');
    await runOnStop({ session_id: 'sid', transcript_path: tr, cwd: '/x' });
    const payload = sendMock.mock.calls[0][1] as any;
    // truncate adds ellipsis when over limit
    expect(payload.markdown.text).toContain('…');
  });
});

describe('readStdinPayload', () => {
  let originalStdin: typeof process.stdin;

  beforeEach(() => {
    originalStdin = process.stdin;
  });

  afterEach(() => {
    Object.defineProperty(process, 'stdin', { value: originalStdin, configurable: true });
  });

  function injectStdin(body: string) {
    const fake = Readable.from([body]);
    Object.defineProperty(process, 'stdin', { value: fake, configurable: true });
  }

  it('parses a valid JSON payload', async () => {
    injectStdin(
      JSON.stringify({
        session_id: 'sid',
        transcript_path: '/t.jsonl',
        cwd: '/proj',
      }),
    );
    const p = await readStdinPayload();
    expect(p).toEqual({ session_id: 'sid', transcript_path: '/t.jsonl', cwd: '/proj' });
  });

  it('returns empty payload for malformed JSON', async () => {
    injectStdin('not json at all');
    const p = await readStdinPayload();
    expect(p.session_id).toBe('');
    expect(p.transcript_path).toBe('');
    expect(typeof p.cwd).toBe('string');
  });

  it('returns empty payload on empty stdin', async () => {
    injectStdin('');
    const p = await readStdinPayload();
    expect(p.session_id).toBe('');
    expect(p.transcript_path).toBe('');
  });

  it('fills missing fields with defaults', async () => {
    injectStdin(JSON.stringify({ session_id: 'abc' }));
    const p = await readStdinPayload();
    expect(p.session_id).toBe('abc');
    expect(p.transcript_path).toBe('');
    expect(typeof p.cwd).toBe('string');
  });
});
