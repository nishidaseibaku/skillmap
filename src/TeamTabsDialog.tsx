import { useState, type FormEvent } from 'react'
import { teamTabs, type Dataset } from './calc'
import { addSkillTab, removeSkillTab, renameSkillTab, reorderSkillTabs, touchOrgs } from './data'
import { Dialog } from './ui'

const normalize = (s: string) => s.trim().replace(/\s+/g, ' ')

/**
 * チーム画面のタブ(スキルの分類)の追加・名称変更・並び替え・削除。
 * 「all」は固定のタブなのでここには出さない。削除してもスキルや評価は消えず、そのスキルは all にだけ出る。
 */
export function TeamTabsDialog({
  data,
  orgId,
  onClose,
  onSaved,
}: {
  data: Dataset
  orgId: string
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const org = data.orgs.find((o) => o.id === orgId)!
  const tabs = teamTabs(data, orgId)
  const [name, setName] = useState('')
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState<string>()

  const requirementsIn = (tabId: string) =>
    data.requirements.filter((r) => r.orgId === orgId && r.isActive && r.tabId === tabId)
  const isDuplicate = (n: string, exceptId?: string) =>
    n === 'all' || tabs.some((t) => t.id !== exceptId && t.name === n)

  async function run(action: () => Promise<void>, message: string) {
    setBusy(true)
    setError(undefined)
    try {
      await action()
      await touchOrgs([orgId])
      onSaved(message)
      return true
    } catch (err) {
      setError(`保存できませんでした。もう一度お試しください。(${(err as Error).message})`)
      return false
    } finally {
      setBusy(false)
    }
  }

  async function add(e: FormEvent) {
    e.preventDefault()
    const n = normalize(name)
    if (!n) return setError('タブ名を入力してください')
    if (isDuplicate(n)) return setError(`「${n}」はすでにあります`)
    const order = Math.max(0, ...tabs.map((t) => t.order)) + 1
    if (await run(() => addSkillTab(orgId, n, order), `タブ「${n}」を追加しました`)) setName('')
  }

  async function rename(id: string, before: string) {
    const n = normalize(drafts[id] ?? before)
    if (!n) return setError('タブ名を入力してください')
    if (n === before) return
    if (isDuplicate(n, id)) return setError(`「${n}」はすでにあります`)
    if (await run(() => renameSkillTab(id, n), `タブ名を「${before}」から「${n}」に変えました`)) {
      setDrafts((d) => {
        const next = { ...d }
        delete next[id]
        return next
      })
    }
  }

  function move(index: number, delta: -1 | 1) {
    const ids = tabs.map((t) => t.id)
    const j = index + delta
    if (j < 0 || j >= ids.length) return
    ;[ids[index], ids[j]] = [ids[j], ids[index]]
    void run(() => reorderSkillTabs(ids), 'タブの並び順を変えました')
  }

  async function remove(id: string, tabName: string) {
    const reqIds = requirementsIn(id).map((r) => r.id)
    await run(() => removeSkillTab(id, reqIds), `タブ「${tabName}」を削除しました`)
    setRemoving(undefined)
  }

  return (
    <Dialog title={`タブを追加・編集（${org.name}）`} onClose={onClose}>
      <form onSubmit={add} className="inline-field" noValidate>
        <label htmlFor="tab-name" className="sr-only">
          追加するタブ名
        </label>
        <input
          id="tab-name"
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setError(undefined)
          }}
          placeholder="追加するタブ名（例：製造、包装）"
          autoComplete="off"
        />
        <button type="submit" className="btn primary" disabled={busy}>
          追加
        </button>
      </form>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      <p className="hint">
        「all」はすべてのスキルを表示する固定のタブです。タブを削除してもスキルと評価は消えず、そのスキルは「all」にだけ表示されます。スキルをどのタブに入れるかは、スキルの編集画面で選びます。
      </p>

      {tabs.length === 0 ? (
        <p className="empty">タブはまだありません。上の欄から追加してください。</p>
      ) : (
        <ul className="course-list tab-list">
          {tabs.map((t, i) => {
            const draft = drafts[t.id] ?? t.name
            const changed = normalize(draft) !== t.name
            const count = requirementsIn(t.id).length
            return (
              <li key={t.id}>
                <span className="tab-name-edit">
                  <label htmlFor={`tab-name-${t.id}`} className="sr-only">
                    タブ名（{t.name}）
                  </label>
                  <input
                    id={`tab-name-${t.id}`}
                    value={draft}
                    onChange={(e) => {
                      setDrafts((d) => ({ ...d, [t.id]: e.target.value }))
                      setError(undefined)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        void rename(t.id, t.name)
                      }
                    }}
                    autoComplete="off"
                  />
                  <small>スキル {count}件</small>
                </span>
                {removing === t.id ? (
                  <span className="tab-actions">
                    <button type="button" className="btn small danger" disabled={busy} onClick={() => remove(t.id, t.name)}>
                      削除する（確定）
                    </button>
                    <button type="button" className="btn small" onClick={() => setRemoving(undefined)}>
                      戻る
                    </button>
                  </span>
                ) : (
                  <span className="tab-actions">
                    {changed && (
                      <button type="button" className="btn small primary" disabled={busy} onClick={() => rename(t.id, t.name)}>
                        名前を保存
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn small"
                      disabled={busy || i === 0}
                      aria-label={`${t.name}を左へ`}
                      title="左へ"
                      onClick={() => move(i, -1)}
                    >
                      ←
                    </button>
                    <button
                      type="button"
                      className="btn small"
                      disabled={busy || i === tabs.length - 1}
                      aria-label={`${t.name}を右へ`}
                      title="右へ"
                      onClick={() => move(i, 1)}
                    >
                      →
                    </button>
                    <button type="button" className="btn small" onClick={() => setRemoving(t.id)}>
                      削除
                    </button>
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>
          閉じる
        </button>
      </div>
    </Dialog>
  )
}
