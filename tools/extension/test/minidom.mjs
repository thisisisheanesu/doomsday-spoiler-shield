// A deliberately small DOM for the node unit tests: enough HTML parsing and CSS selector support
// to run the adapters and the hide logic against the fixture files without jsdom or any other
// dependency. It parses well-formed fixture markup only (our own files), and supports the
// selector subset the adapters use: tag, #id, .class, [a], [a="v"], [a^="v"], [a*="v"],
// descendant and child combinators, and comma lists. The end-to-end test runs the same
// selectors in real Chromium.

const VOID = new Set(["img", "br", "hr", "input", "meta", "link", "source", "wbr", "area", "col", "embed"]);

class Node {
  constructor(type, doc) { this.nodeType = type; this.ownerDocument = doc; this.parentNode = null; this.childNodes = []; }
  get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
  get firstChild() { return this.childNodes[0] || null; }
  get nextSibling() { const s = this.parentNode && this.parentNode.childNodes; return s ? s[s.indexOf(this) + 1] || null : null; }
  get previousSibling() { const s = this.parentNode && this.parentNode.childNodes; return s ? s[s.indexOf(this) - 1] || null : null; }
  get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n.nodeType === 9; }
  get textContent() { return this.childNodes.map((c) => c.textContent).join(""); }
  set textContent(v) { for (const c of this.childNodes) c.parentNode = null; this.childNodes = []; if (v !== "") this.append(String(v)); }
  append(...nodes) { for (const n of nodes) this.insertBefore(typeof n === "string" ? new Text(n, this.ownerDocument) : n, null); }
  insertBefore(node, ref) {
    if (node.parentNode) node.remove();
    const i = ref ? this.childNodes.indexOf(ref) : -1;
    if (i < 0) this.childNodes.push(node); else this.childNodes.splice(i, 0, node);
    node.parentNode = this;
    return node;
  }
  remove() {
    if (!this.parentNode) return;
    const sib = this.parentNode.childNodes;
    sib.splice(sib.indexOf(this), 1);
    this.parentNode = null;
  }
}

class Text extends Node {
  constructor(data, doc) { super(3, doc); this.data = data; }
  get textContent() { return this.data; }
  set textContent(v) { this.data = String(v); }
}

class Style {
  constructor() { this.props = new Map(); }
  setProperty(k, v, p = "") { this.props.set(k, [String(v), p || ""]); }
  getPropertyValue(k) { return (this.props.get(k) || [""])[0]; }
  getPropertyPriority(k) { return (this.props.get(k) || ["", ""])[1]; }
  removeProperty(k) { this.props.delete(k); }
  get display() { return this.getPropertyValue("display"); }
}

class Element extends Node {
  constructor(tag, doc) {
    super(1, doc);
    this.localName = tag.toLowerCase();
    this.attrs = new Map();
    this.style = new Style();
    this.listeners = {};
  }
  get tagName() { return this.localName.toUpperCase(); }
  get children() { return this.childNodes.filter((c) => c.nodeType === 1); }
  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
  setAttribute(k, v) { this.attrs.set(k, String(v)); }
  hasAttribute(k) { return this.attrs.has(k); }
  removeAttribute(k) { this.attrs.delete(k); }
  get id() { return this.getAttribute("id") || ""; }
  get className() { return this.getAttribute("class") || ""; }
  set className(v) { this.setAttribute("class", v); }
  get classList() {
    const el = this;
    return { contains: (c) => el.className.split(/\s+/).includes(c) };
  }
  set innerHTML(html) { this.textContent = ""; for (const n of parseFragment(html, this.ownerDocument)) this.append(n); }
  get type() { return this.getAttribute("type") || ""; }
  set type(v) { this.setAttribute("type", v); }
  addEventListener(t, fn) { (this.listeners[t] ||= []).push(fn); }
  click() { for (const fn of this.listeners.click || []) fn({ preventDefault() {}, stopPropagation() {} }); }
  matches(sel) { return parseSelector(sel).some((chain) => matchChain(this, chain)); }
  closest(sel) { const chains = parseSelector(sel); for (let n = this; n && n.nodeType === 1; n = n.parentNode) if (chains.some((c) => matchChain(n, c))) return n; return null; }
  querySelectorAll(sel) {
    const chains = parseSelector(sel);
    const out = [];
    const walk = (n) => { for (const c of n.children) { if (chains.some((ch) => matchChain(c, ch))) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

class Document extends Node {
  constructor() { super(9, null); this.ownerDocument = this; }
  createElement(tag) { return new Element(tag, this); }
  createTextNode(t) { return new Text(t, this); }
  get documentElement() { return this.childNodes.find((c) => c.nodeType === 1) || null; }
  get body() { return this.documentElement ? this.documentElement.querySelector("body") || this.documentElement : null; }
  get children() { return this.childNodes.filter((c) => c.nodeType === 1); }
  querySelectorAll(sel) {
    const de = this.documentElement;
    if (!de) return [];
    return [...(de.matches(sel) ? [de] : []), ...de.querySelectorAll(sel)];
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

// --------------------------------------------------------------- HTML

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", middot: "·" };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === "#") return String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  return ENT[e.toLowerCase()] ?? m;
});

function parseFragment(html, doc) {
  const root = new Element("#root", doc);
  let cur = root;
  const re = /<!--[\s\S]*?-->|<!doctype[^>]*>|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s"'>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)/gi;
  let m;
  while ((m = re.exec(html))) {
    if (m[5] !== undefined) { cur.append(new Text(decode(m[5]), doc)); continue; }
    if (m[1]) {
      const tag = m[1].toLowerCase();
      for (let n = cur; n !== root; n = n.parentNode) if (n.localName === tag) { cur = n.parentNode; break; }
      continue;
    }
    if (!m[2]) continue;
    const el = new Element(m[2], doc);
    const attrRe = /([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
    let a;
    while ((a = attrRe.exec(m[3] || ""))) el.setAttribute(a[1].toLowerCase(), decode(a[2] ?? a[3] ?? a[4] ?? ""));
    cur.append(el);
    if (!m[4] && !VOID.has(el.localName)) {
      if (el.localName === "script" || el.localName === "style") {
        const end = html.toLowerCase().indexOf(`</${el.localName}`, re.lastIndex);
        el.append(html.slice(re.lastIndex, end < 0 ? html.length : end));
        re.lastIndex = end < 0 ? html.length : end;
      }
      cur = el;
    }
  }
  const nodes = [...root.childNodes];
  for (const n of nodes) n.parentNode = null;
  return nodes;
}

export function parseHTML(html) {
  const doc = new Document();
  for (const n of parseFragment(html, doc)) doc.insertBefore(n, null);
  return doc;
}

// --------------------------------------------------------------- selectors

const cache = new Map();
function parseSelector(sel) {
  if (cache.has(sel)) return cache.get(sel);
  const chains = splitTop(sel, ",").map((part) => {
    const chain = [];
    const tokRe = /\s*(>)\s*|\s+|((?:[a-zA-Z*][\w-]*)?(?:#[\w-]+|\.[\w-]+|\[[^\]]+\])*)/g;
    let comb = " ";
    let m;
    const s = part.trim();
    while (tokRe.lastIndex < s.length && (m = tokRe.exec(s))) {
      if (m[1]) { comb = ">"; continue; }
      if (m[0] === "") break;
      if (!m[2]) continue;
      chain.push({ comb, test: compound(m[2]) });
      comb = " ";
    }
    return chain;
  });
  cache.set(sel, chains);
  return chains;
}

function splitTop(s, sep) {
  const out = [];
  let depth = 0, q = null, start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === "[") depth++;
    else if (c === "]") depth--;
    else if (c === sep && depth === 0) { out.push(s.slice(start, i)); start = i + 1; }
  }
  out.push(s.slice(start));
  return out.map((x) => x.trim()).filter(Boolean);
}

function compound(src) {
  const tests = [];
  const re = /^([a-zA-Z*][\w-]*)|#([\w-]+)|\.([\w-]+)|\[\s*([\w-]+)\s*(?:([\^*$]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]+)))?\s*\]/g;
  let m;
  while ((m = re.exec(src))) {
    if (m[1] && m[1] !== "*") { const t = m[1].toLowerCase(); tests.push((e) => e.localName === t); }
    else if (m[2]) { const v = m[2]; tests.push((e) => e.getAttribute("id") === v); }
    else if (m[3]) { const v = m[3]; tests.push((e) => e.className.split(/\s+/).includes(v)); }
    else if (m[4]) {
      const k = m[4].toLowerCase(), op = m[5], v = m[6] ?? m[7] ?? m[8];
      tests.push((e) => {
        const a = e.getAttribute(k);
        if (a === null) return false;
        if (!op) return true;
        if (op === "=") return a === v;
        if (op === "^=") return a.startsWith(v);
        if (op === "*=") return a.includes(v);
        if (op === "$=") return a.endsWith(v);
        return false;
      });
    }
    if (m[0] === "") re.lastIndex++;
  }
  return (e) => tests.every((t) => t(e));
}

function matchChain(el, chain, i = chain.length - 1) {
  if (!chain[i].test(el)) return false;
  if (i === 0) return true;
  const comb = chain[i].comb;
  if (comb === ">") { const p = el.parentElement; return !!p && matchChain(p, chain, i - 1); }
  for (let p = el.parentElement; p; p = p.parentElement) if (matchChain(p, chain, i - 1)) return true;
  return false;
}
