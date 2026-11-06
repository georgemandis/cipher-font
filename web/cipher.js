// Cipher font, in the browser. Everything tools/cipher.py does with a key,
// done here with a key, plus reading the key back out of a font.
//
//   Cipher.fingerprint(key)            -> "40af70"
//   Cipher.permutation(key, digits)    -> {a: "b", ..., A: "B", ..., 0: "5", ...}
//   Cipher.apply(text, table)          -> text through the table
//   Cipher.invert(table)
//   Cipher.parseFont(bytes)            -> {sub, side, style, weight, italic, fingerprint}
//   Cipher.buildFont(base, table, fp, side, style) -> Uint8Array of a .ttf
//
// Works as a classic <script> (window.Cipher) and under Node (module.exports).
const Cipher = (() => {
  'use strict';

  // ---- SHA-256 ------------------------------------------------------------------
  const K = [];  // cube roots of the first 64 primes
  for (let n = 2; K.length < 64; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; }
    if (prime) K.push(Math.floor(Math.cbrt(n) % 1 * 2 ** 32) >>> 0);
  }
  const H0 = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  function sha256(bytes) {
    const l = bytes.length, padded = new Uint8Array(((l + 9 + 63) >> 6) << 6);
    padded.set(bytes); padded[l] = 0x80;
    const dv = new DataView(padded.buffer);
    dv.setUint32(padded.length - 4, (l * 8) >>> 0); dv.setUint32(padded.length - 8, Math.floor(l * 8 / 2 ** 32));
    const H = H0.slice(), w = new Uint32Array(64);
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));
    for (let off = 0; off < padded.length; off += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
      for (let i = 16; i < 64; i++) {
        const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25), ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22), maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    const out = new Uint8Array(32), ov = new DataView(out.buffer);
    H.forEach((x, i) => ov.setUint32(i * 4, x));
    return out;
  }
  const utf8 = s => new TextEncoder().encode(s);
  const concat = (...parts) => {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  };
  const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');

  // ---- key -> table (must agree with tools/cipher.py) ---------------------------
  const LOWER = 'abcdefghijklmnopqrstuvwxyz', DIGITS = '0123456789';
  function fingerprint(key) { return hex(sha256(concat(utf8('cipher-font:'), utf8(key)))).slice(0, 6); }
  function keyStream(key) {
    const k = utf8(key);
    let block = 0, buf = null, pos = 32;
    return () => {
      if (pos === 32) {
        const ctr = new Uint8Array(4); new DataView(ctr.buffer).setUint32(0, block++);
        buf = sha256(concat(k, new Uint8Array([0]), ctr)); pos = 0;
      }
      return buf[pos++];
    };
  }
  function permutation(key, digits = true) {
    const next = keyStream(key);
    const below = m => {
      const limit = Math.floor(2 ** 32 / m) * m;
      for (;;) {
        const r = ((next() << 24) | (next() << 16) | (next() << 8) | next()) >>> 0;
        if (r < limit) return r % m;
      }
    };
    const table = {};
    for (const alphabet of digits ? [LOWER, DIGITS] : [LOWER]) {
      const s = alphabet.split('');
      for (let i = s.length - 1; i > 0; i--) { const j = below(i + 1); [s[i], s[j]] = [s[j], s[i]]; }
      alphabet.split('').forEach((a, i) => table[a] = s[i]);
    }
    for (const a of LOWER) table[a.toUpperCase()] = table[a].toUpperCase();
    return table;
  }
  const invert = t => Object.fromEntries(Object.entries(t).map(([a, b]) => [b, a]));
  const apply = (text, t) => t ? Array.from(text, c => t[c] ?? c).join('') : text;
  // A font omits letters that map to themselves; put them back and add capitals.
  function complete(lower) {
    const t = { ...lower };
    for (const alphabet of [LOWER, DIGITS])
      if ([...alphabet].some(c => c in t)) for (const c of alphabet) t[c] ??= c;
    for (const [a, b] of Object.entries(lower)) if (/[a-z]/.test(a)) t[a.toUpperCase()] = b.toUpperCase();
    return t;
  }

  // ---- sfnt reading ---------------------------------------------------------------
  const WEIGHTS = { Thin: 100, ExtraLight: 200, Light: 300, Regular: 400, Text: 450, Medium: 500, SemiBold: 600, Bold: 700 };
  function styleOf(style) {
    const italic = style.endsWith('Italic');
    return { weight: WEIGHTS[style.replace(/Italic$/, '') || 'Regular'] || 400, italic };
  }
  function directory(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const tag4 = o => String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3));
    const head = tag4(0);
    if (head === 'ttcf') throw new Error('font collections are not supported');
    if (head === 'wOFF' || head === 'wOF2') throw new Error('use the .ttf, not the .woff');
    const tables = {};
    for (let i = 0, n = dv.getUint16(4); i < n; i++) {
      const o = 12 + i * 16;
      tables[tag4(o)] = { off: dv.getUint32(o + 8), len: dv.getUint32(o + 12) };
    }
    return { dv, tables, tag4 };
  }
  // unicode cmap: char -> gid (format 4 or 12)
  function readCmap(dv, base) {
    const u16 = o => dv.getUint16(o), u32 = o => dv.getUint32(o);
    let best = null;
    for (let i = 0, n = u16(base + 2); i < n; i++) {
      const pid = u16(base + 4 + i * 8), eid = u16(base + 6 + i * 8), off = u32(base + 8 + i * 8);
      const fmt = u16(base + off);
      const unicode = pid === 0 || (pid === 3 && (eid === 1 || eid === 10));
      if (unicode && (fmt === 4 || fmt === 12) && (!best || (fmt === 12 && best.fmt === 4))) best = { off: base + off, fmt };
    }
    if (!best) throw new Error('no unicode cmap');
    const map = new Map();
    if (best.fmt === 4) {
      const t = best.off, segX2 = u16(t + 6);
      const ends = t + 14, starts = ends + segX2 + 2, deltas = starts + segX2, ranges = deltas + segX2;
      for (let s = 0; s < segX2 / 2; s++) {
        const end = u16(ends + s * 2), start = u16(starts + s * 2), delta = u16(deltas + s * 2), ro = u16(ranges + s * 2);
        if (start === 0xFFFF) continue;
        for (let c = start; c <= end; c++) {
          let gid;
          if (ro === 0) gid = (c + delta) & 0xFFFF;
          else { gid = u16(ranges + s * 2 + ro + (c - start) * 2); if (gid) gid = (gid + delta) & 0xFFFF; }
          if (gid) map.set(String.fromCodePoint(c), gid);
        }
      }
    } else {
      const t = best.off;
      for (let g = 0, n = u32(t + 12); g < n; g++) {
        const o = t + 16 + g * 12, sc = u32(o), ec = u32(o + 4), sg = u32(o + 8);
        for (let c = sc; c <= ec; c++) map.set(String.fromCodePoint(c), sg + (c - sc));
      }
    }
    return map;
  }
  // name table -> {nameID: string} (Windows Unicode preferred, Mac Roman fallback)
  function readNames(dv, base) {
    const u16 = o => dv.getUint16(o), u8 = o => dv.getUint8(o);
    const strOff = base + u16(base + 4), out = {};
    for (let i = 0, count = u16(base + 2); i < count; i++) {
      const r = base + 6 + i * 12, pid = u16(r), nid = u16(r + 6), len = u16(r + 8), off = u16(r + 10);
      let s = '';
      if (pid === 0 || pid === 3) for (let k = 0; k + 1 < len; k += 2) s += String.fromCharCode(u16(strOff + off + k));
      else if (pid === 1 && !(nid in out)) for (let k = 0; k < len; k++) s += String.fromCharCode(u8(strOff + off + k));
      else continue;
      if (pid === 3 || !(nid in out)) out[nid] = s;
    }
    return out;
  }

  // Read the substitution out of a cipher font: the single substitutions
  // under `rlig`, as a char -> char map over a-z and 0-9.
  function parseFont(bytes) {
    const { dv, tables, tag4 } = directory(bytes);
    const u16 = o => dv.getUint16(o), u32 = o => dv.getUint32(o);
    if (!tables.cmap) throw new Error('no cmap table');
    const info = { side: null, style: 'Regular', weight: 400, italic: false, fingerprint: '' };
    if (tables.name) {
      const names = readNames(dv, tables.name.off);
      for (const nid of [1, 2, 4, 16, 17]) {
        const s = names[nid]; if (!s) continue;
        for (const side of ['Write', 'Read', 'Plain']) if (new RegExp('\\b' + side + '\\b').test(s)) info.side = side;
        const m = /Cipher ?([0-9a-f]{6})/.exec(s); if (m) info.fingerprint = m[1];
        if (nid === 17) {
          const st = /(Thin|ExtraLight|Light|Text|Medium|SemiBold|Bold)?(Italic)?/.exec(s.replace(/ /g, ''));
          info.style = (st[1] || '') + (st[2] || '') || 'Regular';
          Object.assign(info, styleOf(info.style));
        }
      }
    }
    if (info.side === 'Plain') return info;
    if (!tables.GSUB) throw new Error('no GSUB table: not a cipher font');
    const gidToChar = new Map();
    for (const [c, gid] of readCmap(dv, tables.cmap.off)) if (!gidToChar.has(gid)) gidToChar.set(gid, c);
    const g = tables.GSUB.off, featList = g + u16(g + 6), lookupList = g + u16(g + 8);
    const wanted = new Set();
    for (let i = 0, n = u16(featList); i < n; i++) {
      const o = featList + 2 + i * 6;
      if (tag4(o) !== 'rlig') continue;
      const f = featList + u16(o + 4);
      for (let j = 0, lc = u16(f + 2); j < lc; j++) wanted.add(u16(f + 4 + j * 2));
    }
    if (!wanted.size) throw new Error('no rlig feature: not a cipher font');
    const coverage = c => {
      const fmt = u16(c), out = [];
      if (fmt === 1) for (let i = 0, n = u16(c + 2); i < n; i++) out.push(u16(c + 4 + i * 2));
      else if (fmt === 2) for (let i = 0, n = u16(c + 2); i < n; i++) {
        const o = c + 4 + i * 6;
        for (let gid = u16(o), e = u16(o + 2); gid <= e; gid++) out.push(gid);
      }
      return out;
    };
    const gmap = new Map();
    for (const li of wanted) {
      const lk = lookupList + u16(lookupList + 2 + li * 2), type = u16(lk);
      for (let s = 0, sc = u16(lk + 4); s < sc; s++) {
        let st = lk + u16(lk + 6 + s * 2), t = type;
        if (t === 7) { t = u16(st + 2); st += u32(st + 4); }
        if (t !== 1) continue;
        const fmt = u16(st), cov = coverage(st + u16(st + 2));
        if (fmt === 1) { const d = u16(st + 4); cov.forEach(gid => gmap.set(gid, (gid + d) & 0xFFFF)); }
        else if (fmt === 2) cov.forEach((gid, i) => gmap.set(gid, u16(st + 6 + i * 2)));
      }
    }
    const sub = {};
    for (const [a, b] of gmap) {
      const ca = gidToChar.get(a), cb = gidToChar.get(b);
      if (ca && cb && /^[a-z0-9]$/.test(ca)) sub[ca] = cb;
    }
    if (!Object.keys(sub).length) throw new Error('rlig has no letter substitutions');
    info.sub = sub;
    return info;
  }

  // ---- sfnt writing ---------------------------------------------------------------
  class Writer {
    constructor() { this.parts = []; this.len = 0; }
    u8(...v) { this.parts.push(new Uint8Array(v)); this.len += v.length; }
    u16(...v) { for (const x of v) this.u8((x >> 8) & 0xFF, x & 0xFF); }
    u32(x) { this.u8((x >>> 24) & 0xFF, (x >> 16) & 0xFF, (x >> 8) & 0xFF, x & 0xFF); }
    tag(s) { this.u8(...Array.from(s, c => c.charCodeAt(0))); }
    bytes(b) { this.parts.push(b); this.len += b.length; }
    utf16(s) { for (const c of s) this.u16(c.charCodeAt(0)); }
    out() { return concat(...this.parts); }
  }

  // One rlig feature, one type 1 (single substitution) lookup, DFLT and latn.
  function buildGSUB(pairs) {  // pairs: [[gid, gid], ...] sorted by source gid
    const n = pairs.length;
    const scriptList = 2 + 2 * 6 + 12;   // count, 2 records, one shared Script (4) + LangSys (8)
    const featureList = 2 + 6 + 6;       // count, record, Feature
    const w = new Writer();
    w.u16(1, 0, 10, 10 + scriptList, 10 + scriptList + featureList);
    // ScriptList: both scripts point at the same Script record
    w.u16(2); w.tag('DFLT'); w.u16(14); w.tag('latn'); w.u16(14);
    w.u16(4, 0);                         // Script: defaultLangSys at +4, no LangSysRecords
    w.u16(0, 0xFFFF, 1, 0);              // LangSys: no reorder, no required feature, feature 0
    // FeatureList
    w.u16(1); w.tag('rlig'); w.u16(8);
    w.u16(0, 1, 0);                      // Feature: no params, lookup 0
    // LookupList
    w.u16(1, 4);
    w.u16(1, 0, 1, 8);                   // Lookup: type 1, flag 0, one subtable at +8
    w.u16(2, 6 + 2 * n, n);              // SingleSubstFormat2: coverage after the substitutes
    for (const [, b] of pairs) w.u16(b);
    w.u16(1, n);                         // CoverageFormat1
    for (const [a] of pairs) w.u16(a);
    return w.out();
  }

  function buildName(records) {  // {nameID: string}; Windows Unicode English only
    const ids = Object.keys(records).map(Number).sort((a, b) => a - b);
    const w = new Writer(), strings = new Writer();
    w.u16(0, ids.length, 6 + ids.length * 12);
    for (const id of ids) {
      const s = records[id], len = s.length * 2;
      w.u16(3, 1, 0x409, id, len, strings.len);
      strings.utf16(s);
    }
    return concat(w.out(), strings.out());
  }

  function checksum(bytes) {
    let sum = 0;
    const n = bytes.length & ~3;
    for (let i = 0; i < n; i += 4) sum = (sum + ((bytes[i] << 24 | bytes[i + 1] << 16 | bytes[i + 2] << 8 | bytes[i + 3]) >>> 0)) >>> 0;
    if (n < bytes.length) {
      let last = 0;
      for (let i = 0; i < 4; i++) last = (last << 8) | (bytes[n + i] || 0);
      sum = (sum + (last >>> 0)) >>> 0;
    }
    return sum;
  }

  function assemble(tables) {  // {tag: Uint8Array} -> ttf bytes
    const tags = Object.keys(tables).sort();
    if (tables.head) { tables.head = tables.head.slice(); new DataView(tables.head.buffer).setUint32(8, 0); }
    const numTables = tags.length;
    let entrySelector = 0; while ((2 << entrySelector) <= numTables) entrySelector++;
    const searchRange = (1 << entrySelector) * 16;
    const w = new Writer();
    w.u32(0x00010000); w.u16(numTables, searchRange, entrySelector, numTables * 16 - searchRange);
    let offset = 12 + numTables * 16;
    const padded = [];
    for (const tag of tags) {
      const data = tables[tag], pad = (4 - data.length % 4) % 4;
      w.tag(tag); w.u32(checksum(data)); w.u32(offset); w.u32(data.length);
      padded.push(data, new Uint8Array(pad));
      offset += data.length + pad;
    }
    const font = concat(w.out(), ...padded);
    if (tables.head) {
      const headOff = font.length && (() => {  // find head's offset from the directory just written
        for (let i = 0; i < numTables; i++) {
          const o = 12 + i * 16;
          if (String.fromCharCode(font[o], font[o + 1], font[o + 2], font[o + 3]) === 'head')
            return (font[o + 8] << 24 | font[o + 9] << 16 | font[o + 10] << 8 | font[o + 11]) >>> 0;
        }
      })();
      new DataView(font.buffer).setUint32(headOff + 8, (0xB1B0AFBA - checksum(font)) >>> 0);
    }
    return font;
  }

  // Build a cipher font from a base .ttf (web/base/*.ttf, or any Plex-like
  // TrueType). table: char -> char. side: 'Write' | 'Read'. Returns ttf bytes.
  function buildFont(baseBytes, table, fp, side, style = 'Regular') {
    const { dv, tables } = directory(baseBytes);
    const cmap = readCmap(dv, tables.cmap.off);
    const pairs = [];
    for (const [a, b] of Object.entries(table)) {
      if (a === b) continue;
      const ga = cmap.get(a), gb = cmap.get(b);
      if (ga && gb) pairs.push([ga, gb]);
    }
    pairs.sort((x, y) => x[0] - y[0]);
    const family = `Cipher ${fp}`;
    const typoStyle = style === 'Regular' ? side : `${style} ${side}`;
    const ps = `Cipher${fp}-${style === 'Regular' ? '' : style}${side}`;
    const legacyStyle = ['Regular', 'Bold', 'Italic', 'BoldItalic'].includes(style) ? style.replace('BoldItalic', 'Bold Italic') : 'Regular';
    const old = readNames(dv, tables.name.off);
    const names = {};
    for (const id of [0, 7, 8, 9, 11, 13, 14]) if (old[id]) names[id] = old[id].replace(/IBM Plex Serif/g, family).replace(/IBM Plex/g, family).replace(/Cipher Base/g, family);
    names[1] = `${family} ${side}`;
    names[2] = legacyStyle;
    names[3] = `0.1;${ps}`;
    names[4] = legacyStyle === 'Regular' ? `${family} ${side}` : `${family} ${side} ${legacyStyle}`;
    names[5] = 'Version 0.1';
    names[6] = ps;
    names[16] = family;
    names[17] = typoStyle;
    const out = {};
    for (const [tag, { off, len }] of Object.entries(tables)) {
      if (tag === 'GSUB' || tag === 'name' || tag === 'DSIG') continue;
      out[tag] = baseBytes.subarray(off, off + len);
    }
    out.GSUB = buildGSUB(pairs);
    out.name = buildName(names);
    return assemble(out);
  }

  return { sha256, hex, fingerprint, permutation, invert, apply, complete, parseFont, buildFont, styleOf, LOWER, DIGITS };
})();
if (typeof module !== 'undefined') module.exports = Cipher;
