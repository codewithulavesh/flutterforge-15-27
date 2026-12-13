import statistics as s,json
data=json.load(open('export.json'))
for id in ['B001','I001','A001','agent']:
 a=[r for r in data if r['id']==id];v=[r['ms'] for r in a[1:]]
 print(id,a[0],min(v),s.median(v),max(v))
print(sum(x['input'] for x in data))
