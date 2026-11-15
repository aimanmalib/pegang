// Minimal recording JSON-RPC client for the read-only spike.
// Every request/response pair is kept so the run can be replayed offline as a fixture.
// Policy (house rule D11): a 403 stops the run for that host. A 429 is honoured with a
// bounded back-off (Retry-After, else 10 s, at most `max429` times) and then stops the run.

export function createRecorder(url, { minIntervalMs = 400, max429 = 3 } = {}) {
  const calls = [];
  let last = 0;
  let id = 0;
  let throttled = 0;

  async function request(method, params = []) {
    const wait = last + minIntervalMs - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
    });
    if (res.status === 429 && throttled < max429) {
      throttled += 1;
      const after = Number(res.headers.get('retry-after')) || 10;
      await new Promise((r) => setTimeout(r, after * 1000));
      return request(method, params);
    }
    if (res.status === 403 || res.status === 429) {
      throw new Error(`stop: ${url} answered HTTP ${res.status} on ${method} after ${calls.length} calls`);
    }
    if (!res.ok) throw new Error(`${method}: HTTP ${res.status}`);
    const body = await res.json();
    const entry = { method, params };
    if (body.error) entry.error = { code: body.error.code, message: body.error.message };
    else entry.result = body.result;
    calls.push(entry);
    return entry;
  }

  /** eth_call that reports a revert or an empty answer as `null` instead of throwing. */
  async function call(to, data, block) {
    const e = await request('eth_call', [{ to, data }, block]);
    if (e.error || !e.result || e.result === '0x') return null;
    return e.result;
  }

  return { request, call, calls, url, throttled: () => throttled };
}

export const hex = (n) => `0x${BigInt(n).toString(16)}`;
