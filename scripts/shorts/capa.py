#!/usr/bin/env python3
"""YouTube Shorts · a CAPA de impacto (primeiros ~1,5 s do vídeo) e a miniatura do YouTube.

Entrada (campo `capa` do trabalho, montado pelo sistema só com campos do imóvel):
  { foto, gancho, preco, bairro, cidade }   (nunca endereço, nunca telefone)
Saída:
  vertical()    1080x1920: fundo (foto INTEIRA sobre a mesma foto desfocada) e sobreposição (gradiente + texto + selo),
                separados para o ffmpeg dar o zoom só no fundo; e o JPG vertical já composto.
  miniatura()   1280x720 JPG (< 2 MB) para thumbnails.set; a foto entra inteira (contain), nunca recortada.

Regra "capa não corta": nada importante (texto, selo, foto) fica fora da ZONA SEGURA.
  Shorts (vertical): a interface do YouTube cobre ~15% em cima, ~20% embaixo e uma faixa à direita (botões):
    zona segura = x 64..930, y 288..1536 (SEG_V).
  Miniatura 1280x720: margem de 48 px em volta (SEG_T).
Cada função devolve em 'caixas' o retângulo de cada item e confere (assert) que ficou na zona segura.
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

RAIZ = Path(__file__).resolve().parents[2]
FONTE = RAIZ / 'src' / 'social' / 'fontes'
W, H = 1080, 1920
TW, TH = 1280, 720
SEG_V = (64, 288, W - 150, 1536)   # x0, y0, x1, y1 (1080x1920)
SEG_T = (48, 48, TW - 48, TH - 48)  # miniatura 1280x720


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
    return d.textbbox(xy, t, font=f, anchor=ancora, stroke_width=esp)


def confere(caixas, seg, rotulo=''):
    x0, y0, x1, y1 = seg
    for nome, (a, b, c, e) in caixas:
        assert a >= x0 and b >= y0 and c <= x1 and e <= y1, f'{rotulo}: "{nome}" {(a, b, c, e)} fora da zona segura {seg}'


def fundo_desfocado(im, w, h, sigma, escurecer):
    f = cobrir(im, w, h).filter(ImageFilter.GaussianBlur(sigma))
    return Image.blend(f, Image.new('RGB', (w, h), (10, 12, 16)), escurecer)


def foto_inteira(base, im, caixa, raio=14):
    """A foto INTEIRA (contain) centrada na caixa, com cantos arredondados e sombra. Devolve o retângulo da foto."""
    x0, y0, x1, y1 = caixa
    k = min((x1 - x0) / im.width, (y1 - y0) / im.height)
    fw, fh = int(im.width * k), int(im.height * k)
    px, py = x0 + ((x1 - x0) - fw) // 2, y0 + ((y1 - y0) - fh) // 2
    foto = im.resize((fw, fh), Image.LANCZOS).convert('RGBA')
    sombra = Image.new('RGBA', base.size, (0, 0, 0, 0))
    ImageDraw.Draw(sombra).rounded_rectangle([px, py + 10, px + fw, py + fh + 10], radius=raio, fill=(0, 0, 0, 130))
    base.alpha_composite(sombra.filter(ImageFilter.GaussianBlur(16)))
    m = Image.new('L', (fw, fh), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, fw - 1, fh - 1], radius=raio, fill=255)
    base.paste(foto, (px, py), m)
    ImageDraw.Draw(base).rounded_rectangle([px, py, px + fw - 1, py + fh - 1], radius=raio, outline=(255, 255, 255, 110), width=2)
    return (px, py, px + fw, py + fh)


def vertical(capa, foto, cor_hex, destino, selo=None):
    """Gera destino/capa-fundo.jpg, capa-sobre.png e capa-vertical.jpg (1080x1920), tudo dentro da SEG_V."""
    destino = Path(destino); destino.mkdir(parents=True, exist_ok=True)
    cor = rgb(cor_hex)
    im = Image.open(foto).convert('RGB')
    sx0, sy0, sx1, sy1 = SEG_V
    mx, cx = sx1 - sx0, (sx0 + sx1) // 2
    mxt = mx - 28  # sobra para o contorno do texto
    d0 = ImageDraw.Draw(Image.new('RGBA', (W, H)))
    sl = Image.open(selo).convert('RGBA') if selo else None
    topo = sy0 + (sl.height + 28 if sl else 0)
    preco, local = capa.get('preco'), texto_local(capa)
    gancho = (capa.get('gancho') or '').upper()
    # texto: a maior fonte em que o gancho cabe em até 3 linhas e sobra espaço para a foto inteira
    escolha = None
    for tam in range(112, 55, -4):
        f = fonte(tam)
        ls = quebra(d0, gancho, f, mxt)
        if len(ls) > 3 or any(d0.textlength(l, font=f) > mxt for l in ls):
            continue
        alt = int(tam * 1.08)
        bloco = len(ls) * alt + (28 + int(88 * 1.5) if preco else 0) + (26 + 60 if local else 0)
        escolha = (f, ls, tam, alt, bloco)
        if (sy1 - bloco - 36) - topo >= 500:
            break
    if escolha is None:
        f, ls, tam = ajusta(d0, gancho, mxt, 3, 56, 56)
        alt = int(tam * 1.08)
        escolha = (f, ls, tam, alt, len(ls) * alt + (28 + 132 if preco else 0) + (26 + 60 if local else 0))
    f_g, linhas, tam, alt, bloco = escolha
    texto_y = sy1 - bloco
    caixas = []

    # fundo: a própria foto desfocada + a foto INTEIRA (contain) na zona segura, acima do texto
    fundo = fundo_desfocado(im, W, H, 34, 0.25)
    fundo_rgba = fundo.convert('RGBA')
    fr = foto_inteira(fundo_rgba, im, (sx0, topo, sx1, texto_y - 36))
    caixas.append(('foto', fr))
    fundo_rgba.convert('RGB').save(destino / 'capa-fundo.jpg', quality=95)

    # sobreposição: gradiente atrás do texto + texto + selo
    sobre = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    sobre.alpha_composite(degrade_v(W, H, [(0, 0.30), (300, 0.0), (fr[3] + 8, 0.0), (fr[3] + 150, 0.74), (H, 0.92)]))
    d = ImageDraw.Draw(sobre)
    y = texto_y
    for l in linhas:
        bb = contorno(d, (cx, y), l, f_g, 'ma', esp=max(5, tam // 16))
        caixas.append((f'gancho: {l}', bb))
        y += alt
    if preco:
        y += 28
        ph, pw = caixa_preco(d, (cx, y), preco, cor, mx, tam=88)
        caixas.append(('preço', (cx - pw // 2, y, cx + pw // 2, y + ph)))
        y += ph
    if local:
        y += 26
        f_l, ls, _ = ajusta(d, local.upper(), mxt, 1, 52, 30, '600')
        bb = contorno(d, (cx, y), ls[0], f_l, 'ma', esp=5)
        caixas.append(('local', bb))
    if sl:
        pos = (cx - sl.width // 2, sy0)
        sobre.alpha_composite(sl, pos)
        caixas.append(('selo', (pos[0], pos[1], pos[0] + sl.width, pos[1] + sl.height)))
    confere(caixas, SEG_V, 'capa vertical')
    sobre.save(destino / 'capa-sobre.png')
    total = fundo_rgba.copy(); total.alpha_composite(sobre)
    total.convert('RGB').save(destino / 'capa-vertical.jpg', quality=93)
    return {'fundo': str(destino / 'capa-fundo.jpg'), 'sobre': str(destino / 'capa-sobre.png'), 'jpg': str(destino / 'capa-vertical.jpg'),
            'caixas': caixas}


def miniatura(capa, foto, cor_hex, destino, selo=None, caixas_out=None):
    """JPG 1280x720 para thumbnails.set (o YouTube pede até 2 MB). Foto inteira à direita, texto à esquerda, margem de 48 px."""
    cor = rgb(cor_hex)
    im = Image.open(foto).convert('RGB')
    x0, y0, x1, y1 = SEG_T
    col_w = 552
    tx = x0 + 8  # o contorno do texto abre alguns pixels para a esquerda
    base = fundo_desfocado(im, TW, TH, 22, 0.35).convert('RGBA')
    base.alpha_composite(degrade_h(TW, TH, [(0, 0.55), (700, 0.30), (TW, 0.0)]))
    d = ImageDraw.Draw(base)
    caixas = []
    fr = foto_inteira(base, im, (x0 + col_w + 40, y0, x1, y1), raio=12)
    caixas.append(('foto', fr))
    sl = None
    topo = y0
    if selo:
        sl = Image.open(selo).convert('RGBA')
        k = 0.8
        sl = sl.resize((int(sl.width * k), int(sl.height * k)), Image.LANCZOS)
        base.alpha_composite(sl, (x0, y0))
        caixas.append(('selo', (x0, y0, x0 + sl.width, y0 + sl.height)))
        topo = y0 + sl.height + 20
    gancho = (capa.get('gancho') or '').upper()
    local = texto_local(capa)
    preco = capa.get('preco')
    disp = y1 - topo
    for tam in range(88, 35, -4):
        f_g = fonte(tam)
        linhas = quebra(d, gancho, f_g, col_w - 16)
        if len(linhas) > 3 or any(d.textlength(l, font=f_g) > col_w - 16 for l in linhas):
            continue
        alt = int(tam * 1.08)
        bloco = len(linhas) * alt + (24 + int(72 * 1.5) if preco else 0) + (22 + 44 if local else 0)
        if bloco <= disp:
            break
    y = topo + max(0, (disp - bloco) // 2)
    for l in linhas:
        bb = contorno(d, (tx, y), l, f_g, 'la', esp=max(4, tam // 16))
        caixas.append((f'gancho: {l}', bb))
        y += alt
    if preco:
        y += 24
        ph, pw = caixa_preco(d, (tx, y), preco, cor, col_w, tam=72, centro=False)
        caixas.append(('preço', (tx, y, tx + pw, y + ph)))
        y += ph
    if local:
        y += 22
        f_l, ls, _ = ajusta(d, local.upper(), col_w - 16, 1, 40, 24, '600')
        bb = contorno(d, (tx, y), ls[0], f_l, 'la', esp=4)
        caixas.append(('local', bb))
    confere(caixas, SEG_T, 'miniatura')
    if caixas_out is not None:
        caixas_out.extend(caixas)
    rgb_ = base.convert('RGB')
    for q in (92, 85, 78, 70):
        rgb_.save(destino, quality=q)
        if Path(destino).stat().st_size < 1_800_000:
            break
    return str(destino)


def _autoteste():
    """python3 capa.py --teste: monta capas de teste (foto 4:3, 16:9 e em pé; gancho curto e longo; com e sem selo)
    e confere que nada importante saiu da zona segura nem foi recortado."""
    import tempfile
    tmp = Path(tempfile.mkdtemp(prefix='capa-teste-'))
    selo_img = Image.new('RGBA', (330, 104), (0, 0, 0, 0))
    ImageDraw.Draw(selo_img).rounded_rectangle([0, 0, 329, 103], radius=52, fill=(244, 104, 43, 255))
    selo_arq = tmp / 'selo.png'; selo_img.save(selo_arq)
    casos = [
        ('4x3', (1500, 1125)), ('16x9', (1500, 843)), ('pe', (960, 1280)), ('pano', (1500, 673)),
    ]
    ganchos = [
        {'gancho': 'CASA DE R$ 5,9 MILHÕES EM VALINHOS?', 'preco': 'R$ 5.900.000', 'bairro': 'Jardim América', 'cidade': 'Paulínia'},
        {'gancho': 'VEJA ESSE APARTAMENTO', 'preco': None, 'bairro': 'Cambuí', 'cidade': 'Campinas'},
        {'gancho': 'APARTAMENTO DE R$ 950 MIL NO VALE DO ITAMARACÁ?', 'preco': 'R$ 950.000', 'bairro': 'Vale do Itamaracá', 'cidade': 'Valinhos'},
    ]
    n = 0
    for nome, tam in casos:
        foto = tmp / f'{nome}.jpg'
        Image.new('RGB', tam, (60, 120, 160)).save(foto)
        for i, capa in enumerate(ganchos):
            for com_selo in (True, False):
                dest = tmp / f'{nome}-{i}-{int(com_selo)}'
                r = vertical(capa, foto, '#F4682B', dest, selo_arq if com_selo else None)
                fotos = [c for c in r['caixas'] if c[0] == 'foto'][0][1]
                esp = tam[0] / tam[1]
                got = (fotos[2] - fotos[0]) / (fotos[3] - fotos[1])
                assert abs(got - esp) < 0.02, f'foto vertical recortada ({nome}): {got:.3f} != {esp:.3f}'
                # o zoom da capa (1.07, no fundo) não pode empurrar a foto para fora do quadro
                assert fotos[0] >= (W / 2) * 0.07 and fotos[1] >= (H / 2) * 0.07, 'foto encosta na borda'
                m = tmp / f'm-{nome}-{i}-{int(com_selo)}.jpg'
                cs = []
                miniatura(capa, foto, '#F4682B', m, selo_arq if com_selo else None, cs)
                fm = [c for c in cs if c[0] == 'foto'][0][1]
                got = (fm[2] - fm[0]) / (fm[3] - fm[1])
                assert abs(got - esp) < 0.02, f'foto da miniatura recortada ({nome}): {got:.3f} != {esp:.3f}'
                assert Image.open(m).size == (TW, TH)
                n += 1
    print(f'capa: ok · {n} combinações dentro da zona segura, fotos inteiras')


if __name__ == '__main__':
    import sys
    if '--teste' in sys.argv:
        _autoteste()
