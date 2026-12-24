// 画面全体の文字サイズ。このブラウザに覚えておき、次に開いたときも同じ大きさにする。
// 文字だけでなく余白や列幅も一緒に縮めて、1画面に入る量を増やす(CSS の zoom)

export const TEXT_SIZES = ['小', '中', '大'] as const
export type TextSize = (typeof TEXT_SIZES)[number]

/** 大が元の大きさ(本文 14px) */
const ZOOM: Record<TextSize, number> = { 小: 0.85, 中: 0.92, 大: 1 }
const KEY = 'text-size'
const DEFAULT: TextSize = '中'

export function readTextSize(): TextSize {
  try {
    const v = localStorage.getItem(KEY)
    return TEXT_SIZES.find((s) => s === v) ?? DEFAULT
  } catch {
    return DEFAULT
  }
}

export function applyTextSize(size: TextSize) {
  document.documentElement.style.setProperty('--zoom', String(ZOOM[size]))
}

export function saveTextSize(size: TextSize) {
  applyTextSize(size)
  try {
    localStorage.setItem(KEY, size)
  } catch {
    // 保存できない環境では、開いている間だけ反映する
  }
}
