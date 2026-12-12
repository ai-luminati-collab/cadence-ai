export const sectionNames = [
  'Facts', 'Customers', 'Why us', 'Voice', 'Look', 'Gold examples', 'Post archetypes',
  'Calendar', 'Guardrails', 'Learned from your edits',
] as const

export type Chapter = {
  title: string
  detail: string
  state: 'checked' | 'draft' | 'empty'
  source?: string
}

export type Mark = { name: string; image: string; light?: boolean; chapters: Chapter[] }

const greySoul: Chapter[] = [
  { title: 'Facts', detail: 'An Indian specialty coffee roaster with a café in Koregaon Park, Pune.', state: 'checked', source: 'https://greysoul.coffee/' },
  { title: 'Customers', detail: 'People looking for coffee to make at home, and guests visiting the café.', state: 'draft', source: 'https://greysoul.coffee/' },
  { title: 'Why us', detail: 'The shop highlights Indian coffee origins, including coffees from Tripura.', state: 'checked', source: 'https://greysoul.coffee/' },
  { title: 'Voice', detail: 'Describe where a coffee comes from before describing how it tastes.', state: 'draft', source: 'https://greysoul.coffee/' },
  { title: 'Look', detail: 'Use the roaster’s own wordmark and show the real bag when a specific coffee is the subject.', state: 'checked', source: 'https://greysoul.coffee/' },
  { title: 'Gold examples', detail: 'Which post would you like us to learn from?', state: 'empty' },
  { title: 'Post archetypes', detail: 'Introduce one coffee through its origin and roast. Pair it with the actual bag.', state: 'draft', source: 'https://greysoul.coffee/' },
  { title: 'Calendar', detail: 'Which café dates or roasting releases should we plan around?', state: 'empty' },
  { title: 'Guardrails', detail: 'Use the current product listing for origin and availability. Ask before featuring a guest.', state: 'checked' },
  { title: 'Learned from your edits', detail: 'New lessons will appear here after you review them.', state: 'empty' },
]

const subko: Chapter[] = [
  { title: 'Facts', detail: 'Specialty coffee, a craft bakehouse and cacao.', state: 'checked', source: 'https://www.subko.coffee/' },
  { title: 'Customers', detail: 'Coffee drinkers can ask the team for brewing advice based on the equipment they have.', state: 'checked', source: 'https://www.subko.coffee/' },
  { title: 'Why us', detail: 'Coffee, baking and cacao are each part of the same business.', state: 'checked', source: 'https://www.subko.coffee/' },
  { title: 'Voice', detail: 'Where possible, talk about the coffee or craft directly. Keep the details concrete.', state: 'draft', source: 'https://www.subko.coffee/' },
  { title: 'Look', detail: 'Keep the scripts and lockup together. Give the wide wordmark room to read.', state: 'checked', source: 'https://www.subko.coffee/' },
  { title: 'Gold examples', detail: 'Which published post sounds most like you?', state: 'empty' },
  { title: 'Post archetypes', detail: 'A brew question followed by one practical answer.', state: 'draft', source: 'https://www.subko.coffee/' },
  { title: 'Calendar', detail: 'Which date should we work toward first?', state: 'empty' },
  { title: 'Guardrails', detail: 'Check product availability before using it in an offer. Get permission before featuring a customer.', state: 'checked' },
  { title: 'Learned from your edits', detail: 'New lessons will appear here after you review them.', state: 'empty' },
]

export const marks: Mark[] = [
  { name: 'Grey Soul', image: '/lab/brand-brain/grey-soul.png', chapters: greySoul },
  { name: 'Subko', image: '/lab/brand-brain/subko.png', chapters: subko },
]
