/**
 * Shared XML <tool_call> Fallback Parser & Sanitizer.
 *
 * Open-weight models (like Qwen3-235B on Scaleway) occasionally emit
 * `<tool_call>{"name":"...","arguments":{...}}</tool_call>` inside `msg.content`
 * instead of populating OpenAI's native `msg.tool_calls` array.
 * Used across BOTH `blanc-agent.ts` and `agent-runtime.ts` so raw tool XML can
 * NEVER leak into any user-facing chat or specialist digest.
 */

export interface ParsedXmlToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

export function parseInlineXmlToolCalls(rawContent: string): ParsedXmlToolCall[] {
  if (!rawContent || !/<(?:tool_call|function_call)\b/i.test(rawContent)) return []
  const calls: ParsedXmlToolCall[] = []
  const regex = /<(?:tool_call|function_call)\b[^>]*>([\s\S]*?)<\/(?:tool_call|function_call)>/gi
  let match: RegExpExecArray | null
  let idx = 0
  while ((match = regex.exec(rawContent)) !== null) {
    const body = (match[1] || '').trim()
    if (!body) continue
    try {
      const parsed = JSON.parse(body) as { name?: string; arguments?: unknown; parameters?: unknown }
      if (typeof parsed.name === 'string' && parsed.name.trim()) {
        const argObj = parsed.arguments ?? parsed.parameters ?? {}
        calls.push({
          id: `xml_tc_${Date.now()}_${++idx}`,
          type: 'function',
          function: {
            name: parsed.name.trim(),
            arguments: typeof argObj === 'string' ? argObj : JSON.stringify(argObj),
          },
        })
      }
    } catch {
      // Ignore malformed JSON fragment; stripToolCallXml still prevents leaking it
    }
  }
  return calls
}

export function stripToolCallXml(rawContent: string): string {
  return (rawContent || '')
    .replace(/<(?:tool_call|function_call)\b[^>]*>[\s\S]*?<\/(?:tool_call|function_call)>/gi, '')
    .replace(/<(?:tool_call|function_call)\b[^>]*>[\s\S]*$/gi, '')
    .replace(/<\/(?:tool_call|function_call)>/gi, '')
    .trim()
}
