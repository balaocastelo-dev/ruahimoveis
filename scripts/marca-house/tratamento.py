"""Tira a marca d'água reconhecida (LaMa) e aplica o logo da HOUSE no canto inferior direito."""
import os, io, numpy as np, cv2
from PIL import Image, ImageOps, ImageFilter
AQUI = os.path.dirname(os.path.abspath(__file__))
LOGO = Image.open(os.path.join(AQUI, 'logo-branco.png')).convert('RGBA')
LOGO = LOGO.crop(LOGO.getbbox())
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
    """Preenche a máscara com LaMa, uma região por vez (recorte com folga em volta, para o CPU dar conta)."""
    h, w = img.shape[:2]
    out = img.copy()
    n, lab, st, _ = cv2.connectedComponentsWithStats((mask > 0).astype(np.uint8))
    for i in range(1, n):
        x, y, bw, bh, _a = st[i]
        pad = max(64, int(0.6 * max(bw, bh)))
        x0, y0 = max(0, x - pad), max(0, y - pad); x1, y1 = min(w, x + bw + pad), min(h, y + bh + pad)
        crop = Image.fromarray(out[y0:y1, x0:x1])
        m = Image.fromarray(((lab[y0:y1, x0:x1] == i) * 255).astype(np.uint8))
        res = np.asarray(lama()(crop, m).convert('RGB'))[:y1 - y0, :x1 - x0]
        sel = lab[y0:y1, x0:x1] == i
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
