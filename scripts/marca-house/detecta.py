"""Detecção de marca d'água por consenso entre as fotos do mesmo anúncio.

Ideia (Dekel et al., 2017): a marca d'água da imobiliária de origem aparece no MESMO lugar em todas
as fotos do anúncio; o resto da foto muda. A mediana dos gradientes entre as fotos (alinhadas)
apaga a cena e deixa só a marca. Alinhamos de 3 jeitos (centro, base e topo) porque a marca pode estar
no meio da foto ou presa num canto, e as fotos podem ter proporções diferentes.
"""
import numpy as np, cv2

W0 = 1000  # largura normalizada
QMIN = 0.55
CONC = 0.75


def _grad(g):
    gx = cv2.Sobel(g, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=3)
    return gx, gy


def _norm(img):
    h, w = img.shape[:2]
    if w >= h:
        s = W0 / w
    else:
        s = W0 / h
    return cv2.resize(img, (max(1, round(w * s)), max(1, round(h * s))), interpolation=cv2.INTER_AREA), s


def _janelas(shapes, modo, Hm=None, Wm=None):
    """Janela comum (mesmo tamanho) dentro de cada foto, conforme o alinhamento."""
    if Hm is None: Hm = min(s[0] for s in shapes)
    if Wm is None: Wm = min(s[1] for s in shapes)
    out = []
    for (h, w) in shapes:
        x0 = (w - Wm) // 2
        if modo == 'centro': y0 = (h - Hm) // 2
        elif modo == 'base': y0 = h - Hm
        else: y0 = 0
        if modo == 'base': x0 = w - Wm  # canto inferior direito / esquerdo cobertos pela largura cheia
        out.append((y0, x0, Hm, Wm))
    return out


def _mascara_consenso(gxs, gys):
    mx = np.median(np.stack(gxs), 0); my = np.median(np.stack(gys), 0)
    M = np.hypot(mx, my)
    # força típica de cada foto no mesmo pixel: na marca, a mediana fica perto disso; na cena, bem abaixo
    # concordância: fração das fotos cujo gradiente aponta para o mesmo lado da mediana, com força parecida.
    # Na marca quase todas concordam; em textura (folhagem, piso) a mediana de poucas fotos engana, mas elas discordam.
    conc = np.zeros(M.shape, np.float32)
    for a, b in zip(gxs, gys):
        m = np.hypot(a, b)
        cos = (a * mx + b * my) / (m * M + 1e-3)
        conc += ((cos > 0.85) & (m > 0.5 * M) & (m < 2.0 * M + 8)).astype(np.float32)
    conc /= len(gxs)
    return M, mx, my, conc


def _assinatura(g):
    t = cv2.resize(g, (24, 24), interpolation=cv2.INTER_AREA)
    return (t - t.mean()) / (t.std() + 1e-3)


def _unicas(norm):
    """Índices sem fotos repetidas (portais repetem a mesma foto; a repetida engana a mediana)."""
    sig = [_assinatura(g) for g in norm]
    keep = []
    for i, s in enumerate(sig):
        if all(float((s * sig[j]).mean()) < 0.80 for j in keep):
            keep.append(i)
    return keep


def _componentes(M, n, I):
    """Pixels de gradiente consistente -> regiões compactas (descarta linhas longas, bordas da foto).
    Semente: pixels fortes em que todas (ou quase todas) as fotos concordam. Depois a região cresce pelos pixels
    fracos em volta da semente (marca translúcida: o contorno é forte, o miolo é fraco), sem sair de uma folga."""
    h, w = M.shape
    T = 20.0
    forte = ((M > T) & (I >= (CONC if n >= 4 else 0.99))).astype(np.uint8)
    fraco = ((M > 8) & (I >= (0.45 if n >= 4 else 0.67))).astype(np.uint8) | forte
    b = 4
    for z in (forte, fraco):
        z[:b] = 0; z[-b:] = 0; z[:, :b] = 0; z[:, -b:] = 0
    k = max(3, int(w * 0.012)) | 1
    junta = cv2.morphologyEx(forte, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
    junta = cv2.dilate(junta, np.ones((3, 3), np.uint8))
    nlab, lab, st, _ = cv2.connectedComponentsWithStats(junta)
    kf = max(5, int(w * 0.02)) | 1
    fraco_j = cv2.morphologyEx(fraco, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (kf, kf)))
    regioes = []
    saida = np.zeros((h, w), np.uint8)
    for i in range(1, nlab):
        x, y, bw, bh, area = st[i]
        comp = lab == i
        npx = int(forte[comp].sum())
        if npx < 40: continue
        if bw * bh > 0.22 * w * h: continue                   # grande demais: é cena, não marca
        if max(bw, bh) / max(1, min(bw, bh)) > 14: continue   # linha longa (rodapé, horizonte)
        if bw > 0.8 * w or bh > 0.8 * h: continue
        if npx / float(bw * bh) < 0.02: continue
        q = float(npx) / float((comp & (M > T)).sum() + 1)    # dos pixels fortes da região, quantos concordam
        if q < QMIN: continue
        # crescimento limitado: até metade do tamanho da semente para cada lado
        fx, fy = max(10, bw // 2), max(10, bh // 2)
        x0, y0, x1, y1 = max(0, x - fx), max(0, y - fy), min(w, x + bw + fx), min(h, y + bh + fy)
        janela = np.zeros((h, w), np.uint8); janela[y0:y1, x0:x1] = 1
        nl2, lab2 = cv2.connectedComponents(fraco_j & janela)
        ids = np.unique(lab2[comp & (lab2 > 0)])
        cresc = np.isin(lab2, ids[ids > 0]) | comp
        pts = cv2.findNonZero(cresc.astype(np.uint8))
        hull = cv2.convexHull(pts)
        cheio = np.zeros((h, w), np.uint8); cv2.fillConvexPoly(cheio, hull, 1)
        if cheio.sum() > 0.12 * w * h: continue
        saida |= cheio
        regioes.append(dict(x=int(x), y=int(y), w=int(bw), h=int(bh), px=npx, q=round(q, 2)))
    return regioes, saida


def detectar(imgs, log=None):
    """imgs: lista de arrays RGB uint8. Devolve lista de máscaras uint8 (0/255) no tamanho de cada foto
    (None quando não achou marca naquela foto) e um resumo."""
    n = len(imgs)
    masks = [None] * n
    resumo = dict(fotos=n, grupos=[])
    if n < 3:
        resumo['motivo'] = 'poucas fotos para consenso'
        return masks, resumo
    norm = []; esc = []
    for im in imgs:
        g = cv2.cvtColor(im, cv2.COLOR_RGB2GRAY).astype(np.float32)
        gn, s = _norm(g); norm.append(gn); esc.append(s)
    # grupos por orientação (a marca segue a largura nas fotos deitadas e a altura nas em pé)
    orient = ['L' if im.shape[1] >= im.shape[0] else 'P' for im in imgs]
    grads = [_grad(g) for g in norm]
    unicas = _unicas(norm)
    resumo['unicas'] = len(unicas)
    acum = [np.zeros(g.shape, np.float32) for g in norm]
    for o in ('L', 'P'):
        todas = [i for i in range(n) if orient[i] == o]
        idx = [i for i in unicas if orient[i] == o]
        if len(idx) < 3: continue
        shapes = [norm[i].shape for i in idx]
        jan_todas = None
        vistos = set()
        for modo in ('centro', 'base', 'topo'):
            jan = _janelas(shapes, modo)
            chave = tuple(jan)
            if chave in vistos: continue
            vistos.add(chave)
            gxs = [grads[i][0][y:y + hh, x:x + ww] for i, (y, x, hh, ww) in zip(idx, jan)]
            gys = [grads[i][1][y:y + hh, x:x + ww] for i, (y, x, hh, ww) in zip(idx, jan)]
            M, mx, my, I = _mascara_consenso(gxs, gys)
            regs, cheio = _componentes(M, len(idx), I)
            if not regs: continue
            resumo['grupos'].append(dict(orient=o, modo=modo, n=len(idx), regioes=regs))
            sel = cheio > 0
            Hm, Wm = jan[0][2], jan[0][3]
            cab = [i for i in todas if norm[i].shape[0] >= Hm and norm[i].shape[1] >= Wm]
            nl, lab = cv2.connectedComponents(cheio)
            for i, (y, x, hh, ww2) in zip(cab, _janelas([norm[i].shape for i in cab], modo, Hm, Wm)):
                px = grads[i][0][y:y + Hm, x:x + Wm]; py = grads[i][1][y:y + Hm, x:x + Wm]
                for r in range(1, nl):
                    s_ = lab == r
                    num = float((px * mx + py * my)[s_].sum())
                    den = float(np.sqrt(((px ** 2 + py ** 2)[s_]).sum() * ((mx ** 2 + my ** 2)[s_]).sum())) + 1e-6
                    if num / den >= 0.30:  # esta foto tem a marca neste lugar
                        acum[i][y:y + Hm, x:x + Wm] = np.maximum(acum[i][y:y + Hm, x:x + Wm], s_.astype(np.float32))
    for i, im in enumerate(imgs):
        if acum[i].max() > 0:
            h, w = im.shape[:2]
            m = cv2.resize(acum[i], (w, h), interpolation=cv2.INTER_NEAREST)
            m = cv2.dilate((m > 0).astype(np.uint8), np.ones((max(3, int(w * 0.006)) | 1,) * 2, np.uint8))
            masks[i] = m * 255
    return masks, resumo
