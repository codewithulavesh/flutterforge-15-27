from pathlib import Path
import subprocess, re, shutil
root=Path('research/FlutterForge_Final_Submission')
docs=root/'04_Submission_Documents'
supp=root/'06_Supplementary_Materials'
tex=(root/'02_LaTeX_Source/main.tex').read_text()
title=tex.split(r'\title{')[1].split('}')[0]
authors=re.findall(r'\\EIauthor[IV]+\{(.*?)\}\{(.*?)\}\{.*?\}\{(.*?)\}\{(.*?)\}',tex)
names=', '.join(f'{a} {b}' for a,b,c,d in authors)
url='https://www.e-informatyka.pl/attach/e-Informatica/AuthorsAgreement.pdf'
tmp=Path('/tmp/ffdocs');tmp.mkdir(exist_ok=True)
def pdf(folder,name,heading,body):
 p=tmp/(name+'.tex')
 p.write_text(r'''\documentclass[11pt,a4paper]{article}
\usepackage[margin=26mm]{geometry}
\usepackage{graphicx,booktabs,xcolor,hyperref}
\definecolor{navy}{HTML}{174465}
\definecolor{jade}{HTML}{00796B}
\hypersetup{colorlinks=true,urlcolor=jade}
\setlength{\parindent}{0pt}\setlength{\parskip}{8pt}
\pagestyle{empty}
\begin{document}\sffamily\color{navy}
{\small\bfseries FLUTTERFORGE\hfill RESEARCH DRAFT\quad /\quad 12 DEC 2026}\par
{\color{jade}\hrule height 1pt}\vspace{7mm}
{\LARGE\bfseries '''+heading+r'''}\par\vspace{2mm}
'''+body+r'\end{document}')
 subprocess.run(['lualatex','-interaction=nonstopmode','-halt-on-error',p.name],cwd=tmp,stdout=subprocess.DEVNULL,check=True)
 shutil.copy(tmp/(name+'.pdf'),folder)
letter=f'''Dear Editor-in-Chief,

We seek consideration of our manuscript “{title}” for e-Informatica Software Engineering Journal.

An application generator can deliver a runnable Flutter project that solves the wrong problem. We examine how such an error travels from prompt interpretation to the interface and the tests supplied with the project. This question concerns both software generation and the validity of automated software evaluation.

Across 150 paired tasks, complete descriptions increased the number of projects containing all expected terms from 100 to 136. All four projects examined in detail compiled for the web. Two counter requests produced an event dashboard and a team sign-in screen. We explain why independent state-transition tests matter and provide scripts and records for inspection.

The agent evidence is limited to a retained trajectory and a blocked replication attempt. The paper makes no claim of superiority over direct generation. The closest peer-reviewed comparison for the tool interface is Yang et al., SWE-agent, NeurIPS 2024.
https://doi.org/10.52202/079017-1601

This research received no external funding. The authors declare no competing interests.

Originality and exclusive submission remain subject to confirmation by all five authors. This draft awaits their review and authorization.

Sincerely,

Ulavayya K. Karaguppi
Proposed corresponding author
2bu24cs419@sgbit.edu.in'''
(docs/'Cover_Letter.txt').write_text('DRAFT FOR AUTHOR REVIEW\nEditor-in-Chief, e-Informatica Software Engineering Journal\n\n'+letter)
pdf(docs,'Cover_Letter','Letter to the Editor-in-Chief',letter.replace('\nhttps://doi.org/10.52202/079017-1601',r' \url{https://doi.org/10.52202/079017-1601}').replace('Karaguppi\nProposed','Karaguppi\\\\Proposed').replace('author\n2bu','author\\\\2bu'))
pdf(docs,'Author_Details','Author details',title+'\n\n'+''.join(r'\textbf{'+str(i)+'. '+a+' '+b+r'}\\ '+c+r'\quad \url{https://orcid.org/'+d+'}\n\n' for i,(a,b,c,d) in enumerate(authors,1))+'''Proposed affiliation for confirmation by each author

Department of Computer Science and Engineering, S. G. Balekundri Institute of Technology, Belagavi, Karnataka, India.

Proposed corresponding author and signatory subject to authorization

Ulavayya K. Karaguppi. All five identifiers pass the checksum test. Public identity and institutional affiliation remain unverified.''')
(root/'03_Authors_Agreement/README.md').write_text(f'''# Official form required

[Download the journal form]({url}). The PDF could not be retrieved into the workspace. This sheet is for transcription only.

Paper title

{title}

Complete list in order

{names}

Use the signature line at the bottom of the official form. Confirm authority to sign for all co-authors, then print, sign by hand, date and scan the completed form. The proposed signatory is Ulavayya K. Karaguppi. No signature has been supplied.
''')
pdf(docs,'Submission_Checklist','Submission checklist',r'''\textbf{Hold submission.} The research draft and local replication materials are available for author review.

\textbf{Prepared}\par
The paper uses the supplied single-column class and bibliography style. All seven abstract fields, keywords, five institutional emails, identifiers, proposed contributions and declarations are present. Eight citations resolve. The author details sheet follows the supplied order.

\textbf{Research review}\par
Repeat the local pilot with Docker and Ollama available. Run independent interaction tests. A comparative agent claim needs matched baselines, repeated trials and repair evidence. Check dataset permissions and archive a reproducible source revision. Update the paper and cover letter after review.

\textbf{Author review}\par
Confirm each affiliation, public ORCID name and affiliation, corresponding author, CRediT roles, funding, interests, originality and exclusive submission. All authors must check the work and approve the final AI disclosure before it states that responsibility has been accepted.

\textbf{Agreement}\par
Use the \href{'''+url+r'''}{official form}. Copy the title and author list from the agreement folder. The authorized corresponding author must sign by hand and scan the form.

\textbf{Submission portal}\par
Upload the manuscript as the main document. Designate the signed agreement and replication ZIP as supplemental files excluded from review. Retain the source ZIP for revision. Match the paper's author order and keywords. No submission has been made.

\href{https://www.e-informatyka.pl/einformatica/authors-guide/paper-submission/}{Journal submission instructions}''')
pdf(supp,'Benchmark_Report','Benchmark results',r'''\textbf{The four projects compiled. None demonstrated its requested primary workflow in the opening probe.} The headless inspection recorded mounted widgets. It did not simulate user actions.

\begin{tabular}{llrr}\toprule
Project & Observed cue & Web build & Warnings\\\midrule
Counter, deterministic & New Event & 15.2 s & 1\\
Campus login & New Course & 15.6 s & 1\\
Booking & New Book & 16.3 s & 1\\
Counter, archived agent & Demo sign-in & 27.8 s & 0\\\bottomrule
\end{tabular}

\textbf{New executions}\par
150 tasks, two prompt conditions and five repetitions produced 1,500 timed emissions without generation errors. All 300 additional structural audits passed. Four web builds and four headless probes completed. All four standard widget-test commands failed at socket initialization. Of 65 engine tests, 63 passed and two preview tests failed to bind.

\textbf{Ollama}\par
One fresh B001 attempt stopped at Docker isolation in 152 ms. A separate endpoint check was denied. No new inference or paid API usage occurred. The previous Qwen3.5 4B run timed out after 360.288 seconds with 6,911 recorded tokens. It is excluded from new run totals.

\textbf{Unmeasured outcomes}\par
No matched six-configuration experiment, independent full-suite pass rate, repair success, coverage, participant study or external benchmark score is available. BLEU and CodeBLEU lack suitable reference apps. Repeated deterministic emissions cannot support a model pass-at-k estimate.''')
pdf(supp,'Statistical_Analysis','Paired source analysis',r'''The unit of analysis is a task. All 150 tasks contribute one paired outcome. The five repetitions summarize timing and hash stability.

\begin{tabular}{lrrr}\toprule
All target terms present & Control yes & Control no & Total\\\midrule
Full prompt yes & 100 & 36 & 136\\
Full prompt no & 0 & 14 & 14\\\bottomrule
\end{tabular}

Full descriptions yielded 90.7\% versus 66.7\% for the name-only condition. The paired increase was 24.0 percentage points. Sampling 30 families with replacement per draw, pooling their tasks and taking the 250th and 9,750th ordered values from 10,000 draws gave a 95\% interval of 15.6 to 32.4 points. Python seed 1212 fixes the draws.

All 36 discordances favored full descriptions. The exploratory two-sided exact McNemar probability is $2^{-35}$. Dependence within families weakens the task-level independence assumption. This endpoint counts substrings anywhere in library source.

\begin{tabular}{lrrrrrrr}\toprule
Task medians (ms)&Min&Q1&Median&Q3&Max&Mean&SD\\\midrule
Full&.527&.631&.699&.809&1.612&.747&.174\\
Name&.444&.510&.555&.607&.974&.573&.091\\\bottomrule
\end{tabular}

\includegraphics[width=\linewidth]{'''+str((root/'02_LaTeX_Source/contrast.pdf').resolve())+'}')
pdf(supp,'Experimental_Protocol','Experimental protocol',r'''\textbf{Executed design}\par
Generate each task under its full description and a fixed name-only control. Alternate order by task and repetition. Keep the package identifier and application name fixed. Time compilation of the specification and source emission. Hash the sorted library paths and contents. Repeat five times and audit both conditions independently. Search for every target term, ignoring case.

\textbf{Pilot}\par
Retain B001, I001 and A001. Add the previously saved B001 agent snapshot as historical evidence. Resolve cached dependencies, analyze, build and inspect the mounted Flutter tree. Treat socket failures as infrastructure errors. Do not discard timeouts or substitute a generated test for independent acceptance.

\textbf{Next controlled study}\par
Start with the local Qwen3.5 4B configuration. Pin the model digest, runtime, per-call parameters and total token budget. Use fresh workspaces and randomized order. Separate direct prompting, structured prompting, project context, disabled repair, disabled planning and the complete agent. Verify the intervention in each trace before calling it an ablation. Empty graph nodes require particular care.

At 600 seconds per run, 4,500 sequential runs could consume 750 hours of run budgets before setup and evaluation. This is a planning ceiling, not an observed duration. No external API fee is expected for exclusively local inference. Electricity, hardware and labor costs are unknown.

Keep hidden interaction tests separate from repair feedback. Report failures and censored elapsed times. Estimate power after an executable pilot. Use participant consent and a counterbalanced protocol before making productivity claims.''')
pdf(supp,'Software_Quality_Report','Software quality review',r'''\textbf{Structure and diagnostics}\par
All 300 audited outputs passed internal structural checks. The four analyzed projects had zero analyzer errors. B001, I001 and A001 respectively produced 21, 21 and 22 informational diagnostics and one warning each. The archived project had none. The raw JSON records identify every location.

\textbf{Repeatability}\par
Each of the 300 prompt conditions had the same library digest across five repetitions and its additional audit. This tests one working tree and one process. Cross-version stability remains unknown.

\textbf{Test relevance}\par
The saved counter test assigns work to Ravi and marks it done. It cannot detect the absence of increment and decrement controls. Require independently written assertions for a zero initial count, both state transitions and the lower bound.

\textbf{Limits}\par
Widget-test startup failed in each sample. Code coverage, long-term maintenance, device performance, accessibility and crash rates remain unmeasured. Four web builds are insufficient for a release recommendation.''')
pdf(supp,'Security_Evaluation_Report','Security and reliability review',r'''\textbf{Scope}\par
This review covers selected engine tests and retained source. It does not certify production security.

\textbf{Local credentials}\par
The saved counter project includes fixed fictional identities and PINs in client source and shows them on the sign-in screen. The interface labels them as a demonstration. Do not use this mechanism to protect real data. A deployed application needs server-side identity and authorization checks.

\textbf{Observed controls}\par
The engine tests exercised tenant admission, checkpoint restoration, corrupt checkpoint rejection and revision checks during validation. The agent attempt stopped when the required isolation environment was unavailable. The two preview failures prevent conclusions about those browser checks.

\textbf{Remaining work}\par
Review actual deployment configuration, data handling, dependency exposure, storage and authorization boundaries before release. No production endpoint or external account was tested. No live vulnerability scan, penetration test or quantitative risk estimate was performed. The replication archive excludes runtime databases and removes the temporary preview URL.''')
