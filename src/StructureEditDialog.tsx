import { useState, type DragEvent, type FormEvent } from 'react'
import { activeMembers, orgsByDepartment, type Dataset } from './calc'
import {
  addDepartment,
  moveOrg,
  placeOrg,
  removeDepartment,
  removeOrg,
  renameDepartment,
  renameOrg,
  reorderDepartments,
  reorderOrgs,
} from './data'
import type { Org } from './types'
import { Dialog } from './ui'

const clean = (s: string) => s.trim().replace(/[\s\u3000]+/g, ' ')

/**
 * 部門・チームの編集。名前の変更、チームの部門の移動、↑↓での並べ替え、削除ができる。
 * 削除は無効化(isActive=false)で、在籍者がいるチーム・チームが残っている部門は削除できない。
 */
export function StructureEditDialog({
  data,
  onClose,
  onSaved,
}: {
  data: Dataset
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const groups = orgsByDepartment(data)
  const departments = groups.flatMap((g) => (g.department ? [g.department] : []))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [removing, setRemoving] = useState<string>()
  const [newDept, setNewDept] = useState('')
  // ドラッグ中のもの(部門かチーム)と、落とす場所
  const [drag, setDrag] = useState<{ kind: 'dept' | 'team'; id: string }>()
  const [over, setOver] = useState<{ id: string; after: boolean } | { into: string }>()
  const endDrag = () => {
    setDrag(undefined)
    setOver(undefined)
  }
  const half = (e: DragEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return e.clientY > r.top + r.height / 2
  }

  /** チームを部門 deptKey('' は部門なし)の、beforeId の前(after なら後ろ、無ければ末尾)へ置く */
  function dropTeam(teamId: string, deptKey: string, targetId?: string, after = false) {
    const org = data.orgs.find((o) => o.id === teamId)
    const target = groups.find((g) => (g.department?.id ?? '') === deptKey)
    if (!org) return
    const list = (target?.orgs ?? []).filter((o) => o.id !== teamId)
    const sameDept = (org.departmentId ?? '') === deptKey
    if (!sameDept && list.some((o) => o.name === org.name)) {
      setError(`移す先の部門にすでに「${org.name}」があります。先に名前を変えてください`)
      return
    }
    let at = targetId ? list.findIndex((o) => o.id === targetId) : list.length
    if (at < 0) at = list.length
    else if (targetId && after) at++
    const ids = list.map((o) => o.id)
    ids.splice(at, 0, teamId)
    const before = (target?.orgs ?? []).map((o) => o.id).join()
    if (sameDept && before === ids.join()) return
    const name = target?.department?.name ?? '部門なし'
    void run(
      () => placeOrg(teamId, deptKey || null, ids),
      sameDept ? 'チームの並び順を変えました' : `「${org.name}」を${name}へ移しました`,
    )
  }

  function dropDept(deptId: string, targetId: string, after: boolean) {
    const ids = departments.map((d) => d.id).filter((id) => id !== deptId)
    let at = ids.indexOf(targetId)
    if (at < 0) return
    if (after) at++
    ids.splice(at, 0, deptId)
    if (ids.join() === departments.map((d) => d.id).join()) return
    void run(() => reorderDepartments(ids), '部門の並び順を変えました')
  }

  // 部門の枠の上: 部門をドラッグ中なら前後へ、チームをドラッグ中ならその部門の末尾へ
  function onDeptDragOver(e: DragEvent<HTMLElement>, deptKey: string) {
    if (!drag) return
    if (drag.kind === 'dept') {
      if (!deptKey || deptKey === drag.id) return
      e.preventDefault()
      setOver({ id: deptKey, after: half(e) })
    } else {
      e.preventDefault()
      setOver({ into: deptKey })
    }
    e.dataTransfer.dropEffect = 'move'
  }
  function onDeptDrop(e: DragEvent<HTMLElement>, deptKey: string) {
    e.preventDefault()
    if (drag?.kind === 'dept' && over && 'id' in over) dropDept(drag.id, over.id, over.after)
    if (drag?.kind === 'team') dropTeam(drag.id, deptKey)
    endDrag()
  }
  // チームの行の上: チームをドラッグ中ならその行の前後へ
  function onTeamDragOver(e: DragEvent<HTMLElement>, teamId: string) {
    if (drag?.kind !== 'team') return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'move'
    setOver({ id: teamId, after: half(e) })
  }
  function onTeamDrop(e: DragEvent<HTMLElement>, deptKey: string, teamId: string) {
    if (drag?.kind !== 'team') return
    e.preventDefault()
    e.stopPropagation()
    if (drag.id !== teamId) dropTeam(drag.id, deptKey, teamId, over && 'id' in over ? over.after : false)
    endDrag()
  }
  const dropClass = (id: string) =>
    over && 'id' in over && over.id === id && drag?.id !== id ? (over.after ? ' drop-after' : ' drop-before') : ''

  async function run(action: () => Promise<void>, message: string): Promise<boolean> {
    setBusy(true)
    setError(undefined)
    try {
      await action()
      onSaved(message)
      return true
    } catch (err) {
      setError(`保存できませんでした。もう一度お試しください。(${(err as Error).message})`)
      return false
    } finally {
      setBusy(false)
    }
  }

  const swap = (ids: string[], i: number, d: -1 | 1) => {
    const next = [...ids]
    ;[next[i], next[i + d]] = [next[i + d], next[i]]
    return next
  }

  function renameDept(id: string, oldName: string, raw: string) {
    const n = clean(raw)
    if (!n) return Promise.resolve('部門名を入力してください')
    if (n === oldName) return Promise.resolve(undefined)
    if (departments.some((d) => d.id !== id && d.name === n)) return Promise.resolve(`部門「${n}」はすでにあります`)
    return run(() => renameDepartment(id, n), `部門名を「${n}」に変えました`).then(() => undefined)
  }

  function renameTeam(org: Org, siblings: Org[], raw: string) {
    const n = clean(raw)
    if (!n) return Promise.resolve('チーム名を入力してください')
    if (n === org.name) return Promise.resolve(undefined)
    if (siblings.some((o) => o.id !== org.id && o.name === n)) return Promise.resolve(`同じ部門に「${n}」があります`)
    return run(() => renameOrg(org.id, n), `チーム名を「${n}」に変えました`).then(() => undefined)
  }

  function move(org: Org, departmentId: string) {
    const target = groups.find((g) => (g.department?.id ?? '') === departmentId)
    const targetOrgs = target?.orgs ?? []
    if (targetOrgs.some((o) => o.name === org.name)) {
      setError(`移す先の部門にすでに「${org.name}」があります。先に名前を変えてください`)
      return
    }
    const order = Math.max(0, ...targetOrgs.map((o) => o.order ?? 0)) + 1
    const name = target?.department?.name ?? '部門なし'
    void run(() => moveOrg(org.id, departmentId || null, order), `「${org.name}」を${name}へ移しました`)
  }

  async function addDept(e: FormEvent) {
    e.preventDefault()
    const n = clean(newDept)
    if (!n) return setError('追加する部門名を入力してください')
    if (departments.some((d) => d.name === n)) return setError(`部門「${n}」はすでにあります`)
    const order = Math.max(0, ...departments.map((d) => d.order)) + 1
    if (await run(() => addDepartment(n, order), `部門「${n}」を追加しました`)) setNewDept('')
  }

  return (
    <Dialog title="部門・チームを編集" onClose={onClose} wide>
      <p className="hint">
        名前を書き換えて「保存」（または Enter）で変更します。<b>⋮⋮ をつかんでドラッグ</b>すると、並べ替えやチームの部門の移動ができます（↑↓ や「部門」の選び直しでも同じことができます）。
        削除しても評価や所属の履歴は残ります（在籍者がいるチームは削除できません）。
      </p>
      {error && (
        <p className="error-box" role="alert">
          {error}
        </p>
      )}
      <div className="structure-edit">
        {groups.map((g) => {
          const dept = g.department
          const di = dept ? departments.findIndex((d) => d.id === dept.id) : -1
          const deptKey = dept?.id ?? ''
          return (
            <section
              key={dept?.id ?? 'none'}
              className={`se-dept${dept ? dropClass(dept.id) : ''}${drag?.id === dept?.id ? ' dragging' : ''}${over && 'into' in over && over.into === deptKey ? ' drop-into' : ''}`}
              onDragOver={(e) => onDeptDragOver(e, deptKey)}
              onDrop={(e) => onDeptDrop(e, deptKey)}
            >
              <div className="se-row se-dept-row">
                {dept ? (
                  <>
                    <Handle label={dept.name} onStart={() => setDrag({ kind: 'dept', id: dept.id })} onEnd={endDrag} />
                    <Order
                      label={dept.name}
                      disabled={busy}
                      first={di === 0}
                      last={di === departments.length - 1}
                      onMove={(d) =>
                        void run(() => reorderDepartments(swap(departments.map((x) => x.id), di, d)), '部門の並び順を変えました')
                      }
                    />
                    <NameField
                      key={dept.name}
                      label="部門名"
                      value={dept.name}
                      disabled={busy}
                      onSave={(v) => renameDept(dept.id, dept.name, v)}
                    />
                    <RemoveButton
                      id={dept.id}
                      removing={removing}
                      setRemoving={setRemoving}
                      disabled={busy}
                      blocked={g.orgs.length > 0 ? 'チームが残っている部門は削除できません（先にチームを移すか削除してください）' : undefined}
                      onRemove={() => void run(() => removeDepartment(dept.id), `部門「${dept.name}」を削除しました`)}
                    />
                  </>
                ) : (
                  <b className="se-none">部門なし</b>
                )}
              </div>
              {g.orgs.length === 0 ? (
                <p className="muted se-empty">チームはありません</p>
              ) : (
                <ul className="se-teams">
                  {g.orgs.map((o, i) => {
                    const members = activeMembers(data.persons, data.assignments, o.id).length
                    return (
                      <li
                        key={o.id}
                        className={`se-row${dropClass(o.id)}${drag?.id === o.id ? ' dragging' : ''}`}
                        onDragOver={(e) => onTeamDragOver(e, o.id)}
                        onDrop={(e) => onTeamDrop(e, deptKey, o.id)}
                      >
                        <Handle label={o.name} onStart={() => setDrag({ kind: 'team', id: o.id })} onEnd={endDrag} />
                        <Order
                          label={o.name}
                          disabled={busy}
                          first={i === 0}
                          last={i === g.orgs.length - 1}
                          onMove={(d) => void run(() => reorderOrgs(swap(g.orgs.map((x) => x.id), i, d)), 'チームの並び順を変えました')}
                        />
                        <NameField
                          key={o.name}
                          label="チーム名"
                          value={o.name}
                          disabled={busy}
                          onSave={(v) => renameTeam(o, g.orgs, v)}
                        />
                        <label className="se-move">
                          <span className="sr-only">{o.name}の部門</span>
                          <select value={o.departmentId ?? ''} disabled={busy} onChange={(e) => move(o, e.target.value)}>
                            {departments.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.name}
                              </option>
                            ))}
                            <option value="">部門なし</option>
                          </select>
                        </label>
                        <small className="muted se-count">{members}名</small>
                        <RemoveButton
                          id={o.id}
                          removing={removing}
                          setRemoving={setRemoving}
                          disabled={busy}
                          blocked={members > 0 ? `在籍者（${members}名）がいるチームは削除できません（先に異動してください）` : undefined}
                          onRemove={() => void run(() => removeOrg(o.id), `チーム「${o.name}」を削除しました`)}
                        />
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          )
        })}
      </div>

      <form onSubmit={addDept} className="inline-field se-add" noValidate>
        <label htmlFor="se-new-dept" className="sr-only">
          追加する部門名
        </label>
        <input
          id="se-new-dept"
          value={newDept}
          onChange={(e) => setNewDept(e.target.value)}
          placeholder="追加する部門名（例：物流部門）"
          autoComplete="off"
        />
        <button type="submit" className="btn" disabled={busy}>
          部門を追加
        </button>
      </form>
      <p className="hint">チームの追加は、左メニューの各部門の「＋ チームを追加」からできます。</p>

      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>
          閉じる
        </button>
      </div>
    </Dialog>
  )
}

/** ドラッグでつかむところ */
function Handle({ label, onStart, onEnd }: { label: string; onStart: () => void; onEnd: () => void }) {
  return (
    <span
      className="drag-handle se-handle"
      draggable
      title={`ドラッグして${label}を動かす`}
      aria-hidden="true"
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', label)
        const box = e.currentTarget.closest('li, section')
        if (box) e.dataTransfer.setDragImage(box, 16, 16)
        onStart()
      }}
      onDragEnd={onEnd}
    >
      ⋮⋮
    </span>
  )
}

function Order({
  label,
  disabled,
  first,
  last,
  onMove,
}: {
  label: string
  disabled: boolean
  first: boolean
  last: boolean
  onMove: (d: -1 | 1) => void
}) {
  return (
    <span className="course-order">
      <button type="button" className="btn small icon" aria-label={`${label}を上へ`} disabled={disabled || first} onClick={() => onMove(-1)}>
        ↑
      </button>
      <button type="button" className="btn small icon" aria-label={`${label}を下へ`} disabled={disabled || last} onClick={() => onMove(1)}>
        ↓
      </button>
    </span>
  )
}

/** 名前の入力欄。書き換えると「保存」が出る。onSave はエラーの文言を返す(問題なければ undefined) */
function NameField({
  label,
  value,
  disabled,
  onSave,
}: {
  label: string
  value: string
  disabled: boolean
  onSave: (value: string) => Promise<string | undefined>
}) {
  const [text, setText] = useState(value)
  const [problem, setProblem] = useState<string>()
  const changed = clean(text) !== value

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!changed) return
    setProblem(await onSave(text))
  }

  return (
    <form onSubmit={submit} className="se-name" noValidate>
      <input
        aria-label={`${label}（${value}）`}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setProblem(undefined)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && changed) {
            e.preventDefault()
            setText(value)
          }
        }}
        autoComplete="off"
      />
      {changed && (
        <>
          <button type="submit" className="btn small primary" disabled={disabled}>
            保存
          </button>
          <button type="button" className="btn small" onClick={() => setText(value)}>
            戻す
          </button>
        </>
      )}
      {problem && <span className="error-text se-problem">{problem}</span>}
    </form>
  )
}

function RemoveButton({
  id,
  removing,
  setRemoving,
  disabled,
  blocked,
  onRemove,
}: {
  id: string
  removing: string | undefined
  setRemoving: (id: string | undefined) => void
  disabled: boolean
  blocked?: string
  onRemove: () => void
}) {
  if (removing === id) {
    return (
      <span className="se-remove">
        <button
          type="button"
          className="btn small danger"
          disabled={disabled}
          onClick={() => {
            onRemove()
            setRemoving(undefined)
          }}
        >
          削除する（確定）
        </button>
        <button type="button" className="btn small" onClick={() => setRemoving(undefined)}>
          戻る
        </button>
      </span>
    )
  }
  return (
    <button
      type="button"
      className="btn small se-remove"
      disabled={disabled || !!blocked}
      title={blocked}
      onClick={() => setRemoving(id)}
    >
      削除
    </button>
  )
}
