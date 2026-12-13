import json,random,statistics as st,math,collections,csv,pathlib
def read(n):return [json.loads(x) for x in open(n+'.jsonl')]
r=read('contrast')
a={(x['id'],x['arm']):x for x in read('audit')}
assert len(r)==1500 and len(a)==300
for x in r:
 y=a[x['id'],x['arm']]
 assert x['digest']==y['digest'] and x['files']>0
 y.setdefault('times',[]).append(x['ms'])
 y.update({k:x[k] for k in ('family','tier','lines','paths')})
assert all(len(x['times'])==5 for x in a.values())
print('structural issues',sum(bool(x['problems']) for x in a.values()))
rows=[]
for (id,arm),x in a.items():
 if arm!='full':continue
 y=a[id,'name']
 rows.append(dict(id=id,tier=x['tier'],family=x['family'],domain=x['domain'],sameDomain=int(x['domain']==y['domain']),sameEntities=int(x['entities']==y['entities']),samePaths=int(x['paths']==y['paths']),sameCode=int(x['digest']==y['digest']),full=int(not x['absent']),name=int(not y['absent']),lines=x['lines'],ms=st.median(x['times']),name_ms=st.median(y['times'])))
with open('pairs.csv','w') as f:
 w=csv.DictWriter(f,fieldnames=rows[0]);w.writeheader();w.writerows(rows)
for t in ['basic','intermediate','advanced','all']:
 g=[x for x in rows if t in ('all',x['tier'])]
 print(t,*(sum(x[k] for x in g) for k in ['sameDomain','sameEntities','samePaths','sameCode','full','name']),collections.Counter((x['full'],x['name']) for x in g))
for k in ['ms','name_ms','lines']:
 v=[x[k] for x in rows]
 print(k,'min Q1 median Q3 max mean SD',*[round(z,4) for z in [min(v),*st.quantiles(v,method='inclusive'),max(v),st.mean(v),st.stdev(v)]])
b=sum(x['full']>x['name'] for x in rows);c=sum(x['full']<x['name'] for x in rows)
print('McNemar exact',min(1,2*sum(math.comb(b+c,i) for i in range(min(b,c)+1))/2**(b+c)))
random.seed(1212)
clusters=collections.defaultdict(list)
for x in rows:clusters[x['family']].append(x['full']-x['name'])
vals=list(clusters.values())
draws=sorted(st.mean(i for group in random.choices(vals,k=len(vals)) for i in group) for _ in range(10000))
print('families, bootstrap endpoints',len(vals),draws[249],draws[9749])
print('empty term lists',sum(not x['terms'] for x in a.values()))
for p in sorted(pathlib.Path('checks').glob('*/analysis.json')):
 print(p.parent.name,collections.Counter(x['severity'] for x in json.load(open(p))['diagnostics']))
