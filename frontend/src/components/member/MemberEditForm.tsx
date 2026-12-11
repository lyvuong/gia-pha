import { useRef, useState, type ChangeEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { addMember, updateMember } from '../../hooks/useMembers'
import { NAME_LABELS, type Education, type Member, type NameEntry, type NewMember, type PartialDate } from '../../types/models'
import { solarToLunar } from '../../lib/lunar'
import { deathSolarEquivalent, formatLunar, formatSolar } from '../../lib/memorial'
import { Markdown } from '../common/Markdown'
import { TrashIcon } from '../common/icons'
import { PhotoUploader } from './PhotoUploader'

interface MemberEditFormProps {
  giaPhaId: string
  member: Member | null
  members: Member[]
  currentUid: string
  /** Pre-fills fields (e.g. generation/parentIds/spouseIds) when adding via a relationship picker. Ignored if `member` is set. */
  initialDraft?: Partial<NewMember>
  onSaved: (memberId: string) => void
  onCancel: () => void
}

/** Larger files are almost certainly not a biography; also keeps the member document small. */
const MAX_BIO_FILE_BYTES = 200 * 1024

function emptyDraft(overrides?: Partial<NewMember>): NewMember {
  return {
    fullName: '',
    names: [],
    photoUrl: null,
    gender: null,
    generation: 1,
    birthDate: null,
    deathDate: null,
    placeOfBirth: '',
    queQuan: '',
    parentIds: [],
    spouseIds: [],
    siblingOrder: null,
    notes: '',
    education: [],
    occupation: null,
    achievements: [],
    stories: [],
    bioOverride: null,
    ...overrides,
  }
}


export function MemberEditForm({ giaPhaId, member, members, currentUid, initialDraft, onSaved, onCancel }: MemberEditFormProps) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState<NewMember>(
    member
      ? {
          fullName: member.fullName,
          names: member.names,
          photoUrl: member.photoUrl,
          gender: member.gender,
          generation: member.generation,
          birthDate: member.birthDate,
          deathDate: member.deathDate,
          placeOfBirth: member.placeOfBirth,
          queQuan: member.queQuan,
          parentIds: member.parentIds,
          spouseIds: member.spouseIds,
          siblingOrder: member.siblingOrder,
          notes: member.notes,
          education: member.education,
          occupation: member.occupation,
          achievements: member.achievements,
          stories: member.stories,
          bioOverride: member.bioOverride,
        }
      : emptyDraft(initialDraft),
  )
  const [saving, setSaving] = useState(false)
  const [previewingBio, setPreviewingBio] = useState(false)
  const [bioImportError, setBioImportError] = useState<string | null>(null)
  const bioFileInput = useRef<HTMLInputElement | null>(null)

  // The death date's day/month/year are edited as three separate text fields (year
  // optional — see `PartialDate`) rather than bound directly to `draft.deathDate`, so a
  // day typed before its month doesn't get silently discarded just because the date
  // isn't complete yet; `syncDeathDate` recomputes the real `draft.deathDate` (null
  // unless both day and month are filled in) after every keystroke.
  const initialDeathDate = member?.deathDate ?? null
  const [deathDay, setDeathDay] = useState(initialDeathDate ? String(initialDeathDate.day) : '')
  const [deathMonth, setDeathMonth] = useState(initialDeathDate ? String(initialDeathDate.month) : '')
  const [deathYear, setDeathYear] = useState(initialDeathDate?.year != null ? String(initialDeathDate.year) : '')
  const [deathIsLunar, setDeathIsLunar] = useState(initialDeathDate?.isLunar ?? false)
  const [deathIsLeap, setDeathIsLeap] = useState(initialDeathDate?.isLeapMonth ?? false)

  // Live cross-calendar hint under the death date, and a flag for lunar dates that can't exist.
  let deathHint: { text: string; error: boolean } | null = null
  const deathYearKnown = draft.deathDate?.year ?? null
  if (draft.deathDate && deathYearKnown != null) {
    const dd = draft.deathDate
    if (dd.isLunar) {
      const solar = deathSolarEquivalent(dd)
      deathHint = solar
        ? { text: t('member.deathSolarHint', { date: formatSolar(solar) }), error: false }
        : { text: t('member.impossibleLunarDate'), error: true }
    } else if (new Date(deathYearKnown, dd.month - 1, dd.day).getMonth() === dd.month - 1) {
      deathHint = { text: t('member.deathLunarHint', { date: formatLunar(solarToLunar(dd.day, dd.month, deathYearKnown)) }), error: false }
    }
  }

  const otherMembers = members.filter((m) => m.id !== member?.id)
  // A parent, spouse, and child are mutually exclusive relationships — cross out
  // whichever's already picked in the other field so the two lists (often near-identical
  // for a small tree) can't be confused for one another, and so a parent can't
  // accidentally be selected as a spouse or vice versa.
  const childIds = new Set(member ? members.filter((m) => m.parentIds.includes(member.id)).map((m) => m.id) : [])
  // A person has exactly 2 biological parents, so once 2 are picked the field is full —
  // stops the exact mistake that once linked a child to 3 of their father's wives at once.
  const parentCandidates =
    draft.parentIds.length >= 2
      ? []
      : otherMembers.filter((m) => !draft.spouseIds.includes(m.id) && !childIds.has(m.id) && !draft.parentIds.includes(m.id))
  const spouseCandidates = otherMembers.filter((m) => !draft.parentIds.includes(m.id) && !childIds.has(m.id) && !draft.spouseIds.includes(m.id))

  function updateField<K extends keyof NewMember>(key: K, value: NewMember[K]) {
    setDraft((d) => ({ ...d, [key]: value }))
  }

  /** Loads a Markdown/text file into the biography: replaces it when empty, else appends below it. */
  async function importBioFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = '' // so choosing the same file again still fires a change
    if (!file) return
    setBioImportError(null)
    if (file.size > MAX_BIO_FILE_BYTES) {
      setBioImportError(t('member.bioFileTooLarge', { kb: MAX_BIO_FILE_BYTES / 1024 }))
      return
    }
    try {
      const text = (await file.text()).trim()
      if (!text) return
      setDraft((d) => ({ ...d, bioOverride: d.bioOverride ? `${d.bioOverride}\n\n${text}` : text }))
    } catch {
      setBioImportError(t('member.bioFileReadFailed'))
    }
  }

  function syncDeathDate(day: string, month: string, year: string, isLunar: boolean, isLeap: boolean) {
    const d = Number(day)
    const m = Number(month)
    const y = year ? Number(year) : null
    const next: PartialDate | null = d && m ? { day: d, month: m, year: y, isLunar, isLeapMonth: isLunar && y != null && isLeap } : null
    updateField('deathDate', next)
  }

  function addRelation(field: 'parentIds' | 'spouseIds', id: string) {
    setDraft((d) => (d[field].includes(id) ? d : { ...d, [field]: [...d[field], id] }))
  }

  function removeRelation(field: 'parentIds' | 'spouseIds', id: string) {
    setDraft((d) => ({ ...d, [field]: d[field].filter((existingId) => existingId !== id) }))
  }

  function updateNameRow(index: number, patch: Partial<NameEntry>) {
    setDraft((d) => ({
      ...d,
      names: d.names.map((n, i) => (i === index ? { ...n, ...patch } : n)),
    }))
  }

  function addNameRow() {
    setDraft((d) => ({ ...d, names: [...d.names, { label: NAME_LABELS[0], value: '' }] }))
  }

  function removeNameRow(index: number) {
    setDraft((d) => ({ ...d, names: d.names.filter((_, i) => i !== index) }))
  }

  function updateEducationRow(index: number, patch: Partial<Education>) {
    setDraft((d) => ({
      ...d,
      education: d.education.map((e, i) => (i === index ? { ...e, ...patch } : e)),
    }))
  }

  function addEducationRow() {
    setDraft((d) => ({ ...d, education: [...d.education, { school: '', degree: '' }] }))
  }

  function removeEducationRow(index: number) {
    setDraft((d) => ({ ...d, education: d.education.filter((_, i) => i !== index) }))
  }

  function updateAchievements(text: string) {
    updateField(
      'achievements',
      text.split('\n').map((s) => s.trim()).filter(Boolean),
    )
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!draft.fullName.trim()) return
    setSaving(true)
    try {
      if (member) {
        await updateMember(giaPhaId, member.id, draft, currentUid)
        onSaved(member.id)
      } else {
        const id = await addMember(giaPhaId, draft, currentUid)
        onSaved(id)
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="member-edit-form" onSubmit={handleSubmit}>
      <label>
        {t('member.fullName')}
        <input
          value={draft.fullName}
          onChange={(e) => updateField('fullName', e.target.value)}
          required
        />
      </label>

      <label>
        {t('member.gender')}
        <select
          value={draft.gender ?? ''}
          onChange={(e) => updateField('gender', (e.target.value || null) as NewMember['gender'])}
        >
          <option value="">{t('member.genderUnspecified')}</option>
          <option value="male">{t('member.male')}</option>
          <option value="female">{t('member.female')}</option>
        </select>
      </label>

      <fieldset>
        <legend>{t('member.otherNames')}</legend>
        {draft.names.map((entry, i) => (
          <div key={i} className="name-row">
            <select
              value={entry.label}
              onChange={(e) => updateNameRow(i, { label: e.target.value as NameEntry['label'] })}
            >
              {NAME_LABELS.map((label) => (
                <option key={label} value={label}>{t(`member.${label}`)}</option>
              ))}
            </select>
            <input
              value={entry.value}
              onChange={(e) => updateNameRow(i, { value: e.target.value })}
            />
            <button
              type="button"
              className="icon-button row-delete"
              onClick={() => removeNameRow(i)}
              title={t('member.delete')}
              aria-label={t('member.delete')}
            >
              <TrashIcon size={15} />
            </button>
          </div>
        ))}
        <button type="button" onClick={addNameRow}>+ {t('member.otherNames')}</button>
      </fieldset>

      {member && (
        <PhotoUploader
          giaPhaId={giaPhaId}
          memberId={member.id}
          memberName={draft.fullName}
          photoUrl={draft.photoUrl}
          onUploaded={(url) => updateField('photoUrl', url)}
        />
      )}

      <label>
        {t('member.birthDate')}
        <input
          type="date"
          value={draft.birthDate ?? ''}
          onChange={(e) => updateField('birthDate', e.target.value || null)}
        />
      </label>

      <fieldset>
        <legend>{t('member.deathDate')}</legend>
        <div className="death-date-row">
          <input
            type="number"
            min={1}
            max={31}
            placeholder={t('member.day')}
            value={deathDay}
            onChange={(e) => {
              setDeathDay(e.target.value)
              syncDeathDate(e.target.value, deathMonth, deathYear, deathIsLunar, deathIsLeap)
            }}
          />
          <input
            type="number"
            min={1}
            max={12}
            placeholder={t('member.month')}
            value={deathMonth}
            onChange={(e) => {
              setDeathMonth(e.target.value)
              syncDeathDate(deathDay, e.target.value, deathYear, deathIsLunar, deathIsLeap)
            }}
          />
          <input
            type="number"
            placeholder={t('member.yearOptional')}
            value={deathYear}
            onChange={(e) => {
              setDeathYear(e.target.value)
              syncDeathDate(deathDay, deathMonth, e.target.value, deathIsLunar, deathIsLeap)
            }}
          />
        </div>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={deathIsLunar}
            onChange={(e) => {
              setDeathIsLunar(e.target.checked)
              syncDeathDate(deathDay, deathMonth, deathYear, e.target.checked, deathIsLeap)
            }}
          />
          {t('member.lunarCalendar')}
        </label>
        {deathIsLunar && deathYear && (
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={deathIsLeap}
              onChange={(e) => {
                setDeathIsLeap(e.target.checked)
                syncDeathDate(deathDay, deathMonth, deathYear, deathIsLunar, e.target.checked)
              }}
            />
            {t('member.leapMonth')}
          </label>
        )}
        {deathHint && <p className={`death-date-hint${deathHint.error ? ' death-date-hint-error' : ''}`}>{deathHint.text}</p>}
      </fieldset>

      <label>
        {t('member.placeOfBirth')}
        <input value={draft.placeOfBirth} onChange={(e) => updateField('placeOfBirth', e.target.value)} />
      </label>

      <label>
        {t('member.queQuan')}
        <input value={draft.queQuan} onChange={(e) => updateField('queQuan', e.target.value)} />
      </label>

      <label>
        {t('member.occupation')}
        <input
          value={draft.occupation ?? ''}
          onChange={(e) => updateField('occupation', e.target.value || null)}
        />
      </label>

      <fieldset>
        <legend>{t('member.education')}</legend>
        {draft.education.map((edu, i) => (
          <div key={i} className="education-row">
            <input
              placeholder="Degree"
              value={edu.degree ?? ''}
              onChange={(e) => updateEducationRow(i, { degree: e.target.value })}
            />
            <input
              placeholder="School"
              value={edu.school ?? ''}
              onChange={(e) => updateEducationRow(i, { school: e.target.value })}
            />
            <button
              type="button"
              className="icon-button row-delete"
              onClick={() => removeEducationRow(i)}
              title={t('member.delete')}
              aria-label={t('member.delete')}
            >
              <TrashIcon size={15} />
            </button>
          </div>
        ))}
        <button type="button" onClick={addEducationRow}>+ {t('member.education')}</button>
      </fieldset>

      <label>
        {t('member.achievements')}
        <textarea
          value={draft.achievements.join('\n')}
          onChange={(e) => updateAchievements(e.target.value)}
          rows={3}
          placeholder="One per line"
        />
      </label>

      <label>
        {t('member.notes')}
        <textarea value={draft.notes} onChange={(e) => updateField('notes', e.target.value)} rows={2} />
      </label>

      <div className="relation-field">
        <span className="relation-field-label">{t('member.parents')}</span>
        <div className="relation-chips">
          {draft.parentIds.map((id) => {
            const m = members.find((mm) => mm.id === id)
            if (!m) return null
            return (
              <span key={id} className="relation-chip">
                {m.fullName}
                <button type="button" onClick={() => removeRelation('parentIds', id)} aria-label={t('member.delete')}>
                  ×
                </button>
              </span>
            )
          })}
        </div>
        {parentCandidates.length > 0 && (
          <select
            value=""
            onChange={(e) => {
              if (e.target.value) addRelation('parentIds', e.target.value)
            }}
          >
            <option value="">{t('member.addParent')}</option>
            {parentCandidates.map((m) => (
              <option key={m.id} value={m.id}>{m.fullName}</option>
            ))}
          </select>
        )}
      </div>

      <div className="relation-field">
        <span className="relation-field-label">{t('member.spouses')}</span>
        <div className="relation-chips">
          {draft.spouseIds.map((id) => {
            const m = members.find((mm) => mm.id === id)
            if (!m) return null
            return (
              <span key={id} className="relation-chip">
                {m.fullName}
                <button type="button" onClick={() => removeRelation('spouseIds', id)} aria-label={t('member.delete')}>
                  ×
                </button>
              </span>
            )
          })}
        </div>
        {spouseCandidates.length > 0 && (
          <select
            value=""
            onChange={(e) => {
              if (e.target.value) addRelation('spouseIds', e.target.value)
            }}
          >
            <option value="">{t('member.addSpouse')}</option>
            {spouseCandidates.map((m) => (
              <option key={m.id} value={m.id}>{m.fullName}</option>
            ))}
          </select>
        )}
      </div>

      <div className="bio-field">
        <label>
          {t('member.bio')}
          {previewingBio && draft.bioOverride ? (
            <div className="member-bio member-bio-md bio-preview">
              <Markdown>{draft.bioOverride}</Markdown>
            </div>
          ) : (
            <textarea
              value={draft.bioOverride ?? ''}
              onChange={(e) => updateField('bioOverride', e.target.value || null)}
              rows={8}
              placeholder={t('member.bioOverridePlaceholder')}
            />
          )}
        </label>
        <p className="bio-hint">{t('member.bioHint')}</p>
        <div className="bio-actions">
          <input
            ref={bioFileInput}
            type="file"
            accept=".md,.markdown,.txt,text/markdown,text/plain"
            hidden
            onChange={importBioFile}
          />
          <button type="button" onClick={() => bioFileInput.current?.click()}>
            {t('member.bioImport')}
          </button>
          {draft.bioOverride && (
            <button type="button" onClick={() => setPreviewingBio((v) => !v)}>
              {previewingBio ? t('member.bioEdit') : t('member.bioPreview')}
            </button>
          )}
          {draft.bioOverride && (
            <button
              type="button"
              onClick={() => {
                setPreviewingBio(false)
                updateField('bioOverride', null)
              }}
            >
              {t('member.resetBio')}
            </button>
          )}
        </div>
        {bioImportError && <p className="error-text">{bioImportError}</p>}
      </div>

      <div className="form-actions">
        <button type="submit" disabled={saving}>{t('member.save')}</button>
        <button type="button" onClick={onCancel}>{t('member.cancel')}</button>
      </div>
    </form>
  )
}
