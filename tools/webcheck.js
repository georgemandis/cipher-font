// Node side of tools/webcheck.py: drive web/cipher.js from the command line.
//   node tools/webcheck.js table <key>                      -> JSON table
//   node tools/webcheck.js build <base.ttf> <key> <side> <out.ttf>
//   node tools/webcheck.js parse <font.ttf>                 -> JSON {sub, side, ...}
const fs = require('fs');
const path = require('path');
const Cipher = require(path.join(__dirname, '..', 'web', 'cipher.js'));
const [cmd, ...a] = process.argv.slice(2);
if (cmd === 'table') {
  const t = Cipher.permutation(a[0]);
  console.log(JSON.stringify({ fp: Cipher.fingerprint(a[0]), table: t }));
} else if (cmd === 'build') {
  const [base, key, side, out] = a;
  let table = Cipher.permutation(key);
  if (side === 'Read') table = Cipher.invert(table);
  fs.writeFileSync(out, Cipher.buildFont(new Uint8Array(fs.readFileSync(base)), table, Cipher.fingerprint(key), side));
} else if (cmd === 'parse') {
  console.log(JSON.stringify(Cipher.parseFont(new Uint8Array(fs.readFileSync(a[0])))));
} else {
  console.error('usage: table <key> | build <base> <key> <side> <out> | parse <font>');
  process.exit(2);
}
