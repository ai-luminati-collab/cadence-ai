export const brainPrompts = {
  Facts: ['Which offer should we lead with?', 'I’ll use this as the subject of the first posts.'],
  Customers: ['Who usually buys from you, and what do they need help with?', 'I’ll start with a situation those people recognise.'],
  'Why us': ['What can you show someone who is still deciding?', 'A demonstration or example gives me evidence for the main claim.'],
  Voice: ['How would you describe it to a customer?', 'I’ll use your phrasing as a guide for captions.'],
  Look: ['What should someone recognise before they see your logo?', 'This guides colours, layout and photography.'],
  'Gold examples': ['Which past post felt most like you?', 'Paste a line I can use as a writing reference.'],
  'Post archetypes': ['What do customers keep asking you?', 'I’ll turn a recurring question into a useful post.'],
  Calendar: ['Is there a launch, event or closure coming up?', 'Include the date so I can plan around it.'],
  Guardrails: ['What should I leave out of your posts?', 'For example, no prices or no customer faces.'],
} as const
export type BrainSection = keyof typeof brainPrompts
export type BrainNotes = Partial<Record<BrainSection, string>>
export const goals = ['More people finding us', 'More enquiries', 'More sales', 'More website visits', 'More app installs']
export const acceptScope = 'Looks good, go ahead'
export const acceptSignal = 'Use that number'
export const skipSignal = 'Continue without tracking'
