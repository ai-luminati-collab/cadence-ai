const channels = [
  {
    instruction: /\b(?:d\.?m\.?|direct[- ]message|message|text|inbox|ping)\s+(?:us|me|here|on\b|for\b|to\b|[^\s.!?]{1,50}\s+here\b)|\bsend\s+(?:(?:us|me)\s+)?(?:an?\s+)?(?:d\.?m\.?|direct message)\b/iu,
    evidence: /\b(?:d\.?m\.?|direct[- ]message|message|text|inbox)\b\s*(?:$|[.,!?]|(?:us|me|here|on\b|for\b|to\b|orders?|book\w*|karo|karein|kijiye))|\bsend\s+(?:(?:us|me)\s+)?(?:an?\s+)?(?:d\.?m\.?|direct message)\b/iu,
  },
  {
    instruction: /\b(?:call|phone|ring|dial)\s+(?:us|me|on\b|for\b|to\b|at\b|now\b|[+(\d])|\bgive\s+(?:us|me)\s+a\s+call\b/iu,
    evidence: /\b(?:call|phone|ring|dial|tel)\b\s*(?:$|[.,!?]|[:+(\d]|us|me|on\b|for\b|to\b|at\b|now\b|karo|karein|kijiye)|\b(?:mobile|phone|tel|booking)\b.{0,12}\d[\d ()+.-]{6,}\d/iu,
  },
  {
    instruction: /\bwhats\s*app\s+(?:us|me|here|on\b|for\b|to\b|at\b|[+(\d])|\b(?:on|via|by|through)\s+whats\s*app\b|\bwa\.me\//iu,
    evidence: /\bwhats\s*app\b|\bwa\.me\//iu,
  },
  {
    instruction: /\b(?:link (?:is )?in (?:the |our |my |your )?bio|(?:our|the|my) bio link)\b/iu,
    evidence: /\b(?:link (?:is )?in (?:the |our |my |your )?bio|(?:our|the|my) bio link)\b/iu,
  },
  {
    instruction: /\b(?:visit|browse|go to|book (?:on|via)|order (?:on|via)|shop (?:on|via)|check)\s+(?:(?:us|it)\s+on\s+)?(?:the |our |my )?(?:web\s*site|online store|https?:\/\/|www\.)/iu,
    evidence: /https?:\/\/\S+|\bwww\.\S+|\b(?:book|browse|order|visit|shop)\b.{0,25}\b(?:web\s*site|online store)\b/iu,
  },
  {
    instruction: /\b(?:visit (?:us|our|the)|stop by|pop (?:in|by)|come by|walk in|drop by)\b.{0,24}\b(?:shop|store|clinic|cart|stall|studio|outlet|counter|location|in person)\b|\b(?:visit us|walk-ins? welcome)\b/iu,
    evidence: /\b(?:visit|pop in|walk in|stop by|drop by|book in person|walk.ins? welcome)\b|\b(?:shop|store|clinic|cart|stall|studio|outlet|counter)\b\s+(?:on|at|in)\s+\S+/iu,
  },
  {
    instruction: /\b(?:email|e-mail|mail)\s+(?:us|me|to\b|at\b|here|[\w.+-]+@)/iu,
    evidence: /\b(?:email|e-mail)\s+(?:us|me|to\b|at\b)|\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/iu,
  },
] as const

function supportsChannel(source: string, evidence: RegExp) {
  return source.split(/(?<=[.!?])\s+|\n/u).some(sentence => evidence.test(sentence) &&
    !/\b(?:don't|do not|cannot|can’t|no longer|never|won’t|won't)\b.{0,24}\b(?:call|phone|dm|direct message|message|text|whatsapp|visit|email|link in bio)\b/iu.test(sentence))
}

export function contactCopyCleaner(sources: string[], brandName = '') {
  const literalName = brandName.replace(/[.*+?^$${}()|[\]\\]/g, '\\$&')
  const brandInstruction = literalName ? new RegExp('\\b(call|phone|ring|message|dm|text|email|whats\\s*app)\\s+' + literalName + '(?=\\W|$)', 'iu') : null
  const namedChannels: Record<string, number> = { call: 1, phone: 1, ring: 1, message: 0, dm: 0, text: 0, email: 6, whatsapp: 2 }
  const supported = channels.map(channel => sources.some(source => supportsChannel(source, channel.evidence)))
  const sourceDigits = sources.map(source => source.replace(/\D/g, ''))
  const sourceText = sources.join('\n').toLowerCase()
  return (text: string) => {
    const lines = text.split('\n').map(line => line.split(/(?<=[.!?।！？])(?=\s)/u).filter(sentence => {
      const found = channels.map(channel => channel.instruction.test(sentence))
      const named = brandInstruction?.exec(sentence)?.[1].toLowerCase().replace(/\s+/g, '')
      if (named) found[namedChannels[named]] = true
      if (!found.some(Boolean)) return true
      if (found.some((present, index) => present && !supported[index])) return false
      const endpoints = sentence.match(/(?:https?:\/\/|www\.)[^\s,!?]+|[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:^|\s)@[A-Za-z0-9._]+/giu) || []
      if (endpoints.some(endpoint => !sourceText.includes(endpoint.trim().replace(/[.)]+$/, '').toLowerCase()))) return false
      const phones = sentence.match(/\+?\d[\d ()+.-]{6,}\d/g) || []
      return phones.every(phone => sourceDigits.some(digits => digits.includes(phone.replace(/\D/g, ''))))
    }).join('').trimEnd())
    return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()
  }
}
