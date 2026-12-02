"""Tira a marca d'água reconhecida (LaMa) e aplica o logo da HOUSE no canto inferior direito."""
import os, io, numpy as np, cv2
from PIL import Image, ImageOps, ImageFilter
AQUI = os.path.dirname(os.path.abspath(__file__))
LOGO = Image.open(os.path.join(AQUI, 'logo-branco.png')).convert('RGBA')
LOGO = LOGO.crop(LOGO.getbbox())
LAMA_LADO = int(os.environ.get('MARCA_LAMA_LADO', '640'))
LADO_MAX = 2048  # foto de celular (4000 px) fica no tamanho do resto do portal

_lama = None


def lama():
    global _lama
    if _lama is None:
        import torch
        torch.set_num_threads(int(os.environ.get('MARCA_THREADS', '3')))
        from simple_lama_inpainting import SimpleLama
        _lama = SimpleLama()
    return _lama


def abrir(buf):
    im = Image.open(io.BytesIO(buf))
    im = ImageOps.exif_transpose(im)
    if im.mode in ('RGBA', 'LA', 'P'):
        im = im.convert('RGBA'); fundo = Image.new('RGB', im.size, (255, 255, 255)); fundo.paste(im, mask=im.split()[3]); im = fundo
    im = im.convert('RGB')
    if max(im.size) > LADO_MAX:
        im.thumbnail((LADO_MAX, LADO_MAX), Image.LANCZOS)
    return np.asarray(im).copy()


def apagar(img, mask):
    """Preenche a máscara com LaMa, uma região por vez (recorte com folga em volta). Recorte grande é reduzido
    para no máximo LAMA_LADO px antes do LaMa (o CPU do servidor leva ~4x menos) e só os pixels da máscara voltam."""
    h, w = img.shape[:2]
    out = img.copy()
    m0 = (mask > 0).astype(np.uint8)
    k = max(15, int(0.06 * max(h, w))) | 1  # partes vizinhas da mesma marca (letras, logo + texto) vão juntas: 1 LaMa por grupo
    n, grp, st, _ = cv2.connectedComponentsWithStats(cv2.dilate(m0, np.ones((k, k), np.uint8)))
    lab = grp * m0
    for i in range(1, n):
        x, y, bw, bh, _a = st[i]
        pad = max(48, int(0.35 * max(bw, bh)))
        x0, y0 = max(0, x - pad), max(0, y - pad); x1, y1 = min(w, x + bw + pad), min(h, y + bh + pad)
        sel = lab[y0:y1, x0:x1] == i
        crop = out[y0:y1, x0:x1]
        cw, ch = x1 - x0, y1 - y0
        f = min(1.0, LAMA_LADO / float(max(cw, ch)))
        if f < 1.0:
            sw, sh = max(8, int(cw * f)), max(8, int(ch * f))
            ci = cv2.resize(crop, (sw, sh), interpolation=cv2.INTER_AREA)
            mi = cv2.dilate(cv2.resize(sel.astype(np.uint8) * 255, (sw, sh), interpolation=cv2.INTER_NEAREST), np.ones((3, 3), np.uint8))
            res = np.asarray(lama()(Image.fromarray(ci), Image.fromarray(mi)).convert('RGB'))[:sh, :sw]
            res = cv2.resize(res, (cw, ch), interpolation=cv2.INTER_CUBIC)
        else:
            res = np.asarray(lama()(Image.fromarray(crop), Image.fromarray((sel * 255).astype(np.uint8))).convert('RGB'))[:ch, :cw]
        reg = out[y0:y1, x0:x1]; reg[sel] = res[sel]
    return out


def marca_casa(img, frac=0.13, op=0.70, margem=0.025):
    """Logo branco da HOUSE no canto inferior direito, igual às 8.378 fotos do lote (13% da largura, 70%, sombra leve)."""
    im = Image.fromarray(img)
    W, H = im.size
    lw = max(60, int(W * frac)); lh = int(LOGO.height * lw / LOGO.width)
    lg = LOGO.resize((lw, lh), Image.LANCZOS)
    al = lg.split()[3].point(lambda v: int(v * op))
    sh = Image.new('RGBA', lg.size, (0, 0, 0, 0))
    sa = lg.split()[3].filter(ImageFilter.GaussianBlur(max(1, lw // 60))).point(lambda v: int(v * 0.55 * op)); sh.putalpha(sa)
    lg.putalpha(al)
    m = int(W * margem); pos = (W - lw - m, H - lh - m)
    out = im.convert('RGBA'); tmp = Image.new('RGBA', out.size, (0, 0, 0, 0))
    tmp.alpha_composite(sh, (pos[0] + 1, pos[1] + 2)); tmp.alpha_composite(lg, pos)
    out.alpha_composite(tmp)
    return out.convert('RGB')
