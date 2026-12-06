#!/usr/bin/env python3
"""Robô dos YouTube Shorts: pega a fila no sistema, monta cada vídeo e envia ao canal da imobiliária.

Roda no GitHub Actions (scripts/shorts/youtube-shorts.yml → .github/workflows/) ou em qualquer máquina com ffmpeg e edge-tts.
Variáveis:
  SHORTS_SITE        endereço do sistema (ex.: https://house.corretordofuturo.app)
  YOUTUBE_ROBO_TOKEN o token do robô (config youtube_robo_token; segredo do GitHub, nunca no código)
  SHORTS_MAX         quantos vídeos por rodada (padrão 2)
  SHORTS_SO_MONTAR=1 monta e não envia (teste)
O token de envio do YouTube vem do sistema a cada rodada (vale ~1 h); o refresh token nunca sai de lá.
"""
import json, os, sys, tempfile, traceback, urllib.request, urllib.error
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from render import render  # noqa: E402

SITE = os.environ.get('SHORTS_SITE', '').rstrip('/')
TOKEN = os.environ.get('YOUTUBE_ROBO_TOKEN', '')


def chamar(caminho, corpo):
    req = urllib.request.Request(f'{SITE}{caminho}', data=json.dumps(corpo).encode(), method='POST',
                                 headers={'Content-Type': 'application/json', 'x-youtube-robo': TOKEN, 'User-Agent': 'CorretorDoFuturo-Shorts/1.0'})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.loads(r.read().decode())


def enviar_youtube(arquivo, meta, token):
    """Envio retomável da YouTube Data API v3 (videos.insert). Devolve o id do vídeo."""
    corpo = {
        'snippet': {'title': meta['titulo'][:100], 'description': meta['descricao'][:4900], 'tags': meta.get('tags', [])[:15],
                    'categoryId': meta.get('categoria', '19'), 'defaultLanguage': 'pt-BR', 'defaultAudioLanguage': 'pt-BR'},
        'status': {'privacyStatus': meta.get('privacidade', 'public'), 'selfDeclaredMadeForKids': False},
    }
    tam = os.path.getsize(arquivo)
    ini = urllib.request.Request(
        'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
        data=json.dumps(corpo).encode(), method='POST',
        headers={'Authorization': f'Bearer {token}', 'Content-Type': 'application/json; charset=UTF-8',
                 'X-Upload-Content-Type': 'video/mp4', 'X-Upload-Content-Length': str(tam)})
    with urllib.request.urlopen(ini, timeout=60) as r:
        destino = r.headers['Location']
    with open(arquivo, 'rb') as f:
        up = urllib.request.Request(destino, data=f.read(), method='PUT', headers={'Content-Type': 'video/mp4', 'Content-Length': str(tam)})
    with urllib.request.urlopen(up, timeout=600) as r:
        return json.loads(r.read().decode())['id']


def definir_miniatura(video_id, jpg, token):
    """thumbnails.set: a capa 1280x720 como miniatura. Nunca derruba o envio: o vídeo já está no ar.

    Miniatura personalizada exige canal verificado por telefone (youtube.com/verify). Sem isso a API devolve 403
    (forbidden): registramos o aviso e seguimos. Devolve True se a miniatura foi aplicada."""
    if not jpg or not os.path.exists(jpg):
        return False
    try:
        with open(jpg, 'rb') as f:
            corpo = f.read()
        req = urllib.request.Request(
            f'https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId={video_id}&uploadType=media',
            data=corpo, method='POST',
            headers={'Authorization': f'Bearer {token}', 'Content-Type': 'image/jpeg', 'Content-Length': str(len(corpo))})
        with urllib.request.urlopen(req, timeout=120) as r:
            r.read()
        print('  miniatura personalizada aplicada')
        return True
    except urllib.error.HTTPError as e:
        try:
            det = e.read().decode()[:300]
        except Exception:
            det = ''
        if e.code == 403:
            print('::warning::Miniatura personalizada recusada (403): o canal precisa ser verificado por telefone em '
                  'https://www.youtube.com/verify. O vídeo foi publicado sem ela.', det)
        else:
            print(f'::warning::Miniatura não aplicada (HTTP {e.code}): {det}')
    except Exception as e:  # rede, arquivo...
        print(f'::warning::Miniatura não aplicada: {e}')
    return False


def main():
    if not SITE or not TOKEN:
        print('SHORTS_SITE ou YOUTUBE_ROBO_TOKEN ausente: nada a fazer.')
        return 0
    so_montar = os.environ.get('SHORTS_SO_MONTAR') == '1'
    fila = chamar('/social-video/fila', {'max': int(os.environ.get('SHORTS_MAX', '2'))})
    trabalhos = fila.get('trabalhos') or []
    if not trabalhos:
        print('Fila vazia.', fila.get('motivo') or '')
        return 0
    token = (fila.get('upload') or {}).get('token')
    falhas = 0
    for t in trabalhos:
        pasta = Path(tempfile.mkdtemp(prefix=f"short-{t['codigo']}-"))
        try:
            r = render(t, pasta / 'short.mp4', pasta / 'trabalho')
            print(f"{t['codigo']} ({t['estilo']}): {r['segundos']} s")
            if so_montar:
                chamar(f"/social-video/{t['id']}/resultado", {'ok': False, 'teste': True, 'erro': 'teste: montado e não enviado'})
                continue
            if not token:
                raise RuntimeError('sem token de envio do YouTube')
            vid = enviar_youtube(pasta / 'short.mp4', t['youtube'], token)
            print(f"  publicado: https://youtube.com/shorts/{vid}")
            definir_miniatura(vid, r.get('miniatura'), token)
            chamar(f"/social-video/{t['id']}/resultado", {'ok': True, 'youtube_id': vid, 'segundos': r['segundos']})
        except Exception as e:
            falhas += 1
            msg = str(e)
            if isinstance(e, urllib.error.HTTPError):
                try:
                    msg = f'HTTP {e.code}: {e.read().decode()[:300]}'
                except Exception:
                    pass
            traceback.print_exc()
            try:
                chamar(f"/social-video/{t['id']}/resultado", {'ok': False, 'erro': msg[:400]})
            except Exception:
                pass
    return 1 if falhas == len(trabalhos) else 0


if __name__ == '__main__':
    sys.exit(main())
