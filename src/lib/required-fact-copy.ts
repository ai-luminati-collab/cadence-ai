export const PRICE_QUESTION = 'How much does it cost?'

const questions: Record<string, string> = {
  'how to buy': 'Where should people buy or sign up?',
  product: 'Which product is this about?',
  price: PRICE_QUESTION,
  when: 'When does this start?',
  'how to claim': 'How should people claim the offer?',
  'how to join': 'How should people join?',
  where: 'Where is it happening?',
}

export const missingFactQuestion = (key?: string) => (key && questions[key]) || 'What should readers know about this post?'
