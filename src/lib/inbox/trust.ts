import { containsPersonalData } from './understanding'
import { autoTypes, inboxDay, requestsHuman, type AutoType, type InboxType } from './types'

export function canAutoReplyType(type: InboxType | null): type is AutoType {
  return autoTypes.some(safe => safe === type)
}

export function canAutoReply(input: {
  type: InboxType | null; approvals: number; enabled: boolean; consecutive: number; elapsed: number;
  human: boolean; incoming: string; reply: string; personal: boolean; complaint: boolean; checked: boolean
}) {
  return canAutoReplyType(input.type) && input.enabled && input.approvals >= 10 && input.consecutive < 2 &&
    input.elapsed >= 0 && input.elapsed < inboxDay && input.checked && !input.personal && !input.complaint &&
    !input.human && !requestsHuman(input.incoming) && !containsPersonalData(input.incoming) && !containsPersonalData(input.reply)
}
