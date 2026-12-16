"""Check the publishable directory before uploading it; never print any keys."""
import json, re
from pathlib import Path
base=Path(__file__).resolve().parents[1]/'docs'
expected={'.nojekyll','api.js','app.js','config.js','icon-192.png','icon-512.png','icon.svg','index.html','manifest.webmanifest','model.js','style.css','sw.js'}
expected.update({'talk.css', 'blindbox-catalog.js', 'talk.js', 'mood.css', 'blindbox.css', 'blindbox.js', 'mood.js', 'interaction-home.css', 'talk-topics.js', 'interaction-home.js','period.js','period.css'})
expected.update({'icon-letter.svg','icon-letter-180.png','icon-letter-192.png','icon-letter-512.png'})
assert {p.name for p in base.iterdir()}==expected, 'Unexpected files in published directory; stop release.'
for p in base.iterdir():
 assert p.is_file() and not p.is_symlink()
 if p.suffix=='.png': continue
 s=p.read_text()
 assert not re.search(r'sb_secret_[A-Za-z0-9_-]{12,}',s), 'Secret key in deployment'
 assert not re.search(r'postgres(?:ql)?://',s), 'Database connection string in deployment'
 for secret in re.findall(r'eyJ[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+',s):
  import base64
  body=secret.split('.')[1]; claims=json.loads(base64.urlsafe_b64decode(body+'='*(-len(body)%4)))
  assert claims.get('role')=='anon','Unexpected JWT in deployment'
app=(base/'index.html').read_text()
assert "'unsafe-inline'" not in app and 'https://*.supabase.co' in app and 'no-referrer' in app
manifest=json.loads((base/'manifest.webmanifest').read_text())
assert manifest['start_url']==manifest['scope']=='./'
assert all((base/e['src']).is_file() for e in manifest['icons'])
print('Deployable directory passed allowlist, credential, CSP and PWA relative-path checks.')
