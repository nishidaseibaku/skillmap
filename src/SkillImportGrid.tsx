import { useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react'
import { parseTsv, skillGridLayout, type SkillImportPlan } from './calc'

type Cell = { r: number; c: number }

/**
 * 貼り付けた Excel の表を、罫線付きの表でそのまま見せて直せるようにする。
 * マスを押すと入力欄になる。Enter で下、Tab で右のマスへ進む。Esc で取り消し。
 */
export function SkillImportGrid({
  grid,
  plan,
  onlyErrors,
  onChange,
}: {
  grid: string[][]
  plan: SkillImportPlan
  /** エラーの行だけを出す */
  onlyErrors: boolean
  /** at のマスから右下へ values を書き込む */
  onChange: (at: Cell, values: string[][]) => void
}) {
  const [editing, setEditing] = useState<Cell>()
  const layout = skillGridLayout(grid)
  const width = grid[0]?.length ?? 0
  const firstRow = layout?.firstRow ?? 0
  const rowByIndex = new Map(plan.rows.map((r) => [r.line - 1, r]))
  // 直している行は、エラーが消えても入力の途中で表から消さない
  const shown = grid
    .map((_, i) => i)
    .slice(firstRow)
    .filter((i) => !onlyErrors || !!rowByIndex.get(i)?.problems.length || editing?.r === i)

  const columnClass = (c: number) => {
    if (!layout) return ''
    if (c === layout.cCriteria) return ' ig-long'
    if (c === layout.cName || c === layout.cContent) return ' ig-mid'
    if (layout.computed.includes(c)) return ' ig-computed'
    return ' ig-short'
  }

  /** 行 r の列 c から、dr・dc だけ隣のマスへ。表の外なら編集を終える */
  function moveFrom(at: Cell, dr: number, dc: number) {
    const order = [...Array(firstRow).keys(), ...shown]
    let row = order.indexOf(at.r) + dr
    let c = at.c + dc
    if (c >= width) {
      c = 0
      row++
    } else if (c < 0) {
      c = width - 1
      row--
    }
    setEditing(order[row] === undefined ? undefined : { r: order[row], c })
  }

  const renderCell = (r: number, c: number) => {
    const row = rowByIndex.get(r)
    const value = grid[r][c]
    const isEditing = editing?.r === r && editing.c === c
    const bad = row?.badCols.has(c)
    const warn = row?.warnCols.has(c)
    // 結合セルの2行目以降は空欄で貼り付くので、上から引き継ぐ値を薄く見せる
    const inherited =
      row && !value.trim() ? (c === layout?.cName ? row.name : c === layout?.cContent ? row.workContent : '') : ''
    const Tag = r < firstRow ? 'th' : 'td'
    return (
      <Tag
        key={c}
        className={`ig-cell${columnClass(c)}${bad ? ' ig-bad' : warn ? ' ig-warn' : ''}${isEditing ? ' ig-editing' : ''}`}
        tabIndex={isEditing ? undefined : -1}
        title={inherited ? '上の行から引き継ぎます（結合セル）' : undefined}
        onClick={() => !isEditing && setEditing({ r, c })}
      >
        {isEditing ? (
          <CellEditor
            key={`${r}-${c}`}
            value={value}
            label={`${r + 1}行目 ${c + 1}列目`}
            onCommit={(v) => v !== value && onChange({ r, c }, [[v]])}
            onPasteBlock={(values) => {
              onChange({ r, c }, values)
              setEditing(undefined)
            }}
            onMove={(dr, dc) => moveFrom({ r, c }, dr, dc)}
            onEnd={() => setEditing((cur) => (cur?.r === r && cur.c === c ? undefined : cur))}
          />
        ) : (
          value || (inherited && <span className="ig-inherited">〃 {inherited}</span>)
        )}
      </Tag>
    )
  }

  return (
    <div className="table-wrap import-grid-wrap">
      <table className="import-grid">
        {firstRow > 0 && (
          <thead>
            {grid.slice(0, firstRow).map((_, r) => (
              <tr key={r}>
                <th className="ig-no">{r + 1}</th>
                <th className="ig-status">{r === layout?.headIndex ? '状態' : ''}</th>
                {grid[r].map((_, c) => renderCell(r, c))}
              </tr>
            ))}
          </thead>
        )}
        <tbody>
          {shown.map((r) => {
            const row = rowByIndex.get(r)
            return (
              <tr key={r} className={row?.problems.length ? 'ig-error-row' : undefined}>
                <th scope="row" className="ig-no">
                  {r + 1}
                </th>
                <td className="ig-status">
                  {row &&
                    (row.problems.length ? (
                      <span className="import-problem">{row.problems.join(' ／ ')}</span>
                    ) : (
                      <span className={`roster-tag ${row.existing ? 'import-team' : 'import-new'}`}>
                        {row.existing ? '更新' : '新規'}
                      </span>
                    ))}
                </td>
                {grid[r].map((_, c) => renderCell(r, c))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function CellEditor({
  value,
  label,
  onCommit,
  onPasteBlock,
  onMove,
  onEnd,
}: {
  value: string
  label: string
  onCommit: (value: string) => void
  onPasteBlock: (values: string[][]) => void
  onMove: (dr: number, dc: number) => void
  onEnd: () => void
}) {
  const [text, setText] = useState(value)
  // 確定・取り消しのあとに blur が来ても、もう一度書き込まない
  const done = useRef(false)

  const commit = () => {
    if (done.current) return
    done.current = true
    onCommit(text)
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing) return // 日本語の変換を確定する Enter
    if (e.key === 'Escape') {
      e.preventDefault() // ダイアログは閉じない
      e.stopPropagation()
      done.current = true
      onEnd()
    } else if (e.key === 'Enter' && e.altKey) {
      e.preventDefault()
      const el = e.currentTarget
      const at = el.selectionStart
      setText(text.slice(0, at) + '\n' + text.slice(el.selectionEnd))
      requestAnimationFrame(() => el.setSelectionRange(at + 1, at + 1))
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault()
      commit()
      const step = e.shiftKey ? -1 : 1
      if (e.key === 'Enter') onMove(step, 0)
      else onMove(0, step)
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !text.includes('\n') && text.length <= 4) {
      // 数字などの短いマスは、上下キーで隣の行へ
      e.preventDefault()
      commit()
      onMove(e.key === 'ArrowUp' ? -1 : 1, 0)
    }
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const values = parseTsv(e.clipboardData.getData('text/plain'))
    if (values.length <= 1 && (values[0]?.length ?? 0) <= 1) {
      // Excel の1マスは末尾に改行が付くので、中身だけを入れる
      if (!values.length) return
      e.preventDefault()
      const el = e.currentTarget
      setText(text.slice(0, el.selectionStart) + values[0][0] + text.slice(el.selectionEnd))
      return
    }
    e.preventDefault()
    done.current = true
    onPasteBlock(values)
  }

  return (
    <textarea
      className="ig-input"
      autoFocus
      rows={Math.max(1, text.split('\n').length)}
      value={text}
      aria-label={label}
      spellCheck={false}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      onBlur={() => {
        commit()
        onEnd()
      }}
    />
  )
}
