# アイコンを作る：紺の地に和紙色のものさし、朱色のねらいの丸
from PIL import Image, ImageDraw
NAVY=(31,43,68); WASHI=(246,243,236); ACC=(255,122,69)
def icon(size, maskable=False):
    S=size*4
    im=Image.new('RGBA',(S,S),(0,0,0,0)); d=ImageDraw.Draw(im)
    if maskable: d.rectangle([0,0,S,S],fill=NAVY); k=0.78
    else: d.rounded_rectangle([0,0,S-1,S-1],radius=S*0.22,fill=NAVY); k=1.0
    c=S/2; u=S*k
    # ものさし（横長の帯と目盛り）
    x0,x1=c-u*0.36,c+u*0.36; y0,y1=c+u*0.06,c+u*0.24
    d.rounded_rectangle([x0,y0,x1,y1],radius=u*0.03,fill=WASHI)
    for i in range(13):
        x=x0+(x1-x0)*(i+0.5)/13; h=u*(0.09 if i%2==0 else 0.05)
        d.line([x,y0,x,y0+h],fill=NAVY,width=max(2,int(u*0.012)))
    # ねらいの丸
    r=u*0.17; cy=c-u*0.14; w=int(u*0.045)
    d.ellipse([c-r,cy-r,c+r,cy+r],outline=ACC,width=w)
    d.ellipse([c-u*0.03,cy-u*0.03,c+u*0.03,cy+u*0.03],fill=ACC)
    d.line([c,cy+r,c,y0],fill=ACC,width=int(u*0.02))
    return im.resize((size,size),Image.LANCZOS)
icon(192).save('icons/icon-192.png'); icon(512).save('icons/icon-512.png')
icon(512,True).save('icons/maskable-512.png'); icon(180).save('icons/apple-touch-icon-180.png')
