import { Fragment, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Avatar } from '../common/Avatar'
import { Markdown } from '../common/Markdown'
import { PlaceLink } from '../common/PlaceLink'
import { generateBio } from '../../lib/generateBio'
import { formatDate } from '../../lib/formatDate'
import { solarToLunar } from '../../lib/lunar'
import { formatDM, formatSolar, nextAnniversary } from '../../lib/memorial'
import { compareSiblingDisplayOrder, coSpouses, siblingGroupKey } from '../../lib/treeLayout'
import { trashMember, updateMember } from '../../hooks/useMembers'
import type { GiaPha, Member } from '../../types/models'
import { AddRelativeFlow } from './AddRelativeFlow'
import { MemberEditForm } from './MemberEditForm'
import { StoriesList } from './StoriesList'

interface MemberDetailPanelProps {
  giaPha: GiaPha
  member: Member
  members: Member[]
  currentUid: string
  editorNames: Record<string, string>
  onClose: () => void
  onDeleted: () => void
  onViewPedigree: () => void
  onViewDescendants: () => void
}

/** "Move earlier/later" controls for repositioning `member` within `group` (their full
 * siblings, or their share of a remarried spouse's several spouses — see `siblingKey` and
 * `coSpouses`). Shared by both so the two read and behave identically. */
function ReorderControl({ giaPhaId, currentUid, label, group, member }: { giaPhaId: string; currentUid: string; label: string; group: Member[]; member: Member }) {
  const { t } = useTranslation()
  const index = group.findIndex((m) => m.id === member.id)

  // Persists an explicit `siblingOrder` (0, 1, 2, ...) onto *every* member of `group` at
  // once — not just the two that swapped. Once any one of them has a manual order,
  // `compareBirthOrder` prefers it over `birthDate` for the whole group, so leaving the
  // others unset would let a random birth date reshuffle them right back around the two
  // that were just deliberately placed.
  async function move(direction: -1 | 1) {
    const targetIndex = index + direction
    if (targetIndex < 0 || targetIndex >= group.length) return
    const reordered = [...group]
    ;[reordered[index], reordered[targetIndex]] = [reordered[targetIndex], reordered[index]]
    await Promise.all(reordered.map((m, i) => updateMember(giaPhaId, m.id, { siblingOrder: i }, currentUid)))
  }

  return (
    <div className="sibling-order-actions">
      <span>{label}</span>
      <button type="button" onClick={() => move(-1)} disabled={index <= 0} aria-label={t('member.moveEarlier')} title={t('member.moveEarlier')}>
        ↑
      </button>
      <button type="button" onClick={() => move(1)} disabled={index >= group.length - 1} aria-label={t('member.moveLater')} title={t('member.moveLater')}>
        ↓
      </button>
    </div>
  )
}

/** A biography longer than this is tucked into a collapsible box. */
const LONG_BIO_CHARS = 300
const LONG_BIO_LINES = 5

export function MemberDetailPanel({ giaPha, member, members, currentUid, editorNames, onClose, onDeleted, onViewPedigree, onViewDescendants }:MemberDetailPanelProps) {
  const { t, i18n } = useTranslation()
  const [editing, setEditing] = useState(false)
  const [addingRelative, setAddingRelative] = useState(false)

  if (editing) {
    return (
      <div className="member-detail-panel">
        <MemberEditForm
          giaPhaId={giaPha.id}
          member={member}
          members={members}
          currentUid={currentUid}
          onSaved={() => setEditing(false)}
          onCancel={() => setEditing(false)}
        />
      </div>
    )
  }

  if (addingRelative) {
    return (
      <div className="member-detail-panel">
        <AddRelativeFlow
          giaPhaId={giaPha.id}
          anchor={member}
          members={members}
          currentUid={currentUid}
          onDone={() => setAddingRelative(false)}
        />
      </div>
    )
  }

  // A hand-written biography is Markdown; the auto-generated one is plain text.
  const bio = member.bioOverride || generateBio(member, t)
  const bioBlock = member.bioOverride ? (
    <div className="member-bio member-bio-md">
      <Markdown>{member.bioOverride}</Markdown>
    </div>
  ) : (
    bio && <p className="member-bio">{bio}</p>
  )
  const isLongBio = bio.length > LONG_BIO_CHARS || bio.split('\n').length > LONG_BIO_LINES
  const lastEditorName = editorNames[member.lastEditedBy] ?? member.lastEditedBy
  // Next death anniversary (giỗ) on the solar calendar, with its lunar date alongside.
  const nextGio = member.deathDate ? nextAnniversary(member.deathDate, new Date()) : null
  const nextGioLunar = nextGio ? solarToLunar(nextGio.day, nextGio.month, nextGio.year) : null

  // Full siblings, or, when one of `member`'s parents is one of a remarried anchor's
  // several spouses, every child of *any* of that anchor's spouses (see
  // `siblingGroupKey` — their trunk renders as one merged bar, so they're one combined
  // reorderable group too) — and, separately, every other spouse of a spouse `member`
  // shares with someone else (a remarried spouse's whole "stack"). Both in the same order
  // the tree itself renders them in, so "move up/down" here always matches what moves on
  // the tree, and each is only offered when there's more than one to reorder.
  const ownSiblingGroupKey = siblingGroupKey(member, members)
  const fullSiblings = ownSiblingGroupKey
    ? // The tree lays siblings out men-left/women-right, so only same-gender siblings can be
    // meaningfully reordered against each other.
    members.filter((m) => siblingGroupKey(m, members) === ownSiblingGroupKey && m.gender === member.gender).sort(compareSiblingDisplayOrder)
    : []
  const spouseGroup = coSpouses(member, members)

  async function handleDelete() {
    if (!confirm(t('member.trashConfirm', { name: member.fullName }))) return
    await trashMember(giaPha.id, member.id, currentUid)
    onDeleted()
  }

  return (
    <div className="member-detail-panel">
      <button type="button" className="panel-close" onClick={onClose}>×</button>
      <div className="member-detail-header">
        <Avatar name={member.fullName} photoUrl={member.photoUrl} size={80} />
        <h2>{member.fullName}</h2>
      </div>

      {bioBlock &&
        (isLongBio ? (
          // Collapsed by default; keyed so switching members doesn't carry the open state over.
          <details key={member.id} className="member-bio-collapsible">
            <summary>{t('member.bioToggle')}</summary>
            {bioBlock}
          </details>
        ) : (
          bioBlock
        ))}

      <dl>
        {member.gender && (
          <>
            <dt>{t('member.gender')}</dt>
            <dd>{t(`member.${member.gender}`)}</dd>
          </>
        )}
        {member.names.filter((n) => n.value).map((n, i) => (
          <Fragment key={i}>
            <dt>{t(`member.${n.label}`)}</dt>
            <dd>{n.value}</dd>
          </Fragment>
        ))}
        {nextGio && nextGioLunar && (
          <>
            <dt>{t('member.memorialLabel')}</dt>
            <dd>{t('member.memorialNext', { solar: formatSolar(nextGio), lunar: formatDM(nextGioLunar.day, nextGioLunar.month) })}</dd>
          </>
        )}
        {member.placeOfBirth && (
          <>
            <dt>{t('member.placeOfBirth')}</dt>
            <dd><PlaceLink text={member.placeOfBirth} /></dd>
          </>
        )}
        {member.queQuan && (
          <>
            <dt>{t('member.queQuan')}</dt>
            <dd><PlaceLink text={member.queQuan} /></dd>
          </>
        )}
        {member.notes && (
          <>
            <dt>{t('member.notes')}</dt>
            <dd>{member.notes}</dd>
          </>
        )}
      </dl>

      {member.lastEditedBy && (
        <p className="last-edited">
          {t('member.lastEditedBy', { name: lastEditorName, date: formatDate(member.lastEditedAt, i18n.language) })}
        </p>
      )}

      <div className="member-detail-actions">
        <button type="button" onClick={onViewPedigree}>{t('tree.viewPedigree')}</button>
        <button type="button" onClick={onViewDescendants}>{t('tree.viewDescendants')}</button>
        <button type="button" onClick={() => setEditing(true)}>{t('member.edit')}</button>
        <button type="button" onClick={() => setAddingRelative(true)}>{t('member.addRelativeShort')}</button>
        <button type="button" onClick={handleDelete}>{t('member.moveToTrash')}</button>
      </div>
      {fullSiblings.length > 1 && (
        <ReorderControl giaPhaId={giaPha.id} currentUid={currentUid} label={t('member.siblingOrder')} group={fullSiblings} member={member} />
      )}
      {spouseGroup.length > 1 && (
        <ReorderControl giaPhaId={giaPha.id} currentUid={currentUid} label={t('member.spouseOrder')} group={spouseGroup} member={member} />
      )}
      <StoriesList
        giaPhaId={giaPha.id}
        member={member}
        currentUid={currentUid}
        ownerUid={giaPha.ownerUid}
        editorNames={editorNames}
      />
    </div>
  )
}
