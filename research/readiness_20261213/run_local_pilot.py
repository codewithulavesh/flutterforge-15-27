"""Run an exploratory six-task pilot outside the restricted authoring session.
No model download, provider fallback, or changes to existing result directories.
"""
import datetime, hashlib, json, os, pathlib, subprocess, urllib.request
root=pathlib.Path(__file__).resolve().parents[2]
stamp=datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ')
out=root/'research/agent_runs'/('qwen35_4b_'+stamp)
out.mkdir(parents=True,exist_ok=False)
model='qwen3.5:4b'
try:
 with urllib.request.urlopen('http://127.0.0.1:11434/api/tags',timeout=10) as response: tags=json.load(response)
 selected=next(x for x in tags['models'] if x.get('name')==model or x.get('model')==model)
 (out/'ollama_model.json').write_text(json.dumps(selected,indent=2))
except Exception as error:
 (out/'preflight_error.txt').write_text(str(error))
 raise SystemExit('Ollama/model unavailable. Start Ollama with qwen3.5:4b installed, then rerun. No experiment was run.')
for command in [['flutter','--version'],['docker','info','--format','{{.ServerVersion}}']]:
 result=subprocess.run(command,capture_output=True,text=True,cwd=root)
 (out/(command[0]+'_preflight.log')).write_text(result.stdout+result.stderr)
 if result.returncode:raise SystemExit(command[0]+' preflight failed; see '+str(out))
files=[* (root/'server/platform').rglob('*.ts'),root/'package-lock.json',root/'research/bench/run_agentic.ts',root/'research/bench/evaluate_project.ts',root/'research/bench/subnets/agentic6.json']
(out/'source_manifest.json').write_text(json.dumps({str(p.relative_to(root)):hashlib.sha256(p.read_bytes()).hexdigest() for p in files},indent=2))
(out/'PROTOCOL.md').write_text('Exploratory pilot: B001, B009, I001, I009, A001, A017; one run each; no task replacement; local qwen3.5:4b only; 600 seconds and 30 model calls per task. Retain all failures. Generic acceptance is diagnostic and cannot establish functional accuracy. No model ranking or population success-rate inference. Model digest and source hashes are recorded before execution.\n')
env=os.environ.copy();env.update(FLUTTERFORGE_OLLAMA_MODEL=model,FLUTTERFORGE_LLM_REASONING_EFFORT='none')
cmd=['node','--import','tsx/esm','research/bench/run_agentic.ts','--tasks','research/bench/subnets/agentic6.json','--out',str(out.relative_to(root)),'--max-wall-ms','600000','--max-model-calls','30']
with (out/'driver.log').open('w') as log: result=subprocess.run(cmd,cwd=root,env=env,stdout=log,stderr=subprocess.STDOUT)
print('Retained results:',out)
raise SystemExit(result.returncode)
