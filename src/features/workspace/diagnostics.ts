export type Issue={path:string;line:number;column:number;message:string;severity:'error'|'warning'|'info'}
export function parseDiagnostics(log:string,paths:string[]):Issue[]{
 const issues:Issue[]=[]
 let eslintPath=''
 const lines=log.replace(/\u001b\[[0-9;]*m/g,'').split(/\r?\n/)
 const resolve=(value:string)=>paths.find(p=>value===p||value.endsWith('/'+p))
 for(const [index,raw] of lines.entries()){
 const s=raw.trim()
 const dartFormat=s.match(/^line (\d+), column (\d+) of ([\w./-]+\.dart): (.+)$/)
 if(dartFormat){
  const path=resolve(dartFormat[3])
  if(path)issues.push({path,line:+dartFormat[1],column:+dartFormat[2],message:dartFormat[4],severity:'error'})
  continue
 }
 const header=resolve(s)
 if(header){eslintPath=header;continue}
 const eslint=eslintPath&&s.match(/^(\d+):(\d+)\s+(error|warning|info)\s+(.+)/)
 if(eslint){issues.push({path:eslintPath,line:+eslint[1],column:+eslint[2],severity:eslint[3] as Issue['severity'],message:eslint[4]});continue}
 const m=s.match(/([\w./-]+\.\w+)(?::|\(|["'], line |\|)(\d+)(?:[:,|](\d+))?\)?/)
 if(!m)continue
 const path=resolve(m[1])
 if(!path)continue
 const severity=/\bwarning\b/i.test(s)?'warning':/\b(info|hint|note)\b/i.test(s)?'info':'error'
 const message=s.replace(m[0],'').replace(/^(?:error|warning|info)?\s*[-•:| ]*/i,'').replace(/\s*[-•:]\s*$/,'')
 issues.push({path,line:+m[2],column:Number(m[3])||1,message: s.startsWith('File "')?lines[index+1]?.trim()||s:message||s,severity})
 }
 return issues
}
