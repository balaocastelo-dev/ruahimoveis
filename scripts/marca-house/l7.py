"""Marca d'água L7 (logo central conhecido): a mesma detecção do lote das 8.378 fotos (house/fotos-house/processar.py)."""
import os, numpy as np, cv2
AQUI = os.path.dirname(os.path.abspath(__file__))
A = np.load(os.path.join(AQUI, 'alpha_canon.npy')); AH, AW = A.shape
SOLIDO = A > 0.4
M = (A > 0.03)
MD = cv2.dilate(M.astype(np.uint8), np.ones((7, 7), np.uint8)) > 0


def best_shift(img):
    h, w = img.shape[:2]
    g = cv2.cvtColor(img, cv2.COLOR_RGB2GRAY).astype(np.float32)
    hp = g - cv2.GaussianBlur(g, (0, 0), 5)
    tt = cv2.GaussianBlur(A, (0, 0), 1); tt = tt - tt.mean()
    best = (-9, 0, 0); cy, cx = h // 2, w // 2
    for dy in range(-3, 4):
        for dx in range(-3, 4):
            y0 = cy - AH // 2 + dy; x0 = cx - AW // 2 + dx
            p = hp[y0:y0 + AH, x0:x0 + AW]; p = p - p.mean()
            c = (p * tt).sum() / (np.linalg.norm(p) * np.linalg.norm(tt) + 1e-6)
            if c > best[0]: best = (c, dx, dy)
    return best


def kfit(img, dx, dy):
    h, w = img.shape[:2]
    y0 = h // 2 - AH // 2 + dy; x0 = w // 2 - AW // 2 + dx
    pad = 60
    ya, yb = max(y0 - pad, 0), min(y0 + AH + pad, h); xa, xb = max(x0 - pad, 0), min(x0 + AW + pad, w)
    crop = img[ya:yb, xa:xb].astype(np.float32)
    mask = np.zeros(crop.shape[:2], np.float32)
    mask[y0 - ya:y0 - ya + AH, x0 - xa:x0 - xa + AW] = MD
    keep = (1 - mask)[..., None]
    num = cv2.GaussianBlur(crop * keep, (0, 0), 10); den = cv2.GaussianBlur(keep[..., 0], (0, 0), 10)[..., None]
    bg = num / np.maximum(den, 1e-3)
    a = np.zeros(crop.shape[:2], np.float32); a[y0 - ya:y0 - ya + AH, x0 - xa:x0 - xa + AW] = A
    sel = a > 0.04
    x = (a[..., None] * (255 - bg))[sel]; y = (crop - bg)[sel]
    return float((x * y).sum() / ((x * x).sum() + 1e-6))


def detectar(img):
    """Máscara uint8 (0/255) da marca L7 no centro da foto, ou None. Devolve também o resumo."""
    h, w = img.shape[:2]
    if w < AW + 8 or h < AH + 8:
        return None, dict(l7='pequena')
    c, dx, dy = best_shift(img)
    k = kfit(img, dx, dy)
    g = cv2.cvtColor(img, cv2.COLOR_RGB2GRAY).astype(np.float32)
    y0 = h // 2 - AH // 2 + dy; x0 = w // 2 - AW // 2 + dx
    piso = float(np.percentile(g[y0:y0 + AH, x0:x0 + AW][SOLIDO], 3))
    res = dict(l7_corr=round(float(c), 3), l7_k=round(k, 3), l7_piso=round(piso, 1))
    if not (k >= 0.65 and piso >= 112):
        return None, res
    full = np.zeros((h, w), np.float32); full[y0:y0 + AH, x0:x0 + AW] = A
    m = cv2.dilate((full > 0.02).astype(np.uint8), np.ones((5, 5), np.uint8)) * 255
    res['l7'] = True
    return m, res
