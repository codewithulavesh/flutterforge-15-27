# FlutterForge exploratory research artifact
Start with submission/FlutterForge_Final_Manuscript.pdf and submission/FlutterForge_Replication_Guide.pdf. The artifact archive itself excludes submission to avoid recursive bundles.

Quick recomputation (Python standard library):
```
python3 analysis/reproduce.py
```
Source reruns: install snapshot/package-lock.json via npm ci, then use the commands in protocol/design.md and the replication guide. Snapshot contains the evaluated working-tree files; a base commit alone is insufficient. Fresh records are results/*.jsonl. Original records and build evidence are snapshot/research/study/. Corrected replication outcomes and earlier failures are both retained.

The study is exploratory. The independent counter contract is supplied as engineering material, not executed evidence. No held-out evaluation, agent superiority, security guarantee or productivity effect is claimed.
