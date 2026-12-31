// Telegram through a Fly connector. The bot's token stays in the connector; this code only knows the gateway address.
// https://core.telegram.org/bots/api
export function telegram(base, get = fetch) {
  return async (method, body = {}) => {
    const file = Object.values(body).some(Buffer.isBuffer);
    const form = new FormData();
    if (file) for (const [k, v] of Object.entries(body)) form.append(k, Buffer.isBuffer(v) ? new Blob([v], { type: 'image/jpeg' }) : String(v), ...(Buffer.isBuffer(v) ? ['photo.jpg'] : []));
    const r = await get(`${base.replace(/\/$/, '')}/${method}`, {
      method: 'POST', signal: AbortSignal.timeout(15_000),
      ...(file ? { body: form } : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
    });
    const data = await r.json().catch(() => null);
    if (!r.ok || !data?.ok) throw Object.assign(new Error(`telegram ${method}: ${r.status} ${String(data?.description ?? '').slice(0, 120)}`), { status: r.status });
    return data.result;
  };
}
