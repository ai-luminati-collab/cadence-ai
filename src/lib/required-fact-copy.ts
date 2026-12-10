export const PRICE_QUESTION = 'How much does it cost?'

const questions: Record<string, string> = {
  'how to buy': 'Where should people buy or sign up?',
  product: 'Which product is this about?',
  price: PRICE_QUESTION,
  when: 'When does this start?',
  'how to claim': 'How should people claim this?',
  'how to join': 'How should people join?',
  where: 'Where is it happening?',
  'included items': 'Which items are included?',
  offer: 'What is included in this promotion?',
  'start and end': 'When does this start and end?',
  program: 'What is the class or program?',
  'start date': 'What date does it start?',
  'event or opening': 'What is the event or opening?',
  'event or session timing': 'What date and time is the event or session?',
  service: 'Which service is this about?',
  'contact or booking': 'How should people book or contact you?',
  change: 'What is changing for your customers?',
  audience: 'Who is this update for?',
  topic: 'What is the main topic of this post?',
  'brand angle': 'What is your brand perspective on this topic?',
  problem: 'What happened that customers should know about?',
  'affected customers': 'Which customers are affected?',
  'resolution timing': 'When do you expect this to be resolved?',
  'details to confirm': 'What specific details should readers know about this post?',
}

export const missingFactQuestion = (key?: string) => {
  const normalized = key?.trim().toLowerCase()
  return (normalized && questions[normalized]) || 'What should readers know about this post?'
}
