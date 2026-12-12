import type { ChatRun } from './workflow'

/** Emit only allowlisted diagnostics. Provider error bodies can contain prompt material. */
export function chatFailureDetails(error: unknown) {
  const details = error && typeof error === 'object' ? error as Record<string, unknown> : {}
  const status = typeof details.status === 'number' && details.status >= 400 && details.status <= 599
    ? details.status : undefined
  const code = typeof details.code === 'string' && /^[A-Z0-9]{5}$/.test(details.code) ? details.code : undefined
  const message = typeof details.message === 'string' ? details.message : ''
  const name = error instanceof Error ? error.constructor.name : ''
  const reason = /credit balance|insufficient (?:credit|balance|fund)|billing (?:issue|disabled|error)|payment required/i.test(message) || status === 402 ? 'provider_billing'
    : /schema.{0,70}(?:complex|compil)|grammar.{0,35}(?:large|compil)/i.test(message) ? 'schema_compilation'
    : /(?:output_config|output_format|response_format)\b|json schema|structured outputs|\badditionalProperties\b/i.test(message) ? 'invalid_output_format'
    : /model.{0,60}(?:not supported|not available|not found|unavailable)|not have access to.{0,35}model/i.test(message) ? 'model_unavailable'
    : /max_tokens|maximum tokens|context length|context window|too many tokens/i.test(message) ? 'token_limit'
    : /failed its brand kit checks: (?:invalid_evidence_id|incomplete_carousel|voice|unsupported_detail|unconfirmed_fact|editorial)\./i.test(message) ? 'brand_kit_' + message.match(/checks: ([a-z_]+)\./i)![1]
    : /could not read the latest brand context/i.test(message) ? 'brand_context_unavailable'
    : status === 401 || status === 403 ? 'provider_authorization'
    : status === 429 ? 'provider_rate_limit'
    : status === 408 || /connection|timeout/i.test(name) ? 'provider_connection'
    : status && status >= 500 ? 'provider_unavailable'
    : status === 400 ? 'provider_rejected_request'
    : name === 'ZodError' || name === 'SyntaxError' ? 'invalid_response'
    : name === 'ChatSpendLimit' ? 'spend_limit'
    : name === 'ClaudeUnavailable' ? 'provider_unavailable'
    : code ? 'database_error'
    : /previous attempt expired/i.test(message) ? 'expired_attempt'
    : 'unexpected_step_failure'
  const providerRequestId = typeof details.requestID === 'string' && /^req_[a-z0-9_-]{5,100}$/i.test(details.requestID)
    ? details.requestID : undefined
  // Code bugs carry code-made messages, never provider or owner text, so they are safe to log and say what broke.
  const codeBug = error instanceof TypeError || error instanceof RangeError || error instanceof ReferenceError
  const errorName = reason === 'unexpected_step_failure' ? name || typeof error : ''
  const errorMessage = errorName && codeBug ? message.slice(0, 200) : ''
  // Field paths and check codes only: which part of a reply failed, never what it said.
  const zodIssues = (details as { issues?: unknown }).issues
  const issues = name === 'ZodError' && Array.isArray(zodIssues) ? zodIssues.slice(0, 5).map(issue => {
    const row = issue as { path?: unknown; code?: unknown }
    return (Array.isArray(row.path) ? row.path.join('.') : '') + ':' + (typeof row.code === 'string' ? row.code : '')
  }).join(' ') : ''
  return { reason, ...(errorName ? { errorName } : {}), ...(errorMessage ? { errorMessage } : {}), ...(issues ? { issues } : {}), ...(status ? { httpStatus: status } : {}), ...(code ? { code } : {}), ...(providerRequestId ? { providerRequestId } : {}) }
}

export function logChatFailure(step: string, error: unknown, run?: Pick<ChatRun, 'id' | 'brandId' | 'attempt'>) {
  console.error('[brand-chat] step failed', {
    step, ...(run ? { brandId: run.brandId, runId: run.id, attempt: run.attempt } : {}), ...chatFailureDetails(error),
  })
}
