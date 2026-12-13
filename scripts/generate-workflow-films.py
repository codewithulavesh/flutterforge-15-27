"""Render original, silent workflow motion graphics. Requires Pillow and ffmpeg.
These are illustrated guides, not recordings or evidence of a live build.
Run from any directory: python3 scripts/generate-workflow-films.py
"""
from pathlib import Path
import math
import subprocess
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'public' / 'films'
OUT.mkdir(parents=True, exist_ok=True)
FONT = '/System/Library/Fonts/Avenir Next.ttc'
if not Path(FONT).exists():
    FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'

def font(size):
    return ImageFont.truetype(FONT, size)

FILMS = [
    ('01-update', 'Update', ['Describe the change', 'Review the generated code', 'Preview your updated app'],
     ['Add a campus events screen.', 'Check the screens and navigation.', 'Try the flow, then refine your brief.']),
    ('02-restyle', 'Restyle', ['Choose your direction', 'Apply a consistent palette', 'Check every screen'],
     ['Warm saffron. Quiet lavender. Deep ink.', 'Carry the theme through cards and controls.', 'Review contrast and mobile layouts.']),
    ('03-add', 'Add', ['Describe a new feature', 'Connect the experience', 'Try the complete journey'],
     ['Add a wishlist to your storefront.', 'Link the product list and saved items.', 'Test adding, removing and empty states.']),
    ('04-ship', 'Fix & Ship', ['Review build feedback', 'Make a focused correction', 'Export your Flutter project'],
     ['Read the reported error in build output.', 'Review the fix and compile again.', 'Download the source and test your release.']),
]
W, H, FPS, SECONDS = 1280, 720, 24, 12
for slug, title, steps, descriptions in FILMS:
    process = subprocess.Popen(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y',
        '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
        '-an', '-c:v', 'libx264', '-preset', 'fast', '-crf', '24', '-pix_fmt', 'yuv420p',
        '-movflags', '+faststart', str(OUT / f'{slug}.mp4')], stdin=subprocess.PIPE)
    for frame in range(FPS * SECONDS):
        t = frame / FPS
        stage = min(int(t / 4), 2)
        progress = (t % 4) / 4
        im = Image.new('RGB', (W,H), '#faf8f3')
        d = ImageDraw.Draw(im)
        d.rounded_rectangle((24,24,W-24,H-24), 30, fill='#e8e3f3')
        d.rectangle((60,60,66,103), fill='#b66e3b')
        d.text((84,62), 'FlutterForge / Illustrated workflow', font=font(25), fill='#514276')
        d.text((60,126), title, font=font(64), fill='#292737')
        # A repeated arch recalls the architectural forms of the site's artwork.
        for i in range(5):
            x = 860 + i * 65
            d.arc((x,110,x+54,200),180,360,fill='#b88eae',width=2)
            d.line((x,155,x,207),fill='#b88eae',width=2)
            d.line((x+54,155,x+54,207),fill='#b88eae',width=2)
        for i, step in enumerate(steps):
            y = 250+i*108
            active = i == stage
            d.rounded_rectangle((60,y,610,y+84),18,fill='#514276' if active else '#fffdf9')
            d.ellipse((82,y+23,118,y+59), fill='#efad73' if i <= stage else '#e8e3f3')
            d.text((137,y+23),step,font=font(25),fill='#fffdf9' if active else '#666173')
        d.rounded_rectangle((666,248,1220,573),26,fill='#fffdf9')
        d.text((698,280),f'STEP {stage+1} OF 3',font=font(18),fill='#975028')
        # Wrap the instructional copy inside the preview card.
        words = descriptions[stage].split(); lines = []; line = ''
        for word in words:
            candidate = (line+' '+word).strip()
            if d.textlength(candidate,font=font(28)) > 480:
                lines.append(line); line=word
            else: line=candidate
        lines.append(line)
        for i,line in enumerate(lines):
            d.text((698,328+i*42),line,font=font(28),fill='#292737')
        for i in range(3):
            width = 330 + 55*math.sin(t*1.3+i)
            d.rounded_rectangle((698,455+i*25,698+width,465+i*25),5,fill=['#efad73','#e8e3f3','#ded8d0'][i])
        d.rounded_rectangle((60,624,1220,630),3,fill='#ded8d0')
        d.rounded_rectangle((60,624,60+max(6,1160*frame/(FPS*SECONDS-1)),630),3,fill='#514276')
        d.text((60,650),'From an idea to editable Flutter code.',font=font(20),fill='#666173')
        d.text((970,650),'Illustration / No audio',font=font(18),fill='#666173')
        if frame == FPS*2:
            im.save(OUT/f'{slug}.jpg',quality=88)
        process.stdin.write(im.tobytes())
    process.stdin.close()
    if process.wait():
        raise RuntimeError(f'ffmpeg failed for {slug}')
    print(f'Created {slug} (12 seconds)',flush=True)
