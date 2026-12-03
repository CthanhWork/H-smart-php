from __future__ import annotations
import concurrent.futures, hashlib, json, mimetypes, os, re, sys, time, urllib.parse, urllib.request
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CATALOG = ROOT / 'backend/database/seeders/data/household_demo_catalog.json'
ASSET_ROOT = ROOT / 'backend/database/seeders/assets'
LICENSES = 'cc0,pdm,by,by-sa'
UA = 'HSmartUsedHouseholdDemo/1.0 (contact: demo@example.invalid)'

# Explicit topic terms keep Openverse's broad text search from filling a category
# with unrelated photos. A category may define extra alternates in `search_queries`.

def norm(s): return re.sub(r'[^a-z0-9]+', ' ', (s or '').lower()).strip()
def api(q, page):
    params = urllib.parse.urlencode({'q':q,'page_size':20,'page':page,'license':LICENSES,'mature':'false'})
    req=urllib.request.Request('https://api.openverse.org/v1/images/?'+params,headers={'User-Agent':UA})
    with urllib.request.urlopen(req,timeout=35) as r: return json.load(r)
def fetch_bytes(url):
    req=urllib.request.Request(url,headers={'User-Agent':UA})
    with urllib.request.urlopen(req,timeout=45) as r:
        data=r.read(15_000_001)
        if len(data)>15_000_000: raise ValueError('image too large')
        ctype=r.headers.get_content_type()
    if ctype not in ('image/jpeg','image/png','image/webp','image/gif'): raise ValueError('not supported image: '+ctype)
    return data,ctype

def extension(ctype): return {'image/jpeg':'.jpg','image/png':'.png','image/webp':'.webp','image/gif':'.gif'}[ctype]
def is_image(data,ctype):
    return ((ctype=='image/jpeg' and data.startswith(b'\xff\xd8\xff')) or
            (ctype=='image/png' and data.startswith(b'\x89PNG\r\n\x1a\n')) or
            (ctype=='image/webp' and data[:4]==b'RIFF' and data[8:12]==b'WEBP') or
            (ctype=='image/gif' and data[:6] in (b'GIF87a',b'GIF89a')))

def main():
    catalog=json.loads(CATALOG.read_text(encoding='utf-8'))
    ASSET_ROOT.mkdir(parents=True,exist_ok=True)
    manifest={'source':'Openverse API','license_filter':LICENSES,'categories':{}}
    used_hashes=set()
    for ci,cat in enumerate(catalog['categories'],1):
        slug=cat['slug']; keywords=[norm(k) for k in cat['keywords']]
        queries=cat.get('search_queries',[cat['query']])
        candidates=[]; seen=set(); used_creators=set()
        for q in queries:
            for page in range(1,7):
                try: result=api(q,page)
                except Exception as e:
                    print(f'API retry {slug} page={page}: {e}',file=sys.stderr,flush=True); time.sleep(2); continue
                for item in result.get('results',[]):
                    iid=item.get('id')
                    if iid and iid not in seen and item.get('license') in {'cc0','pdm','by','by-sa'} and not item.get('mature'):
                        seen.add(iid); candidates.append(item)
                if len(candidates)>=180: break
                if page>=result.get('page_count',0): break
                time.sleep(.3)
            if len(candidates)>=180: break
        # Topic relevance: query nouns and aliases must appear in title, tags, or description.
        selected=[]
        rejected_terms=['advertisement','icon','symbol','logo','illustration','toy','transformer','recipe','smoothie','wall-e','radiator','guide','installation','distribute','flood relief','closet office','bedroom reveal','kitchen reveal','interior design','kitchen cabinets','kitchen tour','washing symbols','coffee machine','espresso machine']
        for item in candidates:
            text=norm(' '.join([str(item.get('title') or ''),str(item.get('description') or ''), ' '.join(str(t.get('name') or '') for t in (item.get('tags') or []) if isinstance(t,dict))]))
            creator=norm(item.get('creator') or '')
            title=norm(item.get('title') or '')
            if any(k and k in text for k in keywords) and not any(term.strip() in f' {text} ' for term in rejected_terms) and not any(term in text for term in ('advertisement','symbol','icon','illustration','transformer','espresso machine','coffee machine','kitchen cabinets','kitchen tour','filter and water softener installation','flood relief')):
                # Prefer different photographers so one photo series cannot dominate a category.
                if creator and creator in used_creators and len(selected) < 10: continue
                if creator: used_creators.add(creator)
                selected.append(item)
        print(f'[{ci}/20] {slug}: {len(selected)} relevant candidates from {len(candidates)}',flush=True)
        saved=[]; local_hashes=set()
        for item in selected:
            if len(saved)==20: break
            try:
                try:
                    data,ctype=fetch_bytes(item.get('thumbnail') or item.get('url'))
                except Exception:
                    data,ctype=fetch_bytes(item.get('url') or item['thumbnail'])
                if not is_image(data,ctype): continue
                sha=hashlib.sha256(data).hexdigest()
                if sha in used_hashes or sha in local_hashes: continue
                path=f'{slug}/{len(saved)+1:02d}-{sha[:12]}{extension(ctype)}'
                dest=ASSET_ROOT/path; dest.parent.mkdir(parents=True,exist_ok=True); dest.write_bytes(data)
                landing=item.get('foreign_landing_url') or item.get('url')
                saved.append({'file':path.replace('\\','/'),'sha256':sha,'title':item.get('title'),'creator':item.get('creator'),'creator_url':item.get('creator_url'),'landing_url':landing,'license':item.get('license'),'license_version':item.get('license_version'),'license_url':item.get('license_url'),'attribution':item.get('attribution'),'provider':item.get('provider'),'query':item.get('source_query',cat['query']),'width':item.get('width'),'height':item.get('height')})
                used_hashes.add(sha); local_hashes.add(sha)
            except Exception as e:
                print(f"skip {slug} {item.get('id')}: {e}",file=sys.stderr,flush=True)
                time.sleep(2.5)
        manifest['categories'][slug]=saved
        (ASSET_ROOT/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
        if len(saved)<20: print(f'ERROR {slug}: obtained {len(saved)}/20',file=sys.stderr,flush=True)
    counts={k:len(v) for k,v in manifest['categories'].items()}
    print('RESULT',json.dumps(counts,ensure_ascii=False),flush=True)
    if len(counts)!=20 or any(n!=20 for n in counts.values()): raise SystemExit('Catalog is incomplete; tune category queries/keywords and rerun.')
    referenced={item['file'] for items in manifest['categories'].values() for item in items}
    for slug in manifest['categories']:
        category_dir=(ASSET_ROOT/slug).resolve()
        if ASSET_ROOT.resolve() not in category_dir.parents: raise RuntimeError('Invalid asset directory')
        for path in category_dir.iterdir():
            if path.is_file() and path.relative_to(ASSET_ROOT).as_posix() not in referenced: path.unlink()
    lines=['# Image attribution','', 'Product photos are illustrative demo images. Each file is locally bundled from Openverse results; verify each source and license before redistributing the bundle.','']
    for cat in catalog['categories']:
        lines += ['## '+cat['name'],'']
        for im in manifest['categories'][cat['slug']]: lines.append(f"- `{im['file']}` — {im['attribution'] or im['title']}; [source]({im['landing_url']}); [license]({im['license_url']})")
        lines.append('')
    (ASSET_ROOT/'ATTRIBUTION.md').write_text('\n'.join(lines),encoding='utf-8')
if __name__=='__main__': main()
