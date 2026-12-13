"""Recompute fresh-run consistency; never treats blocked tests as passes."""
import json, pathlib, collections, hashlib
root=pathlib.Path(__file__).resolve().parents[2]; p=root/'research/readiness_20261213'
a=[json.loads(x) for x in (p/'audit.jsonl').read_text().splitlines()]
old={(x['id'],x['arm']):x for x in map(json.loads,(root/'research/study/audit.jsonl').read_text().splitlines())}
r={'audits':len(a),'passes':dict(collections.Counter(x['arm'] for x in a if not x['absent'])),'digest_mismatches':sum(x['digest']!=old[x['id'],x['arm']]['digest'] for x in a),'structural_problems':sum(len(x['problems']) for x in a)}
(p/'fresh_summary.json').write_text(json.dumps(r,indent=2)+'\n');print(json.dumps(r,indent=2))
