import json, collections, random, statistics, pathlib
root=pathlib.Path(__file__).resolve().parents[1]
def read(p): return [json.loads(x) for x in p.read_text().splitlines()]
a=read(root/'results/audit.jsonl'); runs=read(root/'results/contrast.jsonl'); keyed={(x['id'],x['arm']):x for x in a}; family={x['id']:x['family'] for x in runs}
assert len(a)==300 and len(runs)==1500
assert all(x['digest']==keyed[x['id'],x['arm']]['digest'] for x in runs)
clusters=collections.defaultdict(list); pairs=collections.Counter()
for x in a:
 if x['arm']=='full':
  f=int(not x['absent']); n=int(not keyed[x['id'],'name']['absent']);pairs[f'{f},{n}']+=1;clusters[family[x['id']]].append(f-n)
random.seed(1212); vals=list(clusters.values()); draws=sorted(statistics.mean(z for g in random.choices(vals,k=len(vals)) for z in g) for _ in range(10000))
lex=read(root/'results/lexical_sensitivity.jsonl');exports=json.loads((root/'results/export.json').read_text())
result={'tasks':150,'families':len(vals),'timed_invocations':len(runs),'audit_invocations':len(a),'pairs':dict(pairs),'difference':sum(sum(v) for v in vals)/150,'family_bootstrap_95':[draws[249],draws[9749]],'identity_ablation':{arm:{k:sum(x[k] for x in lex if x['arm']==arm) for k in ['raw','without_app_identity']} for arm in ['full','name']},'archive_trials':len(exports),'input_comparisons':sum(x['input'] for x in exports)}
(root/'results/summary.json').write_text(json.dumps(result,indent=2)); print(json.dumps(result,indent=2))
