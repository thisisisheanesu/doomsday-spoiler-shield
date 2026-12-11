// Smart filter pre-processing shared by the browser worker and the node parity check.
// Reproduces the training pipeline of run_20261210b exactly:
//   entity masking   spans of the mask keywords (the blind/balanced list's top 2,000 non-vocabulary
//                    keywords plus the film title, as masking.mask_keywords_for_event builds them),
//                    found with the project's matcher (KeywordIndex.spans in matcher.js);
//   Lite (5M)        preprocess.encodePieces: normalise, one placeholder token per merged span,
//                    greedy longest-match pieces over UTF-8 bytes, [CLS] first, at most 256 ids;
//   Standard (MiniLM) students.student_text: the same normalisation with each merged span as the
//                    word ENTITY, then BERT WordPiece with [CLS] ... [SEP], at most 256 ids.
// The model reads input_ids and an all-ones attention_mask (batch 1, no padding) and returns two
// logits; the first (reveals anything) is the score.
import { KeywordIndex } from "../matcher.js"
import { buildVocab, encodePieces, normalise } from "./preprocess.mjs"
import { WordPiece } from "./wordpiece.mjs"

const PLACEHOLDER = ""
const MASK_WORD = " ENTITY "
const MAX_TOKENS = 256

export function makeMasker(keywords) {
  const index = new KeywordIndex(keywords)
  return (text) => index.spans(text)
}

// Python masked_string(...).strip(): str.strip() removes every Unicode white space character.
const PY_WS = "\\t\\n\\x0b\\x0c\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000"
const PY_STRIP = new RegExp(`^[${PY_WS}]+|[${PY_WS}]+$`, "gu")

export function studentText(text, spans) {
  return normalise(text, spans).replaceAll(PLACEHOLDER, MASK_WORD).replace(PY_STRIP, "")
}

/** tok: { kind: "pieces", vocab: tokeniser json } or { kind: "wordpiece", vocab: string[] } */
export function makeEncoder(tok) {
  if (tok.kind === "pieces") {
    const trie = buildVocab(tok.vocab)
    return (text, spans) => encodePieces(text, spans, trie, MAX_TOKENS)
  }
  const wp = new WordPiece(tok.vocab)
  return (text, spans) => wp.encode(studentText(text, spans), MAX_TOKENS)
}

export function feeds(ort, ids) {
  const n = ids.length
  return {
    input_ids: new ort.Tensor("int64", BigInt64Array.from(ids, (x) => BigInt(x)), [1, n]),
    attention_mask: new ort.Tensor("int64", new BigInt64Array(n).fill(1n), [1, n]),
  }
}
