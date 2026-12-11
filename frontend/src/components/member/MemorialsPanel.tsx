import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Avatar } from '../common/Avatar'
import { describeBlood, findKinship } from '../../lib/kinship'
import { ancestorEntries, buildMemorialsIcs, type AncestorEntry, formatDM, formatSolar, upcomingMemorials } from '../../lib/memorial'
import type { Member } from '../../types/models'

interface MemorialsPanelProps {
  members: Member[]
  /** The signed-in person's own profile, if linked; enables the "my ancestors only" filter. */
  myMember: Member | null
  onSelectMember: (member: Member) => void
  onClose: () => void
}

/** Parents, grandparents, great-grandparents and great-great-grandparents. */
const ANCESTOR_GENERATIONS = 4
const ANCESTORS_ONLY_KEY = 'memorialsAncestorsOnly'

/** How many years of anniversaries the .ics download covers. */
const ICS_YEARS = 5

const DAY_MS = 24 * 60 * 60 * 1000

export function MemorialsPanel({ members, myMember, onSelectMember, onClose }: MemorialsPanelProps) {
  const { t, i18n } = useTranslation()
  // On by default (and remembered) — most people only hold giỗ for their own direct ancestors.
  const [ancestorsOnly, setAncestorsOnly] = useState(() => localStorage.getItem(ANCESTORS_ONLY_KEY) !== 'false')
  const now = new Date()
  const filterActive = ancestorsOnly && myMember != null
  const entries = useMemo(
    () => (myMember ? ancestorEntries(members, myMember, ANCESTOR_GENERATIONS) : []),
    [members, myMember],
  )
  const ancestors = useMemo(() => entries.map((e) => e.member), [entries])
  const entryById = useMemo(() => new Map(entries.map((e) => [e.member.id, e])), [entries])
  const shownMembers = filterActive ? ancestors : members
  const memorials = upcomingMemorials(shownMembers, now)
  // Ancestors nobody has recorded a death date for yet — closest generation first. (A parent
  // may simply still be alive, so this is "not recorded", not "forgotten".)
  const missing = filterActive ? ancestors.filter((m) => !m.deathDate) : []

  /** "Step-mother", "Paternal step-grandfather", "Bà nội kế", ... for the other spouse of one
   * of my ancestors. */
  function stepRelationOf(entry: AncestorEntry, member: Member): string | null {
    if (!myMember || !member.gender) return null
    const vi = i18n.language.startsWith('vi')
    // Which parent's side: the first step up from me towards the ancestor they're married to.
    const via = findKinship(members, myMember.id, entry.viaId)
    const parentId = via.kind === 'blood' ? via.blood.pathA[1] : undefined
    const side = members.find((m) => m.id === parentId)?.gender === 'male' ? 'paternal' : members.find((m) => m.id === parentId)?.gender === 'female' ? 'maternal' : null
    const key = `memorial.step.${member.gender}${entry.generation}`
    // Vietnamese grandparents are named by side (ông nội kế / ông ngoại kế).
    let label = vi && entry.generation === 2 ? t(`${key}.${side ?? 'other'}`) : t(key)
    if (side && entry.generation >= (vi ? 3 : 2)) label = t(`memorial.${side}`, { relation: label })
    return label.charAt(0).toUpperCase() + label.slice(1)
  }

  /** How this person is related to the signed-in member ("grandmother", "bà nội", ...), for
   * blood relatives only. */
  function relationOf(member: Member): string | null {
    if (!myMember || member.id === myMember.id) return null
    const entry = entryById.get(member.id)
    if (entry?.isStep) return stepRelationOf(entry, member)
    const kinship = findKinship(members, myMember.id, member.id)
    if (kinship.kind !== 'blood') return null
    let label = describeBlood(kinship.blood, members, myMember.id, member.id, i18n.language)
    if (!label) return null
    // Say which parent's side a relative is on: the first step up from me towards them goes
    // through my father or my mother. Parents need no side, and Vietnamese already carries it
    // in the word itself for grandparents (ông nội, bà ngoại) and uncles/aunts (chú, cậu, dì).
    const vi = i18n.language.startsWith('vi')
    const { stepsA, stepsB, pathA } = kinship.blood
    const needsSide = stepsB === 0 ? stepsA >= (vi ? 3 : 2) : !vi && stepsA >= 2
    const parent = needsSide ? members.find((m) => m.id === pathA[1]) : undefined
    if (parent?.gender) {
      label = t(parent.gender === 'male' ? 'memorial.paternal' : 'memorial.maternal', { relation: label })
    }
    return label.charAt(0).toUpperCase() + label.slice(1)
  }

  function toggleAncestorsOnly(checked: boolean) {
    setAncestorsOnly(checked)
    localStorage.setItem(ANCESTORS_ONLY_KEY, String(checked))
  }
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())

  function daysUntil(solar: { day: number; month: number; year: number }): number {
    return Math.round((Date.UTC(solar.year, solar.month - 1, solar.day) - todayUtc) / DAY_MS)
  }

  function whenLabel(days: number): string {
    if (days === 0) return t('memorial.today')
    if (days === 1) return t('memorial.tomorrow')
    return t('memorial.inDays', { count: days })
  }

  function download() {
    const ics = buildMemorialsIcs(shownMembers, now, ICS_YEARS, {
      calendarName: t('memorial.calendarName'),
      summary: (name, years) =>
        years != null && years > 0 ? t('memorial.eventTitleYears', { name, count: years }) : t('memorial.eventTitle', { name }),
      description: (lunarDate) => t('memorial.eventLunar', { date: lunarDate }),
    })
    const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'gio.ics'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="member-detail-panel memorials-panel">
      <button type="button" className="panel-close" onClick={onClose}>×</button>
      <h2>{t('memorial.title')}</h2>
      {myMember && (
        <label className="checkbox-label memorials-filter">
          <input type="checkbox" checked={ancestorsOnly} onChange={(e) => toggleAncestorsOnly(e.target.checked)} />
          {t('memorial.ancestorsOnly')}
        </label>
      )}
      {memorials.length === 0 ? (
        <p className="trash-empty">{t(filterActive ? 'memorial.emptyAncestors' : 'memorial.empty')}</p>
      ) : (
        <>
          <button type="button" className="memorials-download" onClick={download}>{t('memorial.download')}</button>
          <ul className="memorial-list">
            {memorials.map((m) => (
              <li key={m.member.id}>
                <button type="button" className="memorial-row" onClick={() => onSelectMember(m.member)}>
                  <Avatar name={m.member.fullName} photoUrl={m.member.photoUrl} size={36} />
                  <span className="memorial-info">
                    <span className="memorial-title">
                      <span className="memorial-name">{m.member.fullName}</span>
                      {relationOf(m.member) && <span className="memorial-relation">{relationOf(m.member)}</span>}
                    </span>
                    <span className="memorial-dates">
                      <span className="memorial-solar">{formatSolar(m.solar)}</span>
                      {` · ${t('memorial.lunarDay', { date: formatDM(m.lunar.day, m.lunar.month) })}`}
                      {m.yearsSince != null && m.yearsSince > 0 && ` · ${t('memorial.years', { count: m.yearsSince })}`}
                    </span>
                  </span>
                  <span className={`memorial-when${daysUntil(m.solar) <= 7 ? ' memorial-when-soon' : ''}`}>{whenLabel(daysUntil(m.solar))}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {missing.length > 0 && (
        <section className="memorial-missing">
          <h3>{t('memorial.missingTitle', { count: missing.length })}</h3>
          <p className="memorial-missing-hint">{t('memorial.missingHint')}</p>
          <ul className="memorial-list">
            {missing.map((member) => (
              <li key={member.id}>
                <button type="button" className="memorial-row memorial-row-missing" onClick={() => onSelectMember(member)}>
                  <Avatar name={member.fullName} photoUrl={member.photoUrl} size={36} />
                  <span className="memorial-info">
                    <span className="memorial-title">
                      <span className="memorial-name">{member.fullName}</span>
                      {relationOf(member) && <span className="memorial-relation">{relationOf(member)}</span>}
                    </span>
                  </span>
                  <span className="memorial-when">{t('memorial.addDate')}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
