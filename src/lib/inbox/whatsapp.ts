import type { SupabaseClient } from '@supabase/supabase-js'
import { seal } from '@/lib/server/secret-box'
import { graphInbox, whatsappContext, type InboxAccount, type WhatsAppTemplate } from './graph'
import { graphId } from './webhook'

type ProviderTemplate = WhatsAppTemplate & { status: string; category: string; components?: Array<{ type: string; text?: string }> }
type Page<T> = { data?: T[]; paging?: { next?: string; cursors?: { after?: string } } }

async function collect<T>(token: string, path: string, fields: string, filter?: Record<string, string>) {
  const entries: T[] = []
  let cursor: string | undefined
  for (let index = 0; index < 10; index++) {
    const query: URLSearchParams = new URLSearchParams({ fields, limit: '100', ...filter, ...(cursor ? { after: cursor } : {}) })
    const page = await graphInbox<Page<T>>(token, path + '?' + query)
    if (!page.ok || !Array.isArray(page.data.data)) return null
    entries.push(...page.data.data)
    cursor = page.data.paging?.cursors?.after
    if (!page.data.paging?.next || !cursor) return entries
  }
  return null
}

export function staticWhatsAppTemplate(template: ProviderTemplate) {
  if (template.status !== 'APPROVED' || template.category !== 'UTILITY' || !/^[a-z0-9_]{1,512}$/.test(template.name) ||
      !/^[a-z]{2,3}(?:_[A-Z]{2,4})?$/.test(template.language) || !Array.isArray(template.components) ||
      template.components.some(component => !['HEADER', 'BODY', 'FOOTER'].includes(component.type) ||
        !component.text?.trim() || /\{\{|\}\}/.test(component.text))) return null
  const text = template.components.map(component => component.text).join('\n')
  return template.components.some(component => component.type === 'BODY') && text.length <= 1000 ? text : null
}

export async function approvedTemplateText(account: InboxAccount, template: WhatsAppTemplate) {
  if (!graphId(account.wabaId) || !account.templates?.some(saved => saved.name === template.name && saved.language === template.language)) return null
  const entries = await collect<ProviderTemplate>(account.token, account.wabaId + '/message_templates',
    'name,language,status,category,components', { name: template.name })
  const row = entries?.find(item => item.name === template.name && item.language === template.language)
  return row ? staticWhatsAppTemplate(row) : null
}

export async function connectInboxWhatsApp(admin: SupabaseClient, brandId: string, phoneId: string, wabaId: string, token: string) {
  if (!graphId(wabaId) || !graphId(phoneId)) return false
  const [phones, templates] = await Promise.all([
    collect<{ id: string }>(token, wabaId + '/phone_numbers', 'id'),
    collect<ProviderTemplate>(token, wabaId + '/message_templates', 'name,language,status,category,components'),
  ])
  if (!phones?.some(row => row.id === phoneId) || !templates) return false
  const saved = await admin.from('inbox_whatsapp_accounts').upsert({
    brand_id: brandId, phone_id: phoneId, waba_id: wabaId, token_enc: seal(token, whatsappContext(brandId, phoneId)),
    templates: templates.filter(template => staticWhatsAppTemplate(template)).map(({ name, language }) => ({ name, language })),
  }, { onConflict: 'brand_id' })
  return !saved.error
}
