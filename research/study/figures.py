import matplotlib.pyplot as plt, csv
from matplotlib.patches import FancyBboxPatch
plt.rcParams.update({'font.size':10,'pdf.fonttype':42,'axes.spines.top':False,'axes.spines.right':False,'text.color':'#182f45'})
blue='#174465';green='#00796b'
fig,ax=plt.subplots(figsize=(7,3.3))
ax.axis('off')
ax.set(xlim=(0,10),ylim=(0,6))
def box(x,y,w,label,c):
 ax.add_patch(FancyBboxPatch((x,y),w,1,boxstyle='round,pad=0.04,rounding_size=0.1',facecolor=c,edgecolor='none'))
 ax.text(x+w/2,y+.5,label,ha='center',va='center',color='white',fontsize=9)
def link(x,y,u,v):
 ax.annotate('',(u,v),(x,y),arrowprops=dict(arrowstyle='->',lw=1,color=blue))
box(.1,4.7,2.5,'React studio\nPrompt and preview',blue)
box(3.6,4.7,2.8,'Platform API\nIdentity and project',blue)
box(7.4,4.7,2.5,'State and events\nCheckpoints',blue)
link(2.6,5.2,3.6,5.2);link(6.4,5.2,7.4,5.2)
box(.1,2.5,2.5,'Local Ollama\nStructured decisions',green)
box(3.6,2.5,2.8,'Engineer graph\nReason and approve',green)
box(7.4,2.5,2.5,'Workspace tools\nRead, edit and run',green)
link(5,4.7,5,3.5);link(3.6,3,2.6,3);link(2.6,2.75,3.6,2.75);link(6.4,3,7.4,3);link(8.65,3.5,8.65,4.7)
box(.1,.25,2.5,'Separate baseline\nSpec and emitters','#53677b')
box(3.6,.25,2.8,'Flutter checks\nAnalyze, test and build',blue)
box(7.4,.25,2.5,'Preview and\nacceptance review',blue)
link(2.6,.75,3.6,.75);link(8.25,2.5,6.2,1.25);link(5,1.25,5,2.5);link(6.4,.75,7.4,.75)
ax.text(4.8,1.8,'Feedback',ha='right',fontsize=9)
fig.savefig('System_Architecture.pdf',bbox_inches='tight',pad_inches=.04)
data=list(csv.DictReader(open('pairs.csv')))
fig,axes=plt.subplots(1,2,figsize=(7.4,2.8),layout='constrained')
for i,t in enumerate(['basic','intermediate','advanced']):
 g=[r for r in data if r['tier']==t]
 for k,off,col,label in [('name',-.16,'#8495a6','Name only'),('full',.16,green,'Full prompt')]:
  n=sum(int(r[k]) for r in g)
  axes[0].barh(2-i+off,n,height=.28,color=col,label=label if i==0 else None)
  axes[0].text(n+.5,2-i+off,str(n),va='center',fontsize=8)
axes[0].set(yticks=[0,1,2],yticklabels=['Advanced','Intermediate','Basic'],xlim=(0,54),xlabel='Tasks with all terms (of 50)')
axes[0].legend(loc='lower center',bbox_to_anchor=(.5,1),ncol=2,frameon=False,fontsize=9)
for k,c,label in [('ms',green,'Full prompt'),('name_ms','#8495a6','Name only')]:
 axes[1].step(sorted(float(r[k]) for r in data),range(1,151),color=c,lw=2)
axes[1].set(xlabel='Median emission time (ms)',ylabel='Cumulative tasks',ylim=(0,155))
fig.savefig('contrast.pdf',bbox_inches='tight')
