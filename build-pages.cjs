const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { scripts } = require('./package.json');
const vendor = scripts.vendor.match(/--outfile=(vendor\/supabase\.(?:mjs|js))\b/)?.[1];
if (!vendor) throw Error('Supabase-Browserdatei nicht in package.json gefunden.');
const shortSha = (process.env.GITHUB_SHA || crypto.randomBytes(6).toString('hex')).slice(0,12);
const release = `${shortSha}-${process.env.GITHUB_RUN_ID || Date.now()}-${process.env.GITHUB_RUN_ATTEMPT || 1}`;
if (!/^[a-f0-9]{12}-[0-9]+-[0-9]+$/.test(release)) throw Error('Ungültige Build-Version.');
const tag = `?v=${release}`;
const read = p => fs.readFileSync(p,'utf8');
const replace = (text, from, to) => {
  if (text.split(from).length !== 2) throw Error(`Build-Stelle fehlt oder ist mehrdeutig: ${from}`);
  return text.replace(from, () => to);
};
let html = replace(read('index.html'),'</head>',`<meta name="fk-release" content="${release}"></head>`);
html = replace(html,'./style.css',`./style.css${tag}`);
html = replace(html,'./app.js',`./app.js${tag}`);
let app = replace(read('app.js'),'./config.js',`./config.js${tag}`);
// Auf Pages immer .js mit JavaScript-MIME-Typ, auch wenn der lokale Build .mjs erzeugt.
const importPath=app.match(/import\(['"](\.\/vendor\/supabase\.(?:mjs|js))['"]\)/)?.[1];
if (!importPath) throw Error('Supabase-Import nicht gefunden.');
app = replace(app,importPath,`./vendor/supabase.js${tag}`);
require('esbuild').transformSync(app, {loader:'js', format:'esm', sourcefile:'app.js'});

fs.accessSync(vendor,fs.constants.R_OK);
fs.mkdirSync(path.join('dist','vendor'),{recursive:true});
for (const f of ['config.js','style.css','icon.svg','icon-192.png','icon-512.png','manifest.webmanifest']) fs.copyFileSync(f,path.join('dist',f));
fs.copyFileSync(vendor,path.join('dist','vendor','supabase.js'));
fs.writeFileSync(path.join('dist','index.html'),html);
fs.writeFileSync(path.join('dist','app.js'),app);
fs.writeFileSync(path.join('dist','release.txt'),release+'\n');
