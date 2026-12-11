/**
 * キーワードの表記ゆれ吸収と判定。
 *
 * GM は 1 つのキーワード欄に「猫 / ねこ / cat」のように別名を書ける。
 * 先頭が表示名、どれを答えても正解。
 */

const ALIAS_SEPARATOR = /\s*[/／|｜]\s*/;

export interface Keyword {
  display: string;
  /** 正規化済みの別名（重複なし） */
  accepted: string[];
  /** 画像生成に渡す語 */
  imagePrompt: string;
}

export function parseKeyword(raw: string): Keyword | null {
  const aliases = raw.split(ALIAS_SEPARATOR).map(s => s.trim()).filter(Boolean);
  if (aliases.length === 0) return null;
  const accepted = [...new Set(aliases.map(normalize).filter(Boolean))];
  if (accepted.length === 0) return null;
  // 画像生成モデルは英語の方が素直に描くので、英字だけの別名があればそちらを使う
  const english = aliases.find(a => /^[\x20-\x7e]+$/.test(a) && /[a-z]/i.test(a));
  return { display: aliases[0], accepted, imagePrompt: english ?? aliases[0] };
}

/**
 * 比較用の正規化:
 * - NFKC（全角英数→半角、半角カナ→全角）
 * - 小文字化
 * - カタカナ→ひらがな
 * - 空白・記号・約物を除去
 */
export function normalize(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0x60))
    // 「ー」(U+30FC) は記号ではなく Lm なので残る
    .replace(/[\s\p{P}\p{S}]/gu, '');
}

/** 文字数ヒント用：表示名の書記素数 */
export function visibleLength(word: string): number {
  return [...new Intl.Segmenter('ja', { granularity: 'grapheme' }).segment(word)].length;
}

export function editDistance(a: string, b: string): number {
  const x = [...a];
  const y = [...b];
  let prev = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[y.length];
}

/** 1 文字違い（3 文字以上の語に限る）なら「惜しい」 */
export function isClose(answer: string, target: string): boolean {
  if ([...target].length < 3) return false;
  return editDistance(answer, target) === 1;
}
