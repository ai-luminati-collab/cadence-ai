import Link from 'next/link'

export function BillingMessage({ text }: { text: string }) {
  const path = '/studio?tab=billing'
  if (!text.endsWith(path)) return text
  return <>{text.slice(0, -path.length).trim().replace(/:$/, '')}{' '}
    <Link href={path} className="font-medium underline">Review plans</Link></>
}
