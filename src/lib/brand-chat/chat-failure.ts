import type { ChatRun } from './workflow'

/** Emit only allowlisted diagnostics. Provider error bodies can contain prompt material. */
export function chatFailureDetails(error: unknown) {
  const details = error && typeof error === 'object' ? error as Record<string, unknown> : {}
  const status = typeof details.status === 'number' && details.status >= 400 && details.status <= 599
    ? details.status : undefined
  const code = typeof details.code === 'string' && /^[A-Z0-9]{5}$/.test(details.code) ? details.code : undefined
  const message = typeof details.message === 'string' ? details.message : ''
  const name = error instanceof Error ? error.name : ''
  const reason = name === 'AuthError' || message === 'Your session has expired. Please sign in again.' ? 'session_expired'
    : message === 'The Brand Kit version for this post is unavailable.' ? 'kit_version_missing'
    : message === 'The Brand Kit has no evidence for this post.' ? 'kit_no_evidence'
    : message === 'Claude is unavailable.' ? 'no_api_key'
    : message === 'Provider spend could not be reconciled.' ? 'settlement_failed'
    : /credit balance|insufficient (?:credit|balance|fund)|billing (?:issue|disabled|error)|payment required/i.test(message) || status === 402 ? 'provider_billing'
    : /schema.{0,70}(?:complex|compil)|grammar.{0,35}(?:large|compil)/i.test(message) ? 'schema_compilation'
    : /(?:output_config|output_format|response_format)\b|json schema|structured outputs|\badditionalProperties\b/i.test(message) ? 'invalid_output_format'
    : /model.{0,60}(?:not supported|not available|not found|unavailable)|not have access to.{0,35}model/i.test(message) ? 'model_unavailable'
    : /max_tokens|maximum tokens|context length|context window|too many tokens/i.test(message) ? 'token_limit'
    : /failed its brand kit checks: (?:invalid_evidence_id|incomplete_carousel|voice|unsupported_detail|unconfirmed_fact|editorial|craft|quality_gate|evidence)\./i.test(message) ? 'brand_kit_' + message.match(/checks: ([a-z_]+)\./i)![1]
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
  return { reason, ...(status ? { httpStatus: status } : {}), ...(code ? { code } : {}), ...(providerRequestId ? { providerRequestId } : {}) }
}

export function terminalChatFailure(error: unknown) {
  return ['spend_limit', 'session_expired', 'kit_version_missing', 'kit_no_evidence', 'no_api_key',
    'provider_billing', 'provider_authorization', 'settlement_failed', 'schema_compilation',
    'invalid_output_format', 'model_unavailable'].includes(chatFailureDetails(error).reason)
}

export function copyFailureMessage(error: unknown) {
  const { reason } = chatFailureDetails(error)
  if (reason === 'spend_limit' || reason === 'provider_billing') return 'Writing paused. Check the budget before retrying.'
  if (reason.startsWith('kit_')) return 'Check the Brand Kit before retrying this caption.'
  if (reason === 'session_expired' || reason === 'provider_authorization' || reason === 'no_api_key') return 'BLANC couldn’t access the writer. Check access before retrying.'
  return 'I couldn’t finish this caption. The brief is still here.'
}

export function logChatFailure(step: string, error: unknown, run?: Pick<ChatRun, 'id' | 'brandId' | 'attempt'>) {
  const details = chatFailureDetails(error)
  // Only uncategorised failures log their message: those are BLANC's own checks or code errors, not provider or model text.
  const own = details.reason === 'unexpected_step_failure' && error instanceof Error
    ? { error: error.name + ': ' + error.message.slice(0, 120) } : {}
  console.error('[brand-chat] step failed', {
    step, ...(run ? { brandId: run.brandId, runId: run.id, attempt: run.attempt } : {}), ...details, ...own,
  })
}
