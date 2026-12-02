"""Robô marca-house: trata as fotos novas da carteira da HOUSE.

Laço: pede ao sistema (POST /marca-api/fila) o próximo imóvel com fotos novas, baixa as originais, tira a marca
d'água reconhecida (L7 central conhecida ou marca repetida entre as fotos do anúncio), aplica o logo da HOUSE no
canto inferior direito, grava em D:\\fotos-house\\<CÓDIGO>\\a<id>.jpg (servido pelo fotos-house via Tailscale
Funnel) e avisa o sistema (POST /marca-api/concluir), que troca o endereço da foto. A original fica guardada em
D:\\fotos-house-originais e na coluna marca_origem. Nada antigo é reprocessado: só entra na fila foto nova.
Config: config.json ao lado (app, chave). A chave nunca vai para o log.
"""
import os, sys, io, json, time, traceback, logging, mimetypes
import numpy as np, requests
AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
CFG = json.load(open(os.path.join(AQUI, 'config.json'), encoding='utf-8'))
APP = CFG['app'].rstrip('/')
RAIZ = CFG.get('raiz_fotos', r'D:\fotos-house')
ORIG = CFG.get('raiz_originais', r'D:\fotos-house-originais')
LOCAL = CFG.get('servidor_local', 'http://127.0.0.1:8790')
ESPERA = int(CFG.get('espera_seg', 20))
H = {'X-Marca-Chave': CFG['chave'], 'User-Agent': 'marca-house/1.0'}
UA = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36'}

logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(message)s', stream=sys.stdout)
log = logging.getLogger('marca')

import detecta, l7, tratamento  # noqa: E402


def api(metodo, caminho, **kw):
    r = requests.request(metodo, APP + caminho, headers=H, timeout=60, **kw)
    if r.status_code >= 400:
        raise RuntimeError(f'{metodo} {caminho} -> {r.status_code} {r.text[:200]}')
    return r


def baixar(f):
    if f.get('url'):
        r = requests.get(f['url'], headers=UA, timeout=60)
        r.raise_for_status()
        return r.content, r.headers.get('content-type', '')
    r = api('GET', f"/marca-api/original/{int(f['id'])}")
    return r.content, r.headers.get('content-type', '')


def salvar(caminho, dados):
    os.makedirs(os.path.dirname(caminho), exist_ok=True)
    tmp = caminho + '.tmp'
    with open(tmp, 'wb') as o:
        o.write(dados)
    os.replace(tmp, caminho)


def trata_imovel(job):
    cod = job['codigo']; base = job['base'].rstrip('/')
    t0 = time.time()
    fotos, imgs, falhas = [], [], {}
    for f in job['fotos']:
        try:
            buf, tipo = baixar(f)
            ext = mimetypes.guess_extension((tipo or f.get('mime') or '').split(';')[0].strip()) or '.bin'
            salvar(os.path.join(ORIG, cod, f"a{f['id']}{'.jpg' if ext in ('.jpe', '.jpeg') else ext}"), buf)
            imgs.append(tratamento.abrir(buf)); fotos.append(f)
        except Exception as e:
            falhas[f['id']] = f'baixar/abrir: {e!r}'[:300]
    refs = []
    for f in job.get('referencias', [])[:12]:
        try:
            refs.append(tratamento.abrir(baixar(f)[0]))
        except Exception:
            pass
    # marca repetida entre as fotos (as já tratadas do imóvel entram só como referência)
    masks_c, resumo = detecta.detectar(imgs + refs) if imgs else ([], {})
    for f, img, mc in zip(fotos, imgs, masks_c[:len(imgs)]):
        t1 = time.time()
        try:
            m7, info = l7.detectar(img)
            mask = None
            for m in (m7, mc):
                if m is not None:
                    mask = m if mask is None else np.maximum(mask, m)
            info.update(consenso=mc is not None, w=int(img.shape[1]), h=int(img.shape[0]))
            limpa = tratamento.apagar(img, mask) if mask is not None else img
            final = tratamento.marca_casa(limpa)
            out = io.BytesIO(); final.save(out, 'JPEG', quality=90, optimize=True)
            nome = f"a{f['id']}.jpg"
            salvar(os.path.join(RAIZ, cod, nome), out.getvalue())
            r = requests.head(f'{LOCAL}/{cod}/{nome}', timeout=10)
            if r.status_code != 200:
                raise RuntimeError(f'servidor de fotos não entrega {cod}/{nome} ({r.status_code})')
            info['seg'] = round(time.time() - t1, 1)
            api('POST', '/marca-api/concluir', json={'id': f['id'], 'status': 'ok', 'url': f'{base}/{cod}/{nome}?origem=house', 'info': info})
            log.info('ok %s arquivo %s marca=%s %s', cod, f['id'], 'sim' if mask is not None else 'nao', json.dumps(info))
        except Exception as e:
            falhas[f['id']] = repr(e)[:300]
            log.error('falha %s arquivo %s: %s', cod, f['id'], traceback.format_exc()[-800:])
    for fid, erro in falhas.items():
        try:
            api('POST', '/marca-api/concluir', json={'id': fid, 'status': 'erro', 'erro': erro})
        except Exception as e:
            log.error('não consegui avisar o erro do arquivo %s: %r', fid, e)
    log.info('imovel %s: %d foto(s), %d falha(s), consenso=%s, %.1fs', cod, len(job['fotos']), len(falhas),
             json.dumps(resumo.get('grupos', []))[:400] if resumo else '-', time.time() - t0)


def main():
    log.info('marca-house no ar: %s', APP)
    tratamento.lama()  # carrega o modelo uma vez
    while True:
        try:
            job = api('POST', '/marca-api/fila').json()
        except Exception as e:
            log.warning('fila indisponível: %r', e); time.sleep(60); continue
        if job.get('vazia'):
            time.sleep(ESPERA); continue
        try:
            trata_imovel(job)
        except Exception:
            log.error('erro inesperado no imóvel %s: %s', job.get('codigo'), traceback.format_exc()[-1500:])
            for f in job.get('fotos', []):
                try: api('POST', '/marca-api/concluir', json={'id': f['id'], 'status': 'erro', 'erro': 'erro inesperado no lote'})
                except Exception: pass
            time.sleep(10)


if __name__ == '__main__':
    main()
