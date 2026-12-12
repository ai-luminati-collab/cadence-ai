import type { BrandIdentity } from './types'

export function BrandLogoMark({ brand, size = 48 }: { brand: BrandIdentity; size?: number }) {
  if (brand.logoMark === 'grey-soul') {
    return (
      <svg
        role="img"
        aria-label={`${brand.name} logo`}
        width={size * 2.8}
        height={size}
        viewBox="0 0 168 60"
        fill="none"
      >
        <rect x="2" y="2" width="56" height="56" rx="28" fill="#FFF3DC" stroke="#3B2A23" strokeWidth="2.5" />
        <path d="M22 36c0-9 16-9 16-18" stroke="#3B2A23" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="30" cy="30" r="14" stroke="#9A5B2C" strokeWidth="2" strokeDasharray="3 3" />
        <text x="68" y="29" fill="#1B1B1F" fontSize="14.5" fontWeight="700" fontFamily="sans-serif">
          GREY SOUL
        </text>
        <text x="68" y="44" fill="#6F5648" fontSize="9.5" fontWeight="600" letterSpacing="1.4" fontFamily="sans-serif">
          ROASTERS
        </text>
      </svg>
    )
  }

  if (brand.logoMark === 'northline') {
    return (
      <svg
        role="img"
        aria-label={`${brand.name} logo`}
        width={size * 2.8}
        height={size}
        viewBox="0 0 168 60"
        fill="none"
      >
        <rect x="2" y="6" width="48" height="48" rx="8" fill="#E9F2FF" stroke="#1E4B8F" strokeWidth="2.5" />
        <circle cx="26" cy="30" r="13" stroke="#1E4B8F" strokeWidth="2.5" />
        <path d="M26 17v26M13 30h26M17 21l18 18M35 21L17 39" stroke="#1E4B8F" strokeWidth="1.5" />
        <text x="60" y="29" fill="#1B1B1F" fontSize="14.5" fontWeight="700" fontFamily="sans-serif">
          NORTHLINE
        </text>
        <text x="60" y="44" fill="#1E4B8F" fontSize="9.5" fontWeight="600" letterSpacing="1.2" fontFamily="sans-serif">
          BIKE REPAIR
        </text>
      </svg>
    )
  }

  return (
    <svg
      role="img"
      aria-label={`${brand.name} logo`}
      width={size * 2.8}
      height={size}
      viewBox="0 0 168 60"
      fill="none"
    >
      <rect x="2" y="6" width="48" height="48" rx="24" fill="#FBECE3" stroke="#A14F35" strokeWidth="2.5" />
      <path d="M16 37c0-10 20-10 20 0H16Z" fill="#A14F35" />
      <path d="M20 22h12" stroke="#A14F35" strokeWidth="2.5" strokeLinecap="round" />
      <text x="60" y="29" fill="#1B1B1F" fontSize="14.5" fontWeight="700" fontFamily="sans-serif">
        KORA CLAY
      </text>
      <text x="60" y="44" fill="#A14F35" fontSize="9.5" fontWeight="600" letterSpacing="1.4" fontFamily="sans-serif">
        STONEWARE
      </text>
    </svg>
  )
}
