import type { Member, PartialDate } from '../types/models'
import { lunarToSolar, solarToLunar, type LunarDate, type SolarDate } from './lunar'

/** Plain `d/m/yyyy` (or `d/m` without a year) — no locale, matches how the app writes death dates. */
export function formatDM(day: number, month: number, year?: number | null): string {
  return year != null ? `${day}/${month}/${year}` : `${day}/${month}`
}

export function formatSolar(d: SolarDate): string {
  return formatDM(d.day, d.month, d.year)
}

export function formatLunar(d: Pick<LunarDate, 'day' | 'month' | 'year'>): string {
  return formatDM(d.day, d.month, d.year)
}

/** For a *lunar* death date with a known year: the actual solar date of the death.
 * `null` if the date is not lunar, has no year, or doesn't exist on the lunar calendar. */
export function deathSolarEquivalent(date: PartialDate): SolarDate | null {
  if (!date.isLunar || date.year == null) return null
  return lunarToSolar(date.day, date.month, date.year, date.isLeapMonth)
}

/** True when a lunar death date with a year can't be mapped to any real day — used by the
 * edit form to flag typos such as day 30 in a 29-day month. */
export function isImpossibleLunarDate(date: PartialDate): boolean {
  if (!date.isLunar || date.year == null) return false
  return lunarToSolar(date.day, date.month, date.year, date.isLeapMonth) === null
}

export interface Memorial {
  member: Member
  /** Solar day of this occurrence of the death anniversary. */
  solar: SolarDate
  /** The same day on the lunar calendar. */
  lunar: LunarDate
  /** Whole years since the death, when the death year is known. */
  yearsSince: number | null
}

function utcDay(d: SolarDate): number {
  return Date.UTC(d.year, d.month - 1, d.day)
}

function todaySolar(from: Date): SolarDate {
  return { day: from.getDate(), month: from.getMonth() + 1, year: from.getFullYear() }
}

/** The first solar day on or after `from` on which this death anniversary falls. A lunar
 * anniversary is held in the regular (non-leap) month, on the 29th when the 30th doesn't
 * exist that year; a solar one is simply the same day and month (29 Feb → 28 Feb). */
export function nextAnniversary(date: PartialDate, from: Date): SolarDate | null {
  const today = todaySolar(from)
  const todayUtc = utcDay(today)
  for (let year = today.year - 1; year <= today.year + 2; year++) {
    let solar: SolarDate | null
    if (date.isLunar) {
      solar = lunarToSolar(date.day, date.month, year, false) ?? (date.day === 30 ? lunarToSolar(29, date.month, year, false) : null)
    } else {
      const feb29 = date.month === 2 && date.day === 29
      const leap = new Date(year, 1, 29).getMonth() === 1
      solar = { day: feb29 && !leap ? 28 : date.day, month: date.month, year }
    }
    if (solar && utcDay(solar) >= todayUtc) return solar
  }
  return null
}

/** Every member's next death anniversary, soonest first. Members with no recorded death
 * date are skipped. */
export function upcomingMemorials(members: Member[], from: Date): Memorial[] {
  const out: Memorial[] = []
  for (const member of members) {
    const date = member.deathDate
    if (!date) continue
    const solar = nextAnniversary(date, from)
    if (!solar) continue
    const lunar = solarToLunar(solar.day, solar.month, solar.year)
    // For a lunar date the death year is a lunar year; for a solar one it's the solar year.
    const thisYear = date.isLunar ? lunar.year : solar.year
    out.push({ member, solar, lunar, yearsSince: date.year != null ? thisYear - date.year : null })
  }
  return out.sort((a, b) => utcDay(a.solar) - utcDay(b.solar) || a.member.fullName.localeCompare(b.member.fullName))
}

export interface AncestorEntry {
  member: Member
  /** 1 = parent, 2 = grandparent, ... For a step-ancestor, the generation of the blood
   * ancestor they're married to. */
  generation: number
  /** A spouse of a blood ancestor who isn't a blood ancestor themself (step-mother, ...). */
  isStep: boolean
  /** The blood ancestor this entry is (or, for a step-ancestor, is married to). */
  viaId: string
}

/** `member`'s direct ancestors up to `maxGenerations` back (1 = parents, 2 = grandparents,
 * 3 = great-grandparents, 4 = great-great-grandparents), closest generation first, each
 * followed by any step-ancestors — the other spouses of those ancestors who aren't also
 * ancestors of `member` (a step-mother is the parent's other spouse, and so on). No in-laws. */
export function ancestorEntries(members: Member[], member: Member, maxGenerations: number): AncestorEntry[] {
  const byId = new Map(members.map((m) => [m.id, m]))
  const seen = new Set<string>([member.id])
  const blood: AncestorEntry[] = []
  let frontier = [member]
  for (let generation = 1; generation <= maxGenerations; generation++) {
    const next: Member[] = []
    for (const person of frontier) {
      for (const parentId of person.parentIds) {
        const parent = byId.get(parentId)
        if (!parent || seen.has(parent.id)) continue
        seen.add(parent.id)
        blood.push({ member: parent, generation, isStep: false, viaId: parent.id })
        next.push(parent)
      }
    }
    frontier = next
  }
  const bloodIds = new Set(blood.map((e) => e.member.id))
  const steps: AncestorEntry[] = []
  for (const entry of blood) {
    const spouseIds = new Set(entry.member.spouseIds)
    for (const m of members) if (m.spouseIds.includes(entry.member.id)) spouseIds.add(m.id)
    for (const id of spouseIds) {
      const spouse = byId.get(id)
      if (!spouse || bloodIds.has(spouse.id) || spouse.id === member.id || seen.has(spouse.id)) continue
      seen.add(spouse.id)
      steps.push({ member: spouse, generation: entry.generation, isStep: true, viaId: entry.member.id })
    }
  }
  return [...blood, ...steps].sort((a, b) => a.generation - b.generation || Number(a.isStep) - Number(b.isStep))
}

// ---- .ics export -----------------------------------------------------------------

function icsDate(d: SolarDate): string {
  return `${d.year}${String(d.month).padStart(2, '0')}${String(d.day).padStart(2, '0')}`
}

function icsEscape(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/;/g, '\\;').replace(/,/g, '\\,')
}

/** RFC 5545 asks for lines of at most 75 octets, continued with a leading space. */
function icsFold(line: string): string {
  const encoder = new TextEncoder()
  const chunks: string[] = []
  let current = ''
  let bytes = 0
  for (const ch of line) {
    const size = encoder.encode(ch).length
    if (bytes + size > (chunks.length === 0 ? 75 : 74)) {
      chunks.push(current)
      current = ''
      bytes = 0
    }
    current += ch
    bytes += size
  }
  chunks.push(current)
  return chunks.join('\r\n ')
}

export interface IcsLabels {
  calendarName: string
  /** Event title for one person's anniversary. */
  summary: (name: string, yearsSince: number | null) => string
  /** Event body: the lunar date it falls on. */
  description: (lunarDate: string) => string
}

/** A calendar file with every member's death anniversary for `years` years starting from
 * `from`. Lunar anniversaries move around the solar calendar, so each year is its own
 * all-day event rather than one recurring rule. */
export function buildMemorialsIcs(members: Member[], from: Date, years: number, labels: IcsLabels): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Gia Pha//Memorial anniversaries//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${icsEscape(labels.calendarName)}`]
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')
  const horizon = from.getFullYear() + years
  for (const member of members) {
    const date = member.deathDate
    if (!date) continue
    let cursor = from
    for (let guard = 0; guard < years + 2; guard++) {
      const solar = nextAnniversary(date, cursor)
      if (!solar || solar.year >= horizon) break
      const lunar = solarToLunar(solar.day, solar.month, solar.year)
      const thisYear = date.isLunar ? lunar.year : solar.year
      const yearsSince = date.year != null ? thisYear - date.year : null
      const end = new Date(Date.UTC(solar.year, solar.month - 1, solar.day + 1))
      const endStr = icsDate({ day: end.getUTCDate(), month: end.getUTCMonth() + 1, year: end.getUTCFullYear() })
      lines.push(
        'BEGIN:VEVENT',
        `UID:giapha-${member.id}-${icsDate(solar)}@giapha`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${icsDate(solar)}`,
        `DTEND;VALUE=DATE:${endStr}`,
        `SUMMARY:${icsEscape(labels.summary(member.fullName, yearsSince))}`,
        `DESCRIPTION:${icsEscape(labels.description(formatDM(lunar.day, lunar.month)))}`,
        'TRANSP:TRANSPARENT',
        'END:VEVENT',
      )
      cursor = new Date(solar.year, solar.month - 1, solar.day + 1)
    }
  }
  lines.push('END:VCALENDAR')
  return lines.map(icsFold).join('\r\n') + '\r\n'
}
