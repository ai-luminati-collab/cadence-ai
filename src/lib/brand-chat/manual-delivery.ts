// Account access is not proof that publishing works. Keep chat brands manual
// until a real post can be verified for the exact account and destination.
export function manualChatDelivery(brandId: string, hasMonthPost = false) {
  return hasMonthPost || brandId.startsWith('brand_chat_')
}
