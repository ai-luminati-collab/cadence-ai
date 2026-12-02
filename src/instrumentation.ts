export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { logPostModels } = await import('./lib/zdr-provider')
    logPostModels()
  }
}
