// Builds the stand-alone web version into web-dist/ from index.html + web/.
// Usage: npm install && npm run build
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const root = path.join(__dirname, '..'), out = path.join(root, 'web-dist');
const read = f => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');
let s = read('index.html');
const swap = (from, to, count = 1) => {
  const n = s.split(from).length - 1;
  if (n !== count) throw new Error(`expected ${count} of, found ${n}: ${from}`);
  s = s.split(from).join(to);
};

// screens: only the parts tied to the artifact runtime change
swap("'/_blob/'+encodeURIComponent(d.id)", 'blobUrl(d.id)', 3);
swap("let seedP=null;const getSeed=()=>seedP||(seedP=fetch('seed.json').then(r=>{if(!r.ok)throw 0;return r.json()}));", "const getSeed=()=>Promise.reject(new Error('offline'));");
swap(' try{const d=await getSeed();const jobs=[];', ' try{const d=await pickSeed();const jobs=[];');
swap('保存先につながっていません。Excelの11月分を表示しています（入力しても保存されません）。', '保存先につながっていません。通信を確認して、開き直してください。');
swap('の内容を取り込みます。</p>', 'の内容（seed.json）を取り込みます。</p>');
swap('${trend()}</section></div>`;', '${trend()}</section></div>${S.staff ? \'<p class="note" style="margin-top:28px">社員用の合言葉で開いています。</p><button class="btn ghost" data-act="admin">管理者の合言葉で開き直す</button>\' : \'\'}`;');
swap("else if(a==='newmonth')newMonth();", "else if(a==='newmonth')newMonth();else if(a==='admin')switchLogin();");

// page: app code moves to app.js, loaded only after the passphrase is accepted
const a = s.lastIndexOf('<script>'), b = s.lastIndexOf('</script>');
if (a < 0 || s.indexOf('<script>') !== a) throw new Error('expected exactly one inline script');
const app = s.slice(a + 8, b);
new Function(app); // syntax check
s = s.slice(0, a) + '<script src="supabase.js"></script>\n<script src="shim.js"></script>' + s.slice(b + 9);
s = s.replace(/<meta name="claude:search"[^>]*>\n?/, '');
const name = /<title>([^<]*)<\/title>/.exec(s)[1];
swap('</head>', `<meta name="robots" content="noindex,nofollow">
<meta name="referrer" content="no-referrer">
<meta name="theme-color" content="#c4ebfa">
<meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="${name}">
<link rel="manifest" href="manifest.webmanifest"><link rel="icon" href="icon-192.png"><link rel="apple-touch-icon" href="icon-180.png">
<style>${read('web/gate.css')}</style>
</head>`);
swap('<body>', '<body class="locked">\n' + read('web/gate.html').trim());

// icon: a white ledger on blue, full square (phones round the corners themselves)
function png(size) {
  const k = size / 256, px = Buffer.alloc((size * 4 + 1) * size), hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const inR = (x, y, X, Y, W, H, r) => { if (x < X || y < Y || x >= X + W || y >= Y + H) return false; const dx = Math.max(X + r - x, x - (X + W - r), 0), dy = Math.max(Y + r - y, y - (Y + H - r), 0); return dx * dx + dy * dy <= r * r; };
  const g0 = hex('#3f7bff'), g1 = hex('#1240e0'), lines = [[108, 44], [138, 58], [168, 36]];
  const at = (x, y) => {
    if (inR(x, y, 56, 44, 144, 168, 14)) {
      if (y < 86) return hex('#8fd6f2');
      for (const [ly, w] of lines) if (y >= ly && y < ly + 10 && ((x >= 74 && x < 114) || (x >= 182 - w && x < 182))) return g1;
      return [255, 255, 255];
    }
    const t = (x + y) / 512; return g0.map((c, i) => c + (g1[i] - c) * t);
  };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const c = [0, 0, 0]; for (const dy of [.25, .75]) for (const dx of [.25, .75]) at((x + dx) / k, (y + dy) / k).forEach((v, i) => { c[i] += v / 4; });
    const o = y * (size * 4 + 1) + 1 + x * 4; px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; px[o + 3] = 255;
  }
  const chunk = (t, d) => { const h = Buffer.alloc(4), e = Buffer.alloc(4), body = Buffer.concat([Buffer.from(t), d]); h.writeUInt32BE(d.length); e.writeUInt32BE(zlib.crc32(body)); return Buffer.concat([h, body, e]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(px)), chunk('IEND', Buffer.alloc(0))]);
}

fs.mkdirSync(out, { recursive: true });
const put = (f, d) => fs.writeFileSync(path.join(out, f), d);
put('index.html', s); put('app.js', app); put('shim.js', read('web/shim.js')); put('vercel.json', read('web/vercel.json'));
fs.copyFileSync(path.join(root, 'node_modules/@supabase/supabase-js/dist/umd/supabase.js'), path.join(out, 'supabase.js'));
for (const n of [180, 192, 512]) put(`icon-${n}.png`, png(n));
put('manifest.webmanifest', JSON.stringify({ name, short_name: name, lang: 'ja', start_url: './', display: 'standalone', background_color: '#ffffff', theme_color: '#c4ebfa', icons: [192, 512].map(n => ({ src: `icon-${n}.png`, sizes: `${n}x${n}`, type: 'image/png' })) }, null, 1));
console.log('built web-dist:', fs.readdirSync(out).join(', '));
