export class DingTalkError extends Error {
  constructor(message: string, public readonly code?: number) {
    super(message);
    this.name = 'DingTalkError';
  }
}

export async function sendToWebhook(url: string, payload: object): Promise<void> {
  // Node 18+ ships a stable global `fetch` — no undici dep needed.
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new DingTalkError(`HTTP ${res.status} from DingTalk webhook`);
  }
  const data = (await res.json()) as { errcode?: number; errmsg?: string };
  if (data.errcode && data.errcode !== 0) {
    throw new DingTalkError(
      `DingTalk error ${data.errcode}: ${data.errmsg ?? 'unknown'}`,
      data.errcode,
    );
  }
}
