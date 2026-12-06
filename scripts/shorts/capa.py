#!/usr/bin/env python3
"""YouTube Shorts · a CAPA de impacto (primeiros ~1,5 s do vídeo) e a miniatura do YouTube.

Entrada (campo `capa` do trabalho, montado pelo sistema só com campos do imóvel):
  { foto, gancho, preco, bairro, cidade }   (nunca endereço, nunca telefone)
Saída:
  vertical()    1080x1920: fundo (foto grande + desfoque) e sobreposição (gradiente + texto + selo), separados
                para o ffmpeg dar o zoom só na foto; e o JPG vertical já composto.
  miniatura()   1280x720 JPG (< 2 MB) para thumbnails.set.
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

RAIZ = Path(__file__).resolve().parents[2]
FONTE = RAIZ / 'src' / 'social' / 'fontes'
W, H = 1080, 1920
TW, TH = 1280, 720


def fonte(tam, peso='700'):
    return ImageFont.truetype(str(FONTE / f'dm-sans-latin-{peso}-normal.woff'), tam)


def rgb(hexa):
    h = (hexa or '#F4682B').lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def luminancia(c):
    return (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255


def quebra(d, texto, fnt, largura, stroke=0):
    linhas, atual = [], ''
    for p in texto.split():
        t = f'{atual} {p}'.strip()
        if atual and d.textlength(t, font=fnt) > largura:
            linhas.append(atual); atual = p
        else:
            atual = t
    if atual:
        linhas.append(atual)
    return linhas


def ajusta(d, texto, largura, max_linhas, tam, minimo, peso='700'):
    """Maior fonte (de tam até minimo) em que o texto cabe em max_linhas e nenhuma palavra estoura a largura."""
    while tam >= minimo:
        f = fonte(tam, peso)
        ls = quebra(d, texto, f, largura)
        if len(ls) <= max_linhas and all(d.textlength(l, font=f) <= largura for l in ls):
            return f, ls, tam
        tam -= 4
    f = fonte(minimo, peso)
    return f, quebra(d, texto, f, largura), minimo


def cobrir(im, w, h):
    """Recorte central que preenche w x h."""
    esc = max(w / im.width, h / im.height)
    nw, nh = int(round(im.width * esc)), int(round(im.height * esc))
    im = im.resize((nw, nh), Image.LANCZOS)
    x, y = (nw - w) // 2, (nh - h) // 2
    return im.crop((x, y, x + w, y + h))


def degrade_v(w, h, pontos):
    """Camada preta com alfa variando na vertical: pontos = [(y, alfa 0-1), ...]."""
    col = Image.new('L', (1, h))
    px = col.load()
    for y in range(h):
        a = pontos[-1][1]
        for (y0, a0), (y1, a1) in zip(pontos, pontos[1:]):
            if y0 <= y <= y1:
                a = a0 + (a1 - a0) * ((y - y0) / max(1, y1 - y0)); break
        else:
            if y < pontos[0][0]:
                a = pontos[0][1]
        px[0, y] = int(255 * a)
    cam = Image.new('RGBA', (w, h), (8, 10, 14, 255))
    cam.putalpha(col.resize((w, h)))
    return cam


def degrade_h(w, h, pontos):
    lin = Image.new('L', (w, 1))
    px = lin.load()
    for x in range(w):
        a = pontos[-1][1]
        for (x0, a0), (x1, a1) in zip(pontos, pontos[1:]):
            if x0 <= x <= x1:
                a = a0 + (a1 - a0) * ((x - x0) / max(1, x1 - x0)); break
        px[x, 0] = int(255 * a)
    cam = Image.new('RGBA', (w, h), (8, 10, 14, 255))
    cam.putalpha(lin.resize((w, h)))
    return cam


def caixa_preco(d, xy, texto, cor, largura_max, tam=112, centro=True):
    """Faixa de preço na cor da marca. Devolve (altura, largura)."""
    f, ls, _ = ajusta(d, texto, largura_max - 100, 1, tam, 56)
    t = ls[0]
    tw = d.textlength(t, font=f)
    ph = int(f.size * 1.5)
    pw = int(tw + 100)
    x = xy[0] - (pw // 2 if centro else 0)
    d.rounded_rectangle([x, xy[1], x + pw, xy[1] + ph], radius=ph // 2, fill=cor + (255,))
    fg = (255, 255, 255) if luminancia(cor) < 0.62 else (20, 20, 20)
    d.text((x + pw // 2, xy[1] + ph // 2 + 2), t, font=f, fill=fg, anchor='mm')
    return ph, pw


def texto_local(capa):
    b, c = (capa.get('bairro') or '').strip(), (capa.get('cidade') or '').strip()
    if b and c and b.lower() != c.lower():
        return f'{b} · {c}'
    return b or c


def contorno(d, xy, t, f, ancora='ma', preench=(255, 255, 255), esp=7):
    d.text(xy, t, font=f, fill=preench, anchor=ancora, stroke_width=esp, stroke_fill=(10, 12, 16))


def vertical(capa, foto, cor_hex, destino, selo=None):
    """Gera destino/capa-fundo.jpg, capa-sobre.png e capa-vertical.jpg (1080x1920)."""
    destino = Path(destino); destino.mkdir(parents=True, exist_ok=True)
    cor = rgb(cor_hex)
    im = Image.open(foto).convert('RGB')
    # fundo: a mesma foto ampliada e desfocada; por cima a foto em tela quase cheia, com a base dissolvida no fundo
    fundo = cobrir(im, W, H).filter(ImageFilter.GaussianBlur(34))
    fundo = Image.blend(fundo, Image.new('RGB', (W, H), (10, 12, 16)), 0.25)
    bloco_h = 1080
    nitida = cobrir(im, W, bloco_h)
    mascara = Image.new('L', (W, bloco_h), 255)
    md = ImageDraw.Draw(mascara)
    for y in range(bloco_h - 260, bloco_h):
        md.line([(0, y), (W, y)], fill=int(255 * (bloco_h - y) / 260))
    fundo.paste(nitida, (0, 0), mascara)
    fundo.save(destino / 'capa-fundo.jpg', quality=95)

    # sobreposição: gradientes + texto + selo
    sobre = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    sobre.alpha_composite(degrade_v(W, H, [(0, 0.62), (330, 0.0), (700, 0.0), (1120, 0.78), (1450, 0.9), (H, 0.92)]))
    d = ImageDraw.Draw(sobre)
    mx = W - 150  # largura útil (margens 75)
    f_g, linhas, tam = ajusta(d, (capa.get('gancho') or '').upper(), mx, 4, 128, 76)
    alt = int(tam * 1.08)
    local = texto_local(capa)
    preco = capa.get('preco')
    bloco = len(linhas) * alt
    if preco:
        bloco += 40 + int(112 * 1.5)
    if local:
        bloco += 34 + 62
    y = 1580 - bloco
    for l in linhas:
        contorno(d, (W // 2, y), l, f_g, 'ma', esp=max(5, tam // 16))
        y += alt
    if preco:
        y += 40
        ph, _ = caixa_preco(d, (W // 2, y), preco, cor, mx + 40)
        y += ph
    if local:
        y += 34
        f_l, ls, _ = ajusta(d, local.upper(), mx, 1, 56, 34, '600')
        contorno(d, (W // 2, y), ls[0], f_l, 'ma', esp=5)
    if selo:
        sl = Image.open(selo).convert('RGBA')
        sobre.alpha_composite(sl, ((W - sl.width) // 2, 110))
    sobre.save(destino / 'capa-sobre.png')
    total = fundo.convert('RGBA'); total.alpha_composite(sobre)
    total.convert('RGB').save(destino / 'capa-vertical.jpg', quality=93)
    return {'fundo': str(destino / 'capa-fundo.jpg'), 'sobre': str(destino / 'capa-sobre.png'), 'jpg': str(destino / 'capa-vertical.jpg')}


def miniatura(capa, foto, cor_hex, destino, selo=None):
    """JPG 1280x720 para thumbnails.set (o YouTube pede até 2 MB)."""
    cor = rgb(cor_hex)
    im = Image.open(foto).convert('RGB')
    base = cobrir(im, TW, TH).convert('RGBA')
    base.alpha_composite(degrade_h(TW, TH, [(0, 0.88), (560, 0.72), (900, 0.12), (TW, 0.0)]))
    base.alpha_composite(degrade_v(TW, TH, [(0, 0.35), (160, 0.0), (TH, 0.0)]))
    d = ImageDraw.Draw(base)
    mx = 700
    x0 = 64
    f_g, linhas, tam = ajusta(d, (capa.get('gancho') or '').upper(), mx, 3, 88, 44)
    alt = int(tam * 1.08)
    local = texto_local(capa)
    preco = capa.get('preco')
    bloco = len(linhas) * alt + (28 + int(80 * 1.5) if preco else 0) + (24 + 44 if local else 0)
    y = max(140, (TH - bloco) // 2 + 30)
    for l in linhas:
        contorno(d, (x0, y), l, f_g, 'la', esp=max(4, tam // 16))
        y += alt
    if preco:
        y += 28
        ph, _ = caixa_preco(d, (x0, y), preco, cor, mx, tam=80, centro=False)
        y += ph
    if local:
        y += 24
        f_l, ls, _ = ajusta(d, local.upper(), mx, 1, 40, 26, '600')
        contorno(d, (x0, y), ls[0], f_l, 'la', esp=4)
    if selo:
        sl = Image.open(selo).convert('RGBA')
        k = 0.8
        sl = sl.resize((int(sl.width * k), int(sl.height * k)), Image.LANCZOS)
        base.alpha_composite(sl, (x0, 40))
    rgb_ = base.convert('RGB')
    for q in (92, 85, 78, 70):
        rgb_.save(destino, quality=q)
        if Path(destino).stat().st_size < 1_800_000:
            break
    return str(destino)
