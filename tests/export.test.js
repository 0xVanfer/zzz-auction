/* 导出回归：普通 JSON 与含图标 ZIP，校验字段、条目数与每个文件的 CRC32。 */
const { createEnv, vm } = require('./dom.mock');

const results = [];
const check = (name, ok, detail) => results.push([name, !!ok, detail]);

function crc32(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1));
  }
  return (~c) >>> 0;
}

function readZip(buf) {
  const entries = [];
  let off = 0;
  while (off + 30 <= buf.length && buf.readUInt32LE(off) === 0x04034b50) {
    const method = buf.readUInt16LE(off + 8);
    const crc = buf.readUInt32LE(off + 14);
    const csize = buf.readUInt32LE(off + 18);
    const usize = buf.readUInt32LE(off + 22);
    const fnlen = buf.readUInt16LE(off + 26);
    const exlen = buf.readUInt16LE(off + 28);
    const name = buf.toString('utf8', off + 30, off + 30 + fnlen);
    const data = buf.subarray(off + 30 + fnlen + exlen, off + 30 + fnlen + exlen + csize);
    entries.push({ name, crc, csize, usize, data, method, ok: crc32(data) === crc });
    off += 30 + fnlen + exlen + csize;
  }
  return { entries, consumed: off, total: buf.length };
}

(async () => {
  const { ctx } = createEnv();
  await new Promise(resolve => setTimeout(resolve, 60));
  vm.runInContext(
    'downloadBlob = (blob, name) => { globalThis.__blob = blob; globalThis.__name = name; };',
    ctx
  );

  vm.runInContext('exportCatalog()', ctx);
  const jsonBlob = ctx.__blob;
  check('json export named', ctx.__name === 'zzz-auction-catalog.json', ctx.__name);
  check('json export is json', jsonBlob.type === 'application/json', jsonBlob.type);
  const plain = JSON.parse(await jsonBlob.text());
  check('json export rows', plain.length === 355, plain.length);
  check('json export fields', plain.every(r => Object.keys(r).join('|') === 'category|quality|warehouse|value'), Object.keys(plain[0]).join('|'));
  check('json export no icon', plain.every(r => !('icon' in r)), '');

  await vm.runInContext('exportPackage()', ctx);
  const zipBlob = ctx.__blob;
  check('zip export named', ctx.__name === 'zzz-auction-full.zip', ctx.__name);
  const buf = Buffer.from(await zipBlob.arrayBuffer());
  const zip = readZip(buf);
  check('zip central directory follows', zip.consumed > 0 && zip.consumed < zip.total && buf.readUInt32LE(zip.consumed) === 0x02014b50, zip.consumed + '/' + zip.total);
  check('zip entry count', zip.entries.length === 356, zip.entries.length);
  check('zip all crc valid', zip.entries.every(e => e.ok), zip.entries.filter(e => !e.ok).map(e => e.name).join(','));
  check('zip store mode', zip.entries.every(e => e.method === 0), zip.entries.filter(e => e.method !== 0).length);
  check('zip has catalog', zip.entries.some(e => e.name === 'catalog.json'), zip.entries[0].name);
  const packaged = JSON.parse(zip.entries.find(e => e.name === 'catalog.json').data.toString('utf8'));
  check('zip catalog rows', packaged.length === 355, packaged.length);
  check('zip catalog has icon', packaged.every(r => typeof r.icon === 'string' && r.icon.length > 0), packaged[0].icon);
  const names = new Set(zip.entries.map(e => e.name));
  check('zip icons present', packaged.every(r => names.has(r.icon)), packaged.filter(r => !names.has(r.icon)).length);
  check('zip icon bytes valid', zip.entries.filter(e => e.name.endsWith('.png')).every(e => e.data[0] === 0x89 && e.data[1] === 0x50), '');
  check('zip reasonble size', buf.length > 4000000 && buf.length < 8000000, buf.length);

  const bad = results.filter(r => !r[1]);
  if (bad.length) {
    console.error('FAILED CHECKS');
    bad.forEach(r => console.error(' -', r[0], JSON.stringify(r[2])));
    process.exitCode = 1;
  } else {
    console.log('export.test.js: ' + results.length + ' checks passed');
  }
})().catch(e => {
  console.error('RUNTIME ERROR', e.stack);
  process.exitCode = 1;
});
