export function isProofMapPreview() {
  return process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_GIT_COMMIT_REF === 'blanc-chat'
}

export function chatOnboardingOpen() {
  return process.env.BLANC_CHAT_ONBOARDING === '1' || isProofMapPreview()
}
