// OpenAI-compatible chat client for the house LLM gateway: stream false, a named model, a hard timeout, tool calls.
// `fetch` is injected so tests run without a network.

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
}

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export interface ToolSpec {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export interface LlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutS: number;
  maxTokens: number;
}

export type Chat = (messages: ChatMessage[], tools: ToolSpec[]) => Promise<ChatMessage>;

export function gatewayChat(cfg: LlmConfig, fetchFn: typeof fetch = fetch): Chat {
  return async (messages, tools) => {
    const res = await fetchFn(`${cfg.baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({ model: cfg.model, stream: false, temperature: 0, max_tokens: cfg.maxTokens, messages, tools }),
      signal: AbortSignal.timeout(cfg.timeoutS * 1000),
    });
    if (!res.ok) throw new Error(`llm_http_${res.status}`);
    const body = (await res.json()) as { choices?: { message?: ChatMessage }[] };
    const msg = body.choices?.[0]?.message;
    if (!msg) throw new Error("llm_empty");
    return msg;
  };
}
