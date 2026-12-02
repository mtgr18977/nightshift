#!/usr/bin/env python3
"""Ícone do Night Shift em pixel art (grade 32x32, paleta do jogo).

Gera, nesta pasta:
  icon.png (1024 px), icon.ico (Windows), icon.icns (Mac),
  icon-256.png (Linux) e icon-64.rgba (ícone da janela, RGBA cru 64x64).

Uso: python3 native/icon/make_icon.py [A|B]   (A = Sassamaru de plantão, B = planeta com mira)
O cãozinho é o MASCOT de src/game/ui/StudioLogo.ts (só a cabeça e a coleira).
"""
import os, sys

from PIL import Image
P=dict(O=0x1b1029,K=0x3b1f4a,V=0x6b2d5c,A=0x5a4a6b,L=0x9a8aa8,c=0xf4ead5,C=0xe8344e,T=0xff6b3d,t=0xff9e7a,M=0xff3ea5,R=0xff8fd1,I=0x8b4dff,D=0xc59bff,Q=0x1fc9b8,G=0x2fd67b,Y=0xa6f04a)
def rgb(h): return ((h>>16)&255,(h>>8)&255,h&255,255)
MASCOT = ['.OOOOOO....OOOO....OOOOOO...','OKKKKKKOOOOKKKKOOOOKKKKKKO..','OKKKKKOOKKKKKKKKKKOOKKKKKO..','.OKKKOKTTKKKKKKKKTTKOKKKO...','.OKKOKKTKKKKKKKKKKTKKOKKO...','.OKOKKKKKKKKKKKKKKKKKKOKO...','.OKOKKKEEKKKKKKKKEEKKKOKO...','..OKKKEwwEKKKKKKEEwwKKKO....','..OKKEEwEETKKKKTEEwEEKKO....','..OKKEEEEETtNNtTEEEEEKKO....','..OKKTEEEttNkNNttEEETKKO....','..OKKTTTTtttNNtttTTTTKKOO...','..OKKKTTttttttttttTTKKKKKO..','...OKKKTTttttttttTTKKKKKKKO.','....OKKKTMMRRRRMMTKKKKOOKKKO','.....OKKKKMRRRRMKKKKKKO.OKKO','......OKKKKRRRRKKKKOKKO.OKKO','....OOCCCCCKRRKCCCCCOO.OKKKO','...OCCCCCCCTTTTCCCCCCCOOKKO.']
MC=dict(O=0x1b1029,K=0x3b1f4a,k=0x5a4a6b,T=0xff6b3d,t=0xff9e7a,E=0x1b1029,w=0xf4ead5,N=0x1b1029,M=0xe8344e,R=0xff8fd1,C=0x1fc9b8)
N=32
def frame(bg_top,bg_bot):
    im=Image.new('RGBA',(N,N),(0,0,0,0)); px=im.load()
    for y in range(N):
        for x in range(N):
            # rounded square, radius 6 (pixel corners)
            r=6; cx=min(max(x,r),N-1-r); cy=min(max(y,r),N-1-r)
            if (x-cx)**2+(y-cy)**2 > r*r+1: continue
            edge=(x-cx)**2+(y-cy)**2 > (r-1)**2+1 or x in(0,N-1) or y in(0,N-1)
            px[x,y]=rgb(P['O'] if edge else (bg_top if y<N*0.55 else bg_bot))
    return im
def put(im,x,y,h):
    if 0<=x<N and 0<=y<N and im.getpixel((x,y))[3]: im.putpixel((x,y),rgb(h))
# Opção A: Sassamaru no plantão
a=frame(P['I'],P['V'])
for (x,y) in [(4,4),(9,7),(15,3),(6,10),(13,9)]: put(a,x,y,P['c'])
# lua crescente
for y in range(N):
    for x in range(N):
        if (x-24)**2+(y-7)**2<=17 and (x-26)**2+(y-6)**2>12: put(a,x,y,P['c'])
ox,oy=2,32-len(MASCOT)-1
for j,row in enumerate(MASCOT):
    for i,ch in enumerate(row):
        if ch!='.': put(a,ox+i,oy+j,MC[ch])
# Opção B: planeta + mira
b=frame(P['O'],P['O'])
for (x,y) in [(5,5),(25,4),(27,20),(4,24),(10,27),(22,27),(8,13)]: put(b,x,y,P['c'])
for y in range(N):
    for x in range(N):
        d=(x-15.5)**2+(y-15.5)**2
        if d<=100:
            put(b,x,y,P['D'] if (x-12)**2+(y-12)**2<30 else P['I'])
            if d>81: put(b,x,y,P['K'])
# anel
for x in range(3,29):
    yy=round(15.5+(x-15.5)*0.35)
    if not ((x-15.5)**2+(yy-15.5)**2<70 and x>15): put(b,x,yy,P['M'])
c=P['Y']
for k in list(range(5,11))+list(range(21,27)):
    put(b,15,k,c); put(b,16,k,c); put(b,k,15,c); put(b,k,16,c)
put(b,15,15,c); put(b,16,16,c)

here = os.path.dirname(os.path.abspath(__file__))
choice = (sys.argv[1] if len(sys.argv) > 1 else "A").upper()
icon = a if choice == "A" else b
big = lambda n: icon.resize((n, n), Image.NEAREST)
big(1024).save(os.path.join(here, "icon.png"))
big(256).save(os.path.join(here, "icon-256.png"))
big(256).save(os.path.join(here, "icon.ico"), sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
big(1024).save(os.path.join(here, "icon.icns"))
with open(os.path.join(here, "icon-64.rgba"), "wb") as f:
    f.write(big(64).convert("RGBA").tobytes())
print("Ícone", choice, "gerado em", here)
