import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { sendToWebhook, DingTalkError } from '../../src/dingtalk/client.js';

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('sendToWebhook', () => {
  it('POSTs JSON to the webhook URL', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ errcode: 0, errmsg: 'ok' }),
    });
    await sendToWebhook('https://oapi.dingtalk.com/robot/send?access_token=X', {
      msgtype: 'text',
      text: { content: 'hi' },
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://oapi.dingtalk.com/robot/send?access_token=X',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ msgtype: 'text', text: { content: 'hi' } }),
      }),
    );
  });

  it('throws DingTalkError on non-zero errcode', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ errcode: 310000, errmsg: 'keywords not in content' }),
    });
    await expect(
      sendToWebhook('https://x', { msgtype: 'text', text: { content: 'hi' } }),
    ).rejects.toBeInstanceOf(DingTalkError);
  });

  it('throws DingTalkError on HTTP non-2xx', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({}),
    });
    await expect(
      sendToWebhook('https://x', { msgtype: 'text', text: { content: 'hi' } }),
    ).rejects.toBeInstanceOf(DingTalkError);
  });

  it('includes errmsg in error message', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ errcode: 310000, errmsg: 'keywords not in content' }),
    });
    await expect(
      sendToWebhook('https://x', { msgtype: 'text', text: { content: 'hi' } }),
    ).rejects.toThrow('keywords not in content');
  });
});
