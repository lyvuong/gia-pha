import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Avatar } from '../common/Avatar'
import { buildMemorialsIcs, directAncestors, formatDM, formatSolar, upcomingMemorials } from '../../lib/memorial'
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
  const { t } = useTranslation()
  // On by default (and remembered) — most people only hold giỗ for their own direct ancestors.
  const [ancestorsOnly, setAncestorsOnly] = useState(() => localStorage.getItem(ANCESTORS_ONLY_KEY) !== 'false')
  const now = new Date()
  const filterActive = ancestorsOnly && myMember != null
  const shownMembers = filterActive ? directAncestors(members, myMember, ANCESTOR_GENERATIONS) : members
  const memorials = upcomingMemorials(shownMembers, now)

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
                    <span className="memorial-name">{m.member.fullName}</span>
                    <span className="memorial-dates">
                      {formatSolar(m.solar)} · {t('memorial.lunarDay', { date: formatDM(m.lunar.day, m.lunar.month) })}
                      {m.yearsSince != null && m.yearsSince > 0 && ` · ${t('memorial.years', { count: m.yearsSince })}`}
                    </span>
                  </span>
                  <span className="memorial-when">{whenLabel(daysUntil(m.solar))}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
