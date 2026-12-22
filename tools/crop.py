import sys
from PIL import Image
# out scale then file:x:y:w:h ...
out,sc=sys.argv[1],int(sys.argv[2]); ims=[]
for a in sys.argv[3:]:
    f,x,y,w,h=a.rsplit(':',4); x,y,w,h=map(int,(x,y,w,h)); I=Image.open(f).convert('RGB'); W=I.width//3
    row=Image.new('RGB',(w*3*sc+20,h*sc))
    for k in range(3): row.paste(I.crop((x+k*W,y,x+k*W+w,y+h)).resize((w*sc,h*sc),Image.LANCZOS),(k*(w*sc+10),0))
    ims.append(row)
S=Image.new('RGB',(max(i.width for i in ims),sum(i.height+10 for i in ims)),(255,0,255)); y=0
for i in ims: S.paste(i,(0,y)); y+=i.height+10
S.save(out)
