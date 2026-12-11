// BERT WordPiece tokeniser, a dependency-free port of what Hugging Face `tokenizers` does for the
// MiniLM-L6 student's tokenizer.json (BertNormalizer with clean_text, handle_chinese_chars,
// lowercase and accent stripping; BertPreTokenizer; WordPiece with "##" continuations, [UNK] for
// words over 100 characters; template [CLS] A [SEP]; truncation to max_length from the right).
// Checked against the Python tokeniser by tools/tester/clf_parity.py.

const CJK = [
  [0x4e00, 0x9fff], [0x3400, 0x4dbf], [0x20000, 0x2a6df], [0x2a700, 0x2b73f],
  [0x2b740, 0x2b81f], [0x2b920, 0x2ceaf], [0xf900, 0xfaff], [0x2f800, 0x2fa1f],
]
const OTHER = /\p{C}/u            // Rust unicode_categories is_other: Cc, Cf, Cn, Co, Cs
const WHITE = /\p{White_Space}/u
const NONSPACING = /\p{Mn}/gu
const PUNCT = /\p{P}/u

function isCjk(cp) {
  for (const [a, b] of CJK) if (cp >= a && cp <= b) return true
  return false
}

function isWhitespace(ch) {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || WHITE.test(ch)
}

function isBertPunct(ch) {
  const c = ch.codePointAt(0)
  // Rust char::is_ascii_punctuation: ! to /, : to @, [ to `, { to ~
  if ((c >= 33 && c <= 47) || (c >= 58 && c <= 64) || (c >= 91 && c <= 96) || (c >= 123 && c <= 126)) return true
  return PUNCT.test(ch)
}

/** BertNormalizer: clean text, pad CJK ideographs, strip accents (NFD minus Mn), lowercase per character. */
export function bertNormalise(text) {
  let out = ""
  for (const ch of text) {
    const cp = ch.codePointAt(0)
    if (cp === 0 || cp === 0xfffd) continue
    if (ch !== "\t" && ch !== "\n" && ch !== "\r" && OTHER.test(ch)) continue
    if (isWhitespace(ch)) out += " "
    else if (isCjk(cp)) out += ` ${ch} `
    else out += ch
  }
  out = out.normalize("NFD").replace(NONSPACING, "")
  let low = ""
  for (const ch of out) low += ch.toLowerCase()
  return low
}

/** BertPreTokenizer: split on whitespace (dropped) and on punctuation (each mark its own word). */
export function bertPreTokenise(text) {
  const words = []
  let cur = ""
  for (const ch of text) {
    if (isWhitespace(ch)) {
      if (cur) words.push(cur)
      cur = ""
    } else if (isBertPunct(ch)) {
      if (cur) words.push(cur)
      words.push(ch)
      cur = ""
    } else {
      cur += ch
    }
  }
  if (cur) words.push(cur)
  return words
}

export class WordPiece {
  /** @param {string[]} vocab tokens in id order */
  constructor(vocab, { unk = "[UNK]", cls = "[CLS]", sep = "[SEP]", maxChars = 100, prefix = "##" } = {}) {
    this.ids = new Map(vocab.map((t, i) => [t, i]))
    this.unk = this.ids.get(unk)
    this.cls = this.ids.get(cls)
    this.sep = this.ids.get(sep)
    this.maxChars = maxChars
    this.prefix = prefix
  }

  word(w, out) {
    const chars = Array.from(w)
    if (chars.length > this.maxChars) {
      out.push(this.unk)
      return
    }
    const pieces = []
    let start = 0
    while (start < chars.length) {
      let end = chars.length
      let found = -1
      while (start < end) {
        let sub = chars.slice(start, end).join("")
        if (start > 0) sub = this.prefix + sub
        const id = this.ids.get(sub)
        if (id !== undefined) {
          found = id
          break
        }
        end--
      }
      if (found < 0) {
        out.push(this.unk)
        return
      }
      pieces.push(found)
      start = end
    }
    for (const p of pieces) out.push(p)
  }

  /** Token ids with [CLS] and [SEP], at most maxLen in total. */
  encode(text, maxLen = 256) {
    const ids = []
    for (const w of bertPreTokenise(bertNormalise(text))) {
      this.word(w, ids)
      if (ids.length >= maxLen - 2) break
    }
    return [this.cls, ...ids.slice(0, maxLen - 2), this.sep]
  }
}
