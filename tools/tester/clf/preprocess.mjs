// Spoiler-talk classifier: dependency-free reference for the tokeniser and pre-processing.
// Mirrors the Python pre-processing used in training exactly (see the model cards).
//
// Usage (browser, extension or edge function):
//   import { encodePadded, toInt64, probability } from "./preprocess.mjs";
//   const hits = matcherSpans(text);              // your keyword matcher: [[start, end], ...]
//   const ids = toInt64(encodePadded(text, hits)); // BigInt64Array of length 256
//   // onnxruntime-web: new ort.Tensor("int64", ids, [1, 256]) as input "input_ids"; output "logit"
//   const p = probability(logit, TEMPERATURE);
//
// Hit offsets are Unicode code points into `text`, end exclusive (not UTF-16 units). Use
// `utf16ToCodePointSpans` if your matcher reports UTF-16 offsets. Pass no hits for the raw model.

export const PAD = 256;
export const CLS = 257;
export const ENT = 258;
export const VOCAB_SIZE = 259;
export const MAX_LEN = 256;

const PLACEHOLDER = "";
const WS_RUN = /[ \t\n\r\x0b\x0c]+/g;
const WS_EDGE = /^[ \t\n\r\x0b\x0c]+|[ \t\n\r\x0b\x0c]+$/g;
const URL_RE = /(?:[hH][tT][tT][pP][sS]?:\/\/|[wW][wW][wW]\.)[^ \t\n\r\x0b\x0c]*/g;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const encoder = new TextEncoder();

export function mergeHits(hits, n) {
  const spans = (hits || [])
    .map(([s, e]) => [Math.max(0, Math.trunc(s)), Math.min(n, Math.trunc(e))])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out = [];
  for (const [s, e] of spans) {
    if (e <= s) continue;
    const last = out[out.length - 1];
    if (last && s <= last[1]) {
      if (e > last[1]) last[1] = e;
    } else {
      out.push([s, e]);
    }
  }
  return out;
}

function piece(cps) {
  return cps.join("").normalize("NFC").replaceAll(PLACEHOLDER, "�").replace(URL_RE, " ");
}

export function normalise(text, hits = []) {
  const cps = Array.from((text || "").replace(LONE_SURROGATE, "�"));
  const spans = mergeHits(hits, cps.length);
  const parts = [];
  let pos = 0;
  for (const [s, e] of spans) {
    parts.push(piece(cps.slice(pos, s)));
    parts.push(PLACEHOLDER);
    pos = e;
  }
  parts.push(piece(cps.slice(pos)));
  return parts.join("").replace(WS_RUN, " ").replace(WS_EDGE, "");
}

export function encode(text, hits = [], maxLen = MAX_LEN) {
  const ids = [CLS];
  const pieces = normalise(text, hits).split(PLACEHOLDER);
  for (let i = 0; i < pieces.length; i++) {
    if (i) ids.push(ENT);
    if (pieces[i]) for (const b of encoder.encode(pieces[i])) ids.push(b);
    if (ids.length >= maxLen) break;
  }
  return ids.slice(0, maxLen);
}

export function encodePadded(text, hits = [], maxLen = MAX_LEN) {
  const ids = encode(text, hits, maxLen);
  while (ids.length < maxLen) ids.push(PAD);
  return ids;
}

export function toInt64(ids) {
  return BigInt64Array.from(ids, (x) => BigInt(x));
}

export function probability(logit, temperature) {
  return 1 / (1 + Math.exp(-logit / temperature));
}

// Convert [start, end] UTF-16 offsets (what String.prototype.indexOf and most JS matchers give)
// to code point offsets.
export function utf16ToCodePointSpans(text, spans) {
  const map = new Array(text.length + 1);
  let cp = 0;
  for (let i = 0; i < text.length; i++) {
    map[i] = cp;
    const c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const d = text.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) { map[i + 1] = cp; i++; }
    }
    cp++;
  }
  map[text.length] = cp;
  return spans.map(([s, e]) => [map[s], map[e]]);
}

// ---------------------------------------------------------------------------------------------
// Optional subword vocabulary (tokeniser.json kind "greedy_longest_match_utf8"): at each byte
// position take the longest listed piece; a byte with no piece is its own token. Piece i has id
// first_piece_id + i.

export const FIRST_PIECE_ID = 259;

export function buildVocab(doc) {
  const trie = new Map();
  doc.pieces_hex.forEach((hex, i) => {
    let node = trie;
    for (let k = 0; k < hex.length; k += 2) {
      const b = parseInt(hex.slice(k, k + 2), 16);
      if (!node.has(b)) node.set(b, new Map());
      node = node.get(b);
    }
    node.set(-1, (doc.first_piece_id ?? FIRST_PIECE_ID) + i);
  });
  return trie;
}

function tokeniseBytes(data, trie, out, limit) {
  let i = 0;
  const n = data.length;
  while (i < n && out.length < limit) {
    let node = trie, best = data[i], bestLen = 1, j = i;
    while (j < n) {
      node = node.get(data[j]);
      if (node === undefined) break;
      j++;
      const tid = node.get(-1);
      if (tid !== undefined) { best = tid; bestLen = j - i; }
    }
    out.push(best);
    i += bestLen;
  }
}

export function encodePieces(text, hits, trie, maxLen = MAX_LEN) {
  const ids = [CLS];
  const pieces = normalise(text, hits).split(PLACEHOLDER);
  for (let i = 0; i < pieces.length; i++) {
    if (i) ids.push(ENT);
    if (pieces[i]) tokeniseBytes(encoder.encode(pieces[i]), trie, ids, maxLen);
    if (ids.length >= maxLen) break;
  }
  return ids.slice(0, maxLen);
}

export function encodePiecesPadded(text, hits, trie, maxLen = MAX_LEN) {
  const ids = encodePieces(text, hits, trie, maxLen);
  while (ids.length < maxLen) ids.push(PAD);
  return ids;
}
