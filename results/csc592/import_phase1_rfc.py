"""Import Phase 1 RFC results from the December 8 archives and saved follow-ups."""
import argparse,pathlib,gzip,json,csv,zipfile,hashlib,collections as C,sys
cli=argparse.ArgumentParser(description=__doc__)
cli.add_argument('archive_directory',type=pathlib.Path)
cli.add_argument('saved_baseline_directory',type=pathlib.Path)
args=cli.parse_args()
archives=args.archive_directory
live=args.saved_baseline_directory
s=pathlib.Path(__file__).resolve().parent
checkout=s.parents[1]
sys.path[:0]=[str(s),str(checkout)]
from build_tables import special_text
from workbench.scoring import apply,equal
from evaluation.array_identities_intent import unordered
with gzip.open(s/'explicit-structured/corpus/cases.json.gz','rt',encoding='utf8') as f: fixtures=json.load(f)
roster={(m,r,g,k.removesuffix('__json_dot')) for m in '2b 4b 9b-m 9b-s luna-medium luna-none perchance sol vl8b'.split() for r in ('none','review') for g in ('bare','explained') for k in fixtures if k.endswith('__json_dot')}
found={}
def score(text,start,expected):
 # Use JSON syntax only and genuine RFC positional patch application.
 try:
  parsed=json.loads(text)
  if not isinstance(parsed,list):return False
  for op in parsed:
   if not isinstance(op,dict):return False
   if any(not isinstance(op.get(k),str) or (op[k] and not op[k].startswith('/')) for k in ('path','from') if k=='path' or k in op): return False
  return equal(unordered(apply(start,parsed,'json_patch')),unordered(expected))
 except (ValueError,TypeError,KeyError,IndexError,RecursionError):return False
def take(k,raw,source,replace=False):
 assert k in roster
 m,rev,g,c=k
 j=json.loads(raw);t=j['test'];ref=fixtures[c+'__json_dot']
 assert t['id']==c and t['source']['initial_state']==ref['initial_state'] and t['expected_state']==ref['expected_state'],k
 run=j.get('run') or {}; archived=run.get('score') or {}
 reply=(run.get('outputs') or {}).get('patch')
 status=j['status']
 available=status=='answered' and isinstance(reply,str)
 conv=lambda x:'' if type(x) is not bool else str(x).lower()
 if available:
  original=archived.get('state_exact_match',archived.get('exact_match'))
  strict=score(reply,ref['initial_state'],ref['expected_state'])
  special=strict or score(special_text(reply),ref['initial_state'],ref['expected_state'])
 else:original=strict=special=None
 row=dict(model=m,review={'none':'off','review':'on'}[rev],guidance=g,case=c,
  archived_exact=conv(original),strict_exact=conv(strict),special_case_exact=conv(special),
  source_status=status,source=source,receipt_sha256=hashlib.sha256(raw).hexdigest())
 if k not in found or replace or (available and not found[k]['strict_exact']):found[k]=row
for f in sorted(archives.glob('standard-json-patch-baseline-*.zip')):
 with zipfile.ZipFile(f) as z:
  for n in z.namelist():
   if '/results/explicit/' not in n or not n.endswith('.json'):continue
   m,_,_,rev,g,case=n.split('/')[-6:]
   take((m,rev,g,case[:-5]),z.read(n),f.name)
print('archive',len(found),flush=True)
for k in sorted(roster):
 if k in found and found[k]['strict_exact']:continue
 m,rev,g,c=k; f=live/m/'results/explicit'/rev/g/(c+'.json')
 if f.exists():take(k,f.read_bytes(),'later-saved-receipt')
resolved=json.loads((live/'completion-followups/resolved.json').read_bytes())['completed']
for key,r in sorted(resolved.items()):
 m,typ,rev,g,c=key.split('/')
 if typ=='explicit':take((m,rev,g,c),(live/r['accepted_receipt']).read_bytes(),'verified-retry',True)
assert set(found)==roster
print('final',C.Counter((r['source_status'],bool(r['strict_exact'])) for r in found.values()),flush=True)
print('baseline',C.Counter(k[0] for k,r in found.items() if k[1:3]==('none','bare') and '__no_op' not in k[3] and r['special_case_exact']=='true'),flush=True)
with (s/'tables/phase1-rfc-evidence.csv').open('w',encoding='utf-8',newline='') as f:
 w=csv.DictWriter(f,fieldnames=list(next(iter(found.values()))),lineterminator='\n')
 w.writeheader();w.writerows(found[k] for k in sorted(found))
