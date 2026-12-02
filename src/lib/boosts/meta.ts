import { linkTags } from '@/lib/sales/links'
import { currencyFactor, type BoostInsights, type BoostQuote } from './rules'

export const metaMarketingVersion = 'v27.0'
type GraphValue = string | number | boolean | object
type AdAccount = { id: string; name: string; currency: string; account_status: number; min_daily_budget?: number }
type Action = { action_type: string; value: string }
type MetaInsights = { instagram_profile_visits?: string; spend?: string; reach?: string; actions?: Action[] }
type PublishedSource = { id?: string; caption?: string; message?: string; attachments?: { data?: Array<{ target?: { id?: string; url?: string }; unshimmed_url?: string }> } }

const targeting = (quote: Pick<BoostQuote, 'audience' | 'platform'>) => ({
  geo_locations: { countries: [quote.audience.country] }, age_min: quote.audience.ageMin, age_max: 65,
  publisher_platforms: [quote.platform], targeting_automation: { advantage_audience: 0 },
})
const delivery = (quote: Pick<BoostQuote, 'objective' | 'platform'>) => {
  if (quote.objective === 'profile') return { objective: 'OUTCOME_TRAFFIC', goal: 'VISIT_INSTAGRAM_PROFILE', destination: 'INSTAGRAM_PROFILE' }
  if (quote.objective === 'traffic') return { objective: 'OUTCOME_TRAFFIC', goal: 'LINK_CLICKS', destination: 'WEBSITE' }
  if (quote.objective === 'messages') return { objective: 'OUTCOME_ENGAGEMENT', goal: 'CONVERSATIONS',
    destination: quote.platform === 'instagram' ? 'INSTAGRAM_DIRECT' : 'MESSENGER' }
  return { objective: 'OUTCOME_ENGAGEMENT', goal: 'POST_ENGAGEMENT', destination: 'ON_POST' }
}

export function metaBoostApi(token: string, fetcher = fetch) {
  async function request<T>(path: string, fields: Record<string, GraphValue> = {}, method: 'GET' | 'POST' = 'GET'): Promise<T> {
    const form = new URLSearchParams(Object.entries(fields).map(([key, value]) =>
      [key, typeof value === 'object' ? JSON.stringify(value) : String(value)]))
    const url = new URL('https://graph.facebook.com/' + metaMarketingVersion + '/' + path)
    if (method === 'GET') url.search = form.toString()
    const response = await fetcher(url, { method, headers: { Authorization: 'Bearer ' + token },
      ...(method === 'POST' ? { body: form } : {}), signal: AbortSignal.timeout(8000), cache: 'no-store', redirect: 'error' })
    if (!response.ok) throw new Error('Meta could not complete this boost request.')
    const payload = await response.json()
    if (!payload || payload.error) throw new Error('Meta did not confirm this boost request.')
    return payload as T
  }

  async function create(path: string, fields: Record<string, GraphValue>) {
    const result = await request<{ id?: string }>(path, fields, 'POST')
    if (!result.id || !/^\d+$/.test(result.id)) throw new Error('Meta did not return a boost object ID.')
    return result.id
  }

  return {
    async accounts() {
      const result = await request<{ data: AdAccount[] }>('me/adaccounts', { fields: 'id,name,currency,account_status,min_daily_budget', limit: 100 })
      return result.data.filter(account => account.account_status === 1 && /^act_\d+$/.test(account.id) && /^[A-Z]{3}$/.test(account.currency))
    },
    async account(id: string) {
      const result = await request<AdAccount>(id, { fields: 'id,name,currency,account_status,min_daily_budget' })
      if (result.id !== id || result.account_status !== 1 || !/^[A-Z]{3}$/.test(result.currency)) throw new Error('This Meta ad account is unavailable.')
      return result
    },
    source(quote: Pick<BoostQuote, 'platform' | 'externalId'>) {
      return request<PublishedSource>(quote.externalId, {
        fields: quote.platform === 'instagram' ? 'id,caption' : 'id,message,attachments{target,unshimmed_url}',
      })
    },
    async facebookVideoPost(pageId: string, videoId: string, publishedAt: string) {
      const time = Date.parse(publishedAt)
      if (!Number.isFinite(time)) return null
      const result = await request<{ data?: PublishedSource[] }>(pageId + '/published_posts', {
        fields: 'id,attachments{target{id}}', since: Math.floor((time - 5 * 60_000) / 1000), until: Math.ceil((time + 5 * 60_000) / 1000),
      })
      const posts = result.data?.filter(row => row.id?.startsWith(pageId + '_') &&
        row.attachments?.data?.some(attachment => attachment.target?.id === videoId))
      return posts?.length === 1 ? posts[0].id || null : null
    },
    async estimate(quote: Pick<BoostQuote, 'accountId' | 'audience' | 'platform' | 'objective'>) {
      const payload = await request<{ data?: Array<{ estimate_ready?: boolean; users_lower_bound?: number; users_upper_bound?: number }> }>(
        quote.accountId + '/reachestimate', { targeting_spec: targeting(quote) })
      const range = payload.data?.[0]
      return range?.estimate_ready !== false && typeof range?.users_lower_bound === 'number' &&
        typeof range.users_upper_bound === 'number' && range.users_lower_bound >= 0 && range.users_upper_bound >= range.users_lower_bound
        ? [range.users_lower_bound, range.users_upper_bound] as [number, number] : null
    },
    createCampaign(quote: BoostQuote, id: string) {
      return create(quote.accountId + '/campaigns', { name: 'BLANC boost ' + id, objective: delivery(quote).objective,
        special_ad_categories: [], status: 'PAUSED', is_adset_budget_sharing_enabled: false })
    },
    createAdSet(quote: BoostQuote, campaignId: string) {
      const setup = delivery(quote)
      return create(quote.accountId + '/adsets', {
        name: 'BLANC boost audience', campaign_id: campaignId, lifetime_budget: quote.dailyBudget * quote.days,
        start_time: quote.startsAt, end_time: quote.endsAt, targeting: targeting(quote), optimization_goal: setup.goal,
        destination_type: setup.destination, billing_event: 'IMPRESSIONS', bid_strategy: 'LOWEST_COST_WITHOUT_CAP', status: 'ACTIVE',
        ...(quote.objective === 'messages' ? { promoted_object: { page_id: quote.pageId } } : {}),
      })
    },
    createAd(quote: BoostQuote, adSetId: string, postId: string) {
      const creative: Record<string, GraphValue> = quote.platform === 'instagram'
        ? { source_instagram_media_id: quote.externalId, instagram_user_id: quote.instagramId!, object_id: quote.pageId }
        : { object_story_id: quote.externalId }
      if (quote.objective === 'traffic' && quote.platform === 'instagram') {
        creative.call_to_action = { type: 'LEARN_MORE', value: { link: quote.paidUrl || quote.destination } }
      }
      if (quote.objective === 'messages') {
        creative.call_to_action = { type: 'MESSAGE_PAGE', value: { app_destination: delivery(quote).destination } }
      }
      if (quote.tracking && !(quote.platform === 'instagram' && quote.objective === 'traffic')) {
        creative.url_tags = linkTags(quote.platform, 'paid', postId).toString()
      }
      return create(quote.accountId + '/ads', { name: 'BLANC boost ad', adset_id: adSetId, creative, status: 'ACTIVE' })
    },
    async setCampaignStatus(id: string, status: 'ACTIVE' | 'PAUSED') {
      const result = await request<{ success?: boolean }>(id, { status }, 'POST')
      if (result.success !== true) throw new Error('Meta did not confirm the campaign status.')
    },
    async insights(quote: BoostQuote, adId: string): Promise<BoostInsights | null> {
      const payload = await request<{ data?: MetaInsights[] }>(adId + '/insights', { date_preset: 'maximum', fields: 'spend,reach,actions' + (quote.objective === 'profile' ? ',instagram_profile_visits' : '') })
      const data = payload.data?.[0]
      if (!data || !data.spend || !/^\d+(?:\.\d+)?$/.test(data.spend)) return null
      const count = (name: string) => {
        const value = data.actions?.find(action => action.action_type === name)?.value
        return typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : null
      }
      const resultKey = { traffic: 'link_click', engagement: 'post_engagement', messages: 'onsite_conversion.messaging_conversation_started_7d' }
      const negative = ['post_hide', 'post_hide_all', 'post_report_spam', 'page_unlike'].map(count)
      return { spend: Math.round(Number(data.spend) * currencyFactor(quote.currency)), reach: data.reach && /^\d+$/.test(data.reach) ? Number(data.reach) : null,
        results: quote.objective === 'profile'
          ? data.instagram_profile_visits && /^\d+$/.test(data.instagram_profile_visits) ? Number(data.instagram_profile_visits) : null
          : count(resultKey[quote.objective]) ?? (Array.isArray(data.actions) ? 0 : null),
        negative: negative.every(value => value === null) ? null : negative.reduce<number>((sum, value) => sum + (value ?? 0), 0) }
    },
  }
}
export type MetaBoostApi = ReturnType<typeof metaBoostApi>
