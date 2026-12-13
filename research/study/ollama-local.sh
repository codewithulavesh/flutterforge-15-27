#!/bin/bash
# Run from repository root. Never select a hosted model or reuse a workspace.
set -eu
export FLUTTERFORGE_OLLAMA_MODEL=qwen3.5:4b
export FLUTTERFORGE_LLM_REASONING_EFFORT=none
export FLUTTERFORGE_SANDBOX_REQUIRE_ISOLATION=true
node --input-type=module <<'JS'
const endpoint='http://127.0.0.1:11434/api/tags';
try {
 const response=await fetch(endpoint,{redirect:'error',signal:AbortSignal.timeout(5000)});
 if(!response.ok) throw Error('Ollama returned '+response.status);
 const {models}=await response.json();
 const model=models.find(m=>m.name===process.env.FLUTTERFORGE_OLLAMA_MODEL);
 if(!model || model.remote_host) throw Error('Local qwen3.5:4b weights unavailable');
 console.log(model.name,model.digest);
} catch(err) { console.error('Preflight failed:',err.cause?.message??err.message);process.exit(1); }
JS
docker info >/dev/null
out=$(mktemp -d research/study/ollama_XXXXXX)
node --import tsx/esm research/bench/run_agentic.ts --out "$out" --only "${1:-B001}" --max-wall-ms 600000 --max-model-calls 20 --max-tool-calls 40
node -e 'const s=require("./"+process.argv[1]+"/summary.json"); if(!s.attempted||s.completed!==s.attempted||s.verified!==s.attempted)process.exit(1)' "$out"
