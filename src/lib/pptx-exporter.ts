import JSZip from 'jszip'
import type { StrategySlideDeck } from '@/actions/agencySuite'

function cleanText(raw: string): string {
  return String(raw || '')
    .replace(/\s*[\u2014\u2013]\s*/g, ', ')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

/**
 * Pure OpenXML PresentationML (.pptx) generator built on JSZip.
 * Produces an agency-grade 16:9 widescreen monochrome PowerPoint deck
 * that opens natively in Microsoft PowerPoint, Apple Keynote, and Google Slides
 * with fully editable typography and zero server dependencies.
 */

const SLIDE_W = 12192000 // 13.333 in (16:9 widescreen)
const SLIDE_H = 6858000  // 7.5 in
const INCH = 914400

function xmlEscape(raw: string): string {
  return cleanText(raw)
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

interface TextParagraph {
  text: string
  fontSize?: number // in pt
  bold?: boolean
  color?: string // 6-char hex without #
  bullet?: boolean
  spaceAfter?: number // pt
}

interface ShapeBox {
  id: number
  name: string
  x: number // inches
  y: number // inches
  w: number // inches
  h: number // inches
  fillHex?: string
  borderHex?: string
  paragraphs: TextParagraph[]
  valign?: 't' | 'ctr' | 'b'
}

function emu(inches: number): number {
  return Math.round(inches * INCH)
}

function renderShapeXml(box: ShapeBox): string {
  const fillXml = box.fillHex
    ? `<a:solidFill><a:srgbClr val="${box.fillHex}"/></a:solidFill>`
    : '<a:noFill/>'
  const lineXml = box.borderHex
    ? `<a:ln w="12700"><a:solidFill><a:srgbClr val="${box.borderHex}"/></a:solidFill></a:ln>`
    : '<a:ln><a:noFill/></a:ln>'

  const pXml = box.paragraphs
    .map((p) => {
      const sz = Math.round((p.fontSize ?? 13) * 100)
      const bold = p.bold ? ' b="1"' : ' b="0"'
      const clr = p.color ?? 'FFFFFF'
      const spcAft = p.spaceAfter !== undefined ? `<a:spcAft><a:spcPts val="${Math.round(p.spaceAfter * 100)}"/></a:spcAft>` : ''
      const bullet = p.bullet ? '<a:buChar char="•"/>' : '<a:buNone/>'
      const pPr = `<a:pPr marL="${p.bullet ? 228600 : 0}" indent="${p.bullet ? -171450 : 0}">${spcAft}${bullet}</a:pPr>`
      const lines = xmlEscape(p.text).split('\n')
      const runs = lines
        .map(
          (line, idx) =>
            `${idx > 0 ? '<a:br/>' : ''}<a:r><a:rPr lang="en-US" sz="${sz}"${bold} dirty="0"><a:solidFill><a:srgbClr val="${clr}"/></a:solidFill><a:latin typeface="Helvetica Neue"/></a:rPr><a:t>${line}</a:t></a:r>`
        )
        .join('')
      return `<a:p>${pPr}${runs}</a:p>`
    })
    .join('')

  return `<p:sp>
  <p:nvSpPr>
    <p:cNvPr id="${box.id}" name="${xmlEscape(box.name)}"/>
    <p:cNvSpPr/>
    <p:nvPr/>
  </p:nvSpPr>
  <p:spPr>
    <a:xfrm>
      <a:off x="${emu(box.x)}" y="${emu(box.y)}"/>
      <a:ext cx="${emu(box.w)}" cy="${emu(box.h)}"/>
    </a:xfrm>
    <a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 4000"/></a:avLst></a:prstGeom>
    ${fillXml}
    ${lineXml}
  </p:spPr>
  <p:txBody>
    <a:bodyPr wrap="square" lIns="140000" tIns="110000" rIns="140000" bIns="110000" anchor="${box.valign ?? 't'}"/>
    <a:lstStyle/>
    ${pXml || '<a:p><a:endParaRPr lang="en-US"/></a:p>'}
  </p:txBody>
</p:sp>`
}

function buildSlideXml(shapes: ShapeBox[], bgHex = '000000'): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg>
      <p:bgPr>
        <a:solidFill><a:srgbClr val="${bgHex}"/></a:solidFill>
        <a:effectLst/>
      </p:bgPr>
    </p:bg>
    <p:spTree>
      <p:nvGrpSpPr>
        <p:cNvPr id="1" name=""/>
        <p:cNvGrpSpPr/>
        <p:nvPr/>
      </p:nvGrpSpPr>
      <p:grpSpPr>
        <a:xfrm>
          <a:off x="0" y="0"/>
          <a:ext cx="0" cy="0"/>
          <a:chOff x="0" y="0"/>
          <a:chExt cx="0" cy="0"/>
        </a:xfrm>
      </p:grpSpPr>
      ${shapes.map(renderShapeXml).join('\n')}
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sld>`
}

function headerShapes(brandName: string, slideNum: string, slideTitle: string): ShapeBox[] {
  return [
    {
      id: 10,
      name: 'Kicker',
      x: 0.6,
      y: 0.4,
      w: 12.1,
      h: 0.35,
      paragraphs: [
        {
          text: `BLANC STRATEGY PRESENTATION  |  ${brandName.toUpperCase()}  |  SLIDE ${slideNum}`,
          fontSize: 10,
          bold: true,
          color: '8A8A8A',
        },
      ],
    },
    {
      id: 11,
      name: 'SlideTitle',
      x: 0.6,
      y: 0.72,
      w: 12.1,
      h: 0.65,
      paragraphs: [{ text: slideTitle, fontSize: 28, bold: true, color: 'FFFFFF' }],
    },
  ]
}

function footerShape(brandName: string, pageIndex: number, totalPages: number): ShapeBox {
  return {
    id: 99,
    name: 'Footer',
    x: 0.6,
    y: 7.0,
    w: 12.1,
    h: 0.32,
    paragraphs: [
      {
        text: `${brandName} · Prepared by BLANC Autonomous Creative Agency OS · ${pageIndex} / ${totalPages}`,
        fontSize: 9,
        color: '666666',
      },
    ],
  }
}

export async function generateStrategyPptxBuffer(params: {
  brandName: string
  industry: string
  sectorLabel: string
  deck: StrategySlideDeck
}): Promise<Uint8Array> {
  const { brandName, industry, sectorLabel, deck } = params
  const cleanName = cleanText(brandName || 'Brand')
  const totalSlides = 7

  const selectedPillars = (deck.pillars || []).filter((p) => p.selected !== false)
  const activePillars = selectedPillars.length > 0 ? selectedPillars : deck.pillars || []
  const totalActiveBuckets = activePillars.reduce((acc, p) => {
    const activeB = (p.buckets || []).filter((b) => b.selected !== false)
    return acc + (activeB.length || (p.buckets || []).length)
  }, 0)

  const slides: ShapeBox[][] = []

  // Slide 1: Cover
  slides.push([
    {
      id: 2,
      name: 'BrandBadge',
      x: 0.7,
      y: 0.75,
      w: 4.5,
      h: 0.42,
      fillHex: '141414',
      borderHex: '333333',
      valign: 'ctr',
      paragraphs: [{ text: `BLANC STRATEGY DECK  |  ${sectorLabel.toUpperCase()}`, fontSize: 10, bold: true, color: 'CCCCCC' }],
    },
    {
      id: 3,
      name: 'CoverTitle',
      x: 0.7,
      y: 1.75,
      w: 11.9,
      h: 1.3,
      paragraphs: [
        { text: cleanName, fontSize: 48, bold: true, color: 'FFFFFF', spaceAfter: 6 },
        { text: deck.brandTagline || `${cleanName} Social Growth Playbook`, fontSize: 20, color: 'BDBDBD' },
      ],
    },
    {
      id: 4,
      name: 'NorthStarCard',
      x: 0.7,
      y: 3.55,
      w: 11.9,
      h: 1.85,
      fillHex: '0F0F0F',
      borderHex: '2E2E2E',
      paragraphs: [
        { text: 'POSITIONING NORTH STAR', fontSize: 10, bold: true, color: '8E8E8E', spaceAfter: 8 },
        { text: deck.northStar || '', fontSize: 18, bold: true, color: 'FFFFFF', spaceAfter: 10 },
        { text: deck.missionVision || '', fontSize: 12, color: 'BFBFBF' },
      ],
    },
    {
      id: 5,
      name: 'CoverMeta',
      x: 0.7,
      y: 5.75,
      w: 11.9,
      h: 0.9,
      fillHex: '0A0A0A',
      borderHex: '222222',
      paragraphs: [
        { text: `INDUSTRY: ${industry || sectorLabel}`, fontSize: 11, bold: true, color: 'E0E0E0', spaceAfter: 4 },
        {
          text: `VERIFIED CORE PRODUCTS: ${(deck.coreProducts || [cleanName]).slice(0, 6).join('  |  ')}`,
          fontSize: 11,
          color: 'A3A3A3',
        },
      ],
    },
    footerShape(cleanName, 1, totalSlides),
  ])

  // Slide 2: Positioning & Core Products
  slides.push([
    ...headerShapes(cleanName, '01', 'Positioning, Mission & Verified Products'),
    {
      id: 12,
      name: 'NorthStarBox',
      x: 0.6,
      y: 1.55,
      w: 12.1,
      h: 1.75,
      fillHex: '111111',
      borderHex: '2E2E2E',
      paragraphs: [
        { text: 'NORTH STAR THESIS', fontSize: 10, bold: true, color: '8A8A8A', spaceAfter: 8 },
        { text: deck.northStar || '', fontSize: 19, bold: true, color: 'FFFFFF' },
      ],
    },
    {
      id: 13,
      name: 'MissionBox',
      x: 0.6,
      y: 3.55,
      w: 6.2,
      h: 3.1,
      fillHex: '0C0C0C',
      borderHex: '262626',
      paragraphs: [
        { text: 'MISSION & VISION', fontSize: 10, bold: true, color: '8A8A8A', spaceAfter: 10 },
        { text: deck.missionVision || '', fontSize: 14, color: 'E5E5E5' },
      ],
    },
    {
      id: 14,
      name: 'ProductsBox',
      x: 7.05,
      y: 3.55,
      w: 5.65,
      h: 3.1,
      fillHex: '0C0C0C',
      borderHex: '262626',
      paragraphs: [
        { text: 'VERIFIED PRODUCT ANCHORS', fontSize: 10, bold: true, color: '8A8A8A', spaceAfter: 10 },
        ...(deck.coreProducts || [cleanName]).slice(0, 8).map((prod) => ({
          text: prod,
          fontSize: 13,
          color: 'FFFFFF',
          bullet: true,
          spaceAfter: 6,
        })),
      ],
    },
    footerShape(cleanName, 2, totalSlides),
  ])

  // Slide 3: Target ICPs & Buying Triggers
  const icps = (deck.coreIcps || []).slice(0, 4)
  const colCount = Math.max(1, icps.length)
  const gap = 0.22
  const cardW = (12.1 - gap * (colCount - 1)) / colCount
  const icpShapes: ShapeBox[] = icps.map((icp, idx) => ({
    id: 20 + idx,
    name: `ICP_${idx + 1}`,
    x: 0.6 + idx * (cardW + gap),
    y: 1.55,
    w: cardW,
    h: 3.65,
    fillHex: '0F0F0F',
    borderHex: '2E2E2E',
    paragraphs: [
      { text: `CORE ICP 0${idx + 1}`, fontSize: 9, bold: true, color: '8A8A8A', spaceAfter: 4 },
      { text: icp.name || '', fontSize: 15, bold: true, color: 'FFFFFF', spaceAfter: 10 },
      { text: 'DAILY PAIN', fontSize: 9, bold: true, color: '8A8A8A', spaceAfter: 3 },
      { text: icp.pain || '', fontSize: 11.5, color: 'D4D4D4', spaceAfter: 10 },
      { text: 'BUYING TRIGGER', fontSize: 9, bold: true, color: '8A8A8A', spaceAfter: 3 },
      { text: icp.trigger || '', fontSize: 11.5, color: 'FFFFFF' },
    ],
  }))

  slides.push([
    ...headerShapes(cleanName, '02', 'Target ICPs & Buying Triggers'),
    ...icpShapes,
    {
      id: 30,
      name: 'TestICP',
      x: 0.6,
      y: 5.45,
      w: 12.1,
      h: 1.25,
      fillHex: '141414',
      borderHex: '383838',
      paragraphs: [
        { text: `WEEK 2 EXPERIMENTAL ICP: ${deck.testIcp?.name || 'Adjacent Segment'}`, fontSize: 11, bold: true, color: 'FFFFFF', spaceAfter: 4 },
        { text: deck.testIcp?.hypothesis || '', fontSize: 12, color: 'C4C4C4' },
      ],
    },
    footerShape(cleanName, 3, totalSlides),
  ])

  // Slide 4: Narrative & Competitive Battleground
  slides.push([
    ...headerShapes(cleanName, '03', 'Narrative Angle & Competitive Edge'),
    {
      id: 31,
      name: 'NarrativeBox',
      x: 0.6,
      y: 1.55,
      w: 12.1,
      h: 1.6,
      fillHex: '111111',
      borderHex: '2E2E2E',
      paragraphs: [
        { text: 'CORE NARRATIVE ANGLE', fontSize: 10, bold: true, color: '8A8A8A', spaceAfter: 6 },
        { text: deck.narrativeAngle || '', fontSize: 15, color: 'FFFFFF' },
      ],
    },
    {
      id: 32,
      name: 'CompetitorsDo',
      x: 0.6,
      y: 3.4,
      w: 5.9,
      h: 3.3,
      fillHex: '0C0C0C',
      borderHex: '3A2020',
      paragraphs: [
        { text: 'WHAT COMPETITORS DO (CATEGORY NOISE)', fontSize: 10, bold: true, color: 'F87171', spaceAfter: 10 },
        ...(deck.competitorsDo || []).slice(0, 6).map((item) => ({
          text: item,
          fontSize: 12.5,
          color: 'D4D4D4',
          bullet: true,
          spaceAfter: 8,
        })),
      ],
    },
    {
      id: 33,
      name: 'WeDo',
      x: 6.8,
      y: 3.4,
      w: 5.9,
      h: 3.3,
      fillHex: '0C0C0C',
      borderHex: '1E3A2A',
      paragraphs: [
        { text: `WHAT ${cleanName.toUpperCase()} DOES INSTEAD`, fontSize: 10, bold: true, color: '34D399', spaceAfter: 10 },
        ...(deck.weDo || []).slice(0, 6).map((item) => ({
          text: item,
          fontSize: 12.5,
          color: 'FFFFFF',
          bullet: true,
          spaceAfter: 8,
        })),
      ],
    },
    footerShape(cleanName, 4, totalSlides),
  ])

  // Slide 5: Voice & Anti-Slop Guardrails
  slides.push([
    ...headerShapes(cleanName, '04', 'Brand Voice & Anti-Slop Constitution'),
    {
      id: 41,
      name: 'ToneTraits',
      x: 0.6,
      y: 1.55,
      w: 12.1,
      h: 1.0,
      fillHex: '111111',
      borderHex: '2E2E2E',
      paragraphs: [
        { text: 'LOCKED VOICE TRAITS', fontSize: 10, bold: true, color: '8A8A8A', spaceAfter: 6 },
        { text: (deck.toneTraits || []).join('   |   '), fontSize: 16, bold: true, color: 'FFFFFF' },
      ],
    },
    {
      id: 42,
      name: 'GoodLine',
      x: 0.6,
      y: 2.8,
      w: 5.9,
      h: 2.1,
      fillHex: '0C0C0C',
      borderHex: '1E3A2A',
      paragraphs: [
        { text: 'ON-BRAND HOOK BENCHMARK (DO THIS)', fontSize: 10, bold: true, color: '34D399', spaceAfter: 8 },
        { text: `"${deck.sampleGoodLine || ''}"`, fontSize: 14, bold: true, color: 'FFFFFF' },
      ],
    },
    {
      id: 43,
      name: 'BadLine',
      x: 6.8,
      y: 2.8,
      w: 5.9,
      h: 2.1,
      fillHex: '0C0C0C',
      borderHex: '3A2020',
      paragraphs: [
        { text: 'GENERIC AI SLOP (STRICTLY REJECTED)', fontSize: 10, bold: true, color: 'F87171', spaceAfter: 8 },
        { text: `"${deck.sampleBadLine || ''}"`, fontSize: 14, color: 'B3B3B3' },
      ],
    },
    {
      id: 44,
      name: 'BannedWords',
      x: 0.6,
      y: 5.15,
      w: 12.1,
      h: 1.55,
      fillHex: '0F0F0F',
      borderHex: '2E2E2E',
      paragraphs: [
        { text: 'HARD-BANNED WORDS & PHRASES (+ ZERO LONG DASHES)', fontSize: 10, bold: true, color: '8A8A8A', spaceAfter: 8 },
        { text: (deck.bannedWords || []).join('  ·  '), fontSize: 13, color: 'E0E0E0' },
      ],
    },
    footerShape(cleanName, 5, totalSlides),
  ])

  // Slide 6: Platform Mix & Content Pillars / Buckets
  const platformLines: TextParagraph[] = [
    { text: 'CHANNEL PLAYBOOKS', fontSize: 10, bold: true, color: '8A8A8A', spaceAfter: 8 },
    ...(deck.platforms || []).slice(0, 4).flatMap((pl) => [
      { text: `${pl.name} (${pl.cadence})`, fontSize: 12.5, bold: true, color: 'FFFFFF', spaceAfter: 2 },
      { text: `${pl.role} | Formats: ${(pl.formats || []).join(', ')}`, fontSize: 10.5, color: 'BDBDBD', spaceAfter: 8 },
    ]),
  ]

  const pillarLines: TextParagraph[] = [
    { text: `SELECTED CONTENT PILLARS (${activePillars.length}) & BUCKETS (${totalActiveBuckets})`, fontSize: 10, bold: true, color: '8A8A8A', spaceAfter: 8 },
    ...activePillars.slice(0, 4).flatMap((p) => {
      const bks = (p.buckets || []).filter((b) => b.selected !== false)
      const bNames = (bks.length ? bks : p.buckets || []).slice(0, 3).map((b) => b.name).join(', ')
      return [
        { text: `${p.title} (${p.ratio})`, fontSize: 12.5, bold: true, color: 'FFFFFF', spaceAfter: 2 },
        { text: `${p.summary}${bNames ? ` | Buckets: ${bNames}` : ''}`, fontSize: 10.5, color: 'BDBDBD', spaceAfter: 8 },
      ]
    }),
  ]

  slides.push([
    ...headerShapes(cleanName, '05', 'Platform Mix, Content Pillars & Buckets'),
    {
      id: 51,
      name: 'PlatformsBox',
      x: 0.6,
      y: 1.55,
      w: 5.1,
      h: 5.15,
      fillHex: '0E0E0E',
      borderHex: '2E2E2E',
      paragraphs: platformLines,
    },
    {
      id: 52,
      name: 'PillarsBox',
      x: 5.95,
      y: 1.55,
      w: 6.75,
      h: 5.15,
      fillHex: '0E0E0E',
      borderHex: '2E2E2E',
      paragraphs: pillarLines,
    },
    footerShape(cleanName, 6, totalSlides),
  ])

  // Slide 7: Execution Roadmap & Governance
  slides.push([
    ...headerShapes(cleanName, '06', 'Execution Plan & Approval Governance'),
    {
      id: 61,
      name: 'ExecSummary',
      x: 0.6,
      y: 1.55,
      w: 12.1,
      h: 1.55,
      fillHex: '111111',
      borderHex: '2E2E2E',
      paragraphs: [
        { text: 'READY FOR PRODUCTION SPRINT', fontSize: 10, bold: true, color: '34D399', spaceAfter: 6 },
        {
          text: `${activePillars.length} Active Content Pillars  ·  ${totalActiveBuckets} Repeatable Content Buckets  ·  ${(deck.platforms || []).length} Priority Channels`,
          fontSize: 17,
          bold: true,
          color: 'FFFFFF',
        },
      ],
    },
    {
      id: 62,
      name: 'GovernanceCard',
      x: 0.6,
      y: 3.35,
      w: 5.9,
      h: 3.35,
      fillHex: '0C0C0C',
      borderHex: '262626',
      paragraphs: [
        { text: 'OPERATING GUARDRAILS', fontSize: 10, bold: true, color: '8A8A8A', spaceAfter: 10 },
        { text: 'Zero auto-approved posts: every frame and caption requires explicit founder approval.', fontSize: 12.5, color: 'FFFFFF', bullet: true, spaceAfter: 8 },
        { text: 'Deterministic QC Gate blocks banned buzzwords, placeholder leaks, and long dashes.', fontSize: 12.5, color: 'D4D4D4', bullet: true, spaceAfter: 8 },
        { text: '3D Brand Brain separates verified product facts from tight voice rules with 1-click Revert.', fontSize: 12.5, color: 'D4D4D4', bullet: true },
      ],
    },
    {
      id: 63,
      name: 'NextStepsCard',
      x: 6.8,
      y: 3.35,
      w: 5.9,
      h: 3.35,
      fillHex: '0C0C0C',
      borderHex: '262626',
      paragraphs: [
        { text: 'NEXT 30-DAY EXECUTION LOOP', fontSize: 10, bold: true, color: '8A8A8A', spaceAfter: 10 },
        { text: 'Step 1: Lock Logo & Visual Kit references for Art Director consistency.', fontSize: 12.5, color: 'FFFFFF', bullet: true, spaceAfter: 8 },
        { text: 'Step 2: Launch initial 2-Week Calendar Sprint across selected buckets, then expand to full month.', fontSize: 12.5, color: 'D4D4D4', bullet: true, spaceAfter: 8 },
        { text: 'Step 3: Review 3-day Trend Radar proposals and publish directly to LinkedIn and Meta.', fontSize: 12.5, color: 'D4D4D4', bullet: true },
      ],
    },
    footerShape(cleanName, 7, totalSlides),
  ])

  const zip = new JSZip()

  // [Content_Types].xml
  const slideOverrides = slides
    .map(
      (_, i) =>
        `  <Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`
    )
    .join('\n')

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
  <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
  <Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
${slideOverrides}
</Types>`
  )

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`
  )

  const slideRelEntries = slides
    .map(
      (_, i) =>
        `  <Relationship Id="rId${i + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`
    )
    .join('\n')

  zip.file(
    'ppt/_rels/presentation.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>
${slideRelEntries}
</Relationships>`
  )

  const sldIdLst = slides
    .map((_, i) => `    <p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`)
    .join('\n')

  zip.file(
    'ppt/presentation.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
  <p:sldIdLst>
${sldIdLst}
  </p:sldIdLst>
  <p:sldSz cx="${SLIDE_W}" cy="${SLIDE_H}"/>
  <p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>`
  )

  zip.file(
    'ppt/slideMasters/_rels/slideMaster1.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>`
  )

  zip.file(
    'ppt/slideMasters/slideMaster1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg><p:bgPr><a:solidFill><a:srgbClr val="000000"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
    </p:spTree>
  </p:cSld>
  <p:clrMap bg1="dk1" tx1="lt1" bg2="dk2" tx2="lt2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
  <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
</p:sldMaster>`
  )

  zip.file(
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
</Relationships>`
  )

  zip.file(
    'ppt/slideLayouts/slideLayout1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1">
  <p:cSld name="Blank">
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sldLayout>`
  )

  zip.file(
    'ppt/theme/theme1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="BLANC Monochrome">
  <a:themeElements>
    <a:clrScheme name="BLANC">
      <a:dk1><a:srgbClr val="000000"/></a:dk1>
      <a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>
      <a:dk2><a:srgbClr val="141414"/></a:dk2>
      <a:lt2><a:srgbClr val="E5E5E5"/></a:lt2>
      <a:accent1><a:srgbClr val="FFFFFF"/></a:accent1>
      <a:accent2><a:srgbClr val="34D399"/></a:accent2>
      <a:accent3><a:srgbClr val="F87171"/></a:accent3>
      <a:accent4><a:srgbClr val="A3A3A3"/></a:accent4>
      <a:accent5><a:srgbClr val="525252"/></a:accent5>
      <a:accent6><a:srgbClr val="262626"/></a:accent6>
      <a:hlink><a:srgbClr val="FFFFFF"/></a:hlink>
      <a:folHlink><a:srgbClr val="A3A3A3"/></a:folHlink>
    </a:clrScheme>
    <a:fontScheme name="BLANC">
      <a:majorFont><a:latin typeface="Helvetica Neue"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>
      <a:minorFont><a:latin typeface="Helvetica Neue"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont>
    </a:fontScheme>
    <a:fmtScheme name="BLANC">
      <a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>
      <a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>
      <a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>
      <a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>
    </a:fmtScheme>
  </a:themeElements>
</a:theme>`
  )

  slides.forEach((shapes, idx) => {
    const n = idx + 1
    zip.file(`ppt/slides/slide${n}.xml`, buildSlideXml(shapes))
    zip.file(
      `ppt/slides/_rels/slide${n}.xml.rels`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
</Relationships>`
    )
  })

  return await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}
