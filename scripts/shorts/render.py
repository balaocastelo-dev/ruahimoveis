#!/usr/bin/env python3
"""YouTube Shorts · monta o vídeo vertical de um imóvel (1080x1920, 30 a 59 s).

Entrada: um "trabalho" em JSON (o mesmo que o sistema entrega em /social-video/fila):
  { codigo, estilo, nome, voz, ritmo, site, cor, logo_url,
    cenas: [{ fala, legenda, fotos: [url, ...] }] }
Saída: o MP4 pronto para o YouTube.

Ferramentas: ffmpeg (com libass) e edge-tts (voz neural pt-BR gratuita). Sem trilha: só a narração.
Uso: python3 render.py trabalho.json saida.mp4
"""
import asyncio, json, os, re, shutil, subprocess, sys, tempfile, time, urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import capa as capa_mod  # noqa: E402

W, H, FPS = 1080, 1920, 30
RAIZ = Path(__file__).resolve().parents[2]
FONTES = RAIZ / 'src' / 'social' / 'fontes'
MAX_SEG = 58.0      # o Short precisa ficar abaixo de 60 s
MIN_SEG = 30.0
XF = 0.45           # duração do cruzamento entre fotos
CAPA_DUR = 1.5      # a capa de impacto fica 1,5 s na tela (mais 0,25 s de dissolução); a voz entra depois dela
CAPA_FADE = 0.25


def sh(*a, **k):
    r = subprocess.run([str(x) for x in a], capture_output=True, text=True, **k)
    if r.returncode != 0:
        raise RuntimeError(f"{a[0]} falhou: {r.stderr[-1500:]}")
    return r.stdout


def duracao(arq):
    return float(sh('ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', arq).strip())


def baixar(url, destino):
    req = urllib.request.Request(url, headers={'User-Agent': 'CorretorDoFuturo/1.0 (shorts)'})
    with urllib.request.urlopen(req, timeout=40) as r, open(destino, 'wb') as f:
        shutil.copyfileobj(r, f)
    return destino


async def _tts(texto, voz, ritmo, destino):
    import edge_tts
    await edge_tts.Communicate(texto, voz, rate=ritmo).save(str(destino))


def tts(texto, voz, ritmo, destino):
    erro = 'arquivo de áudio vazio'
    for tentativa in range(5):
        try:
            asyncio.run(_tts(texto, voz, ritmo, destino))
            if Path(destino).stat().st_size > 1000:
                return destino
        except Exception as e:  # serviço instável ("No audio was received" no Actions): espera e tenta de novo
            erro = e
        time.sleep(2 + 3 * tentativa)
    raise RuntimeError(f'edge-tts falhou: {erro}')


def ass_tempo(s):
    s = max(0, s)
    return f"{int(s // 3600)}:{int(s % 3600 // 60):02d}:{s % 60:05.2f}"


def ass_txt(t):
    return t.replace('\\N', '\x00').replace('\\', '').replace('\x00', '\\N').replace('{', '(').replace('}', ')').replace('\n', ' ')


LEG_TAM = 76            # corpo da legenda (px em 1080x1920)
LEG_CONTORNO = 7
LEG_LARGURA = 800       # largura máxima de uma linha, contorno incluído: ~74% da tela, centrada (x 140..940)
_FONTE_LEG = {}


def _largura(texto):
    from PIL import ImageDraw, Image
    f = _FONTE_LEG.get('f')
    if f is None:
        f = _FONTE_LEG['f'] = capa_mod.fonte(LEG_TAM, '700')
        _FONTE_LEG['d'] = ImageDraw.Draw(Image.new('RGB', (4, 4)))
    return _FONTE_LEG['d'].textlength(texto, font=f) + 2 * LEG_CONTORNO


def pedacos(legenda, max_linhas=2):
    """Quebra a legenda em blocos de até 2 linhas; cada linha cabe em LEG_LARGURA (medida com a fonte real).
    Devolve blocos já com as quebras de linha (\\N) do ASS: o ffmpeg/libass nunca quebra por conta própria."""
    linhas, atual = [], ''
    for p in legenda.split():
        t = f'{atual} {p}'.strip()
        if atual and _largura(t) > LEG_LARGURA:
            linhas.append(atual); atual = p
        else:
            atual = t
        if re.search(r'[.!?:]$', p) and len(atual) > 12:   # fim de frase: fecha a linha
            linhas.append(atual); atual = ''
    if atual:
        linhas.append(atual)
    blocos = []
    for i in range(0, len(linhas), max_linhas):
        blocos.append('\\N'.join(linhas[i:i + max_linhas]))
    return blocos


def cor_ass(hexa, alfa='00'):
    h = hexa.lstrip('#')
    return f'&H{alfa}{h[4:6]}{h[2:4]}{h[0:2]}'.upper()


def selo(logo, cor, destino, altura=104):
    """O logo claro da imobiliária num selo arredondado na cor da marca."""
    from PIL import Image, ImageDraw
    pad = int(altura * 0.24)
    lg = Image.open(logo).convert('RGBA')
    lg = lg.resize((int(lg.width * (altura - 2 * pad) / lg.height), altura - 2 * pad), Image.LANCZOS)
    w = lg.width + pad * 2 + 16
    base = Image.new('RGBA', (w, altura), (0, 0, 0, 0))
    ImageDraw.Draw(base).rounded_rectangle([0, 0, w - 1, altura - 1], radius=altura // 2, fill=cor)
    base.alpha_composite(lg, ((w - lg.width) // 2, pad))
    base.save(destino)
    return destino


def plano_tomada(img, dur, idx, destino):
    """Uma foto: fundo desfocado + a foto inteira em movimento lento (Ken Burns)."""
    from PIL import Image
    im = Image.open(img).convert('RGB')
    iw, ih = im.size
    # foto em pé: recorta o centro em quadrado para não cobrir o selo, o título nem a legenda
    if ih / iw > 1.05:
        nh = iw
        topo = (ih - nh) // 2
        im = im.crop((0, topo, iw, topo + nh))
        img = Path(destino).with_suffix('.jpg')
        im.save(img, quality=95)
        iw, ih = im.size
    fw = W
    fh = int(round(W * ih / iw / 2)) * 2
    n = max(2, int(round(dur * FPS)))
    z0, z1 = (1.0, 1.04) if idx % 2 == 0 else (1.04, 1.0)   # zoom leve: a foto não perde as bordas
    # pan suave alternando o lado
    px = ['0.5', '0.46+0.08*on/{n}', '0.54-0.08*on/{n}'][idx % 3].format(n=n)
    zoom = f'{z0:.3f}+({z1 - z0:.3f})*on/{n}'
    # amplia 3x antes do zoompan para o movimento não "tremer" no arredondamento
    fg = (f"[0:v]scale={fw * 3}:{fh * 3}:flags=lanczos,setsar=1,"
          f"zoompan=z='{zoom}':x='(iw-iw/zoom)*({px})':y='(ih-ih/zoom)/2':d={n}:s={fw}x{fh}:fps={FPS},format=yuv420p[fg]")
    bg = (f"[0:v]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},gblur=sigma=38,"
          f"eq=brightness=-0.10:saturation=0.9,loop=loop=-1:size=1,fps={FPS},trim=end_frame={n},setsar=1[bg]")
    y = max(620, (H - fh) // 2 - 120)
    sh('ffmpeg', '-v', 'error', '-y', '-i', img, '-filter_complex',
       f"{fg};{bg};[bg][fg]overlay=(W-w)/2:{y}:shortest=1,format=yuv420p[v]",
       '-map', '[v]', '-frames:v', n, '-r', FPS, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', destino)
    return destino


def render(trab, saida, pasta=None):
    tmp = Path(pasta or tempfile.mkdtemp(prefix='short-'))
    tmp.mkdir(parents=True, exist_ok=True)
    cor = trab.get('cor') or '#F4682B'
    voz, ritmo = trab.get('voz') or 'pt-BR-AntonioNeural', trab.get('ritmo') or '+5%'
    cenas = trab['cenas']

    # 0) o selo da marca e a CAPA (se algo der errado aqui, o vídeo sai igual, só sem capa)
    logo = None
    if trab.get('logo_url'):
        try:
            arq = tmp / 'logo.png'
            if not arq.exists():
                baixar(trab['logo_url'], arq) if re.match(r'^https?://', trab['logo_url']) else shutil.copy(trab['logo_url'], arq)
            logo = selo(arq, cor, tmp / 'selo.png')
        except Exception as e:
            print('sem logo:', e, file=sys.stderr)
    cp = None
    miniatura = None
    if trab.get('capa') and trab['capa'].get('foto'):
        try:
            foto_capa = tmp / 'capa-foto.jpg'
            if not foto_capa.exists():
                f0 = trab['capa']['foto']
                baixar(f0, foto_capa) if re.match(r'^https?://', f0) else shutil.copy(f0, foto_capa)
            cp = capa_mod.vertical(trab['capa'], foto_capa, cor, tmp / 'capa', logo)
            miniatura = capa_mod.miniatura(trab['capa'], foto_capa, cor, tmp / 'miniatura.jpg', logo)
        except Exception as e:
            cp = None
            print('sem capa (o vídeo segue sem ela):', e, file=sys.stderr)
    PRE = CAPA_DUR if cp else 0.35   # silêncio (com um "whoosh" leve na capa) antes da primeira fala

    # 1) a narração, cena a cena
    durs = []
    for i, c in enumerate(cenas):
        a = tmp / f'fala{i:02d}.mp3'
        if not a.exists():
            tts(c['fala'], voz, ritmo, a)
        durs.append(duracao(a))
    PAUSA = 0.28
    fala_total = sum(durs) + PAUSA * len(durs)
    limite = MAX_SEG - PRE - 0.5
    tempo = 1.0
    if fala_total > limite:
        tempo = min(1.18, fala_total / limite)  # fala um pouco mais rápido em vez de cortar o fecho
    if fala_total / tempo > limite + 0.01:
        raise RuntimeError(f'roteiro longo demais ({fala_total + PRE + 0.5:.1f} s)')
    durs = [d / tempo for d in durs]
    lista = tmp / 'falas.txt'
    with open(lista, 'w') as f:
        for i in range(len(cenas)):
            f.write(f"file 'fala{i:02d}.mp3'\n")
    # cada cena = fala + PAUSA (as pausas ficam exatas para a legenda bater com a voz)
    partes = []
    for i in range(len(cenas)):
        p = tmp / f'parte{i:02d}.wav'
        filtro = (f"atempo={tempo:.4f}," if tempo != 1 else '') + f"apad=pad_dur={PAUSA}"
        sh('ffmpeg', '-v', 'error', '-y', '-i', tmp / f'fala{i:02d}.mp3', '-af', filtro, '-ar', '48000', '-ac', '2', p)
        partes.append(p)
    with open(lista, 'w') as f:
        f.write("file 'silencio.wav'\n")
        for p in partes:
            f.write(f"file '{p.name}'\n")
    if cp:
        # "whoosh" curto e baixo na entrada da capa, depois silêncio até a primeira fala
        sh('ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'anoisesrc=d=0.55:c=pink:r=48000:a=0.16',
           '-af', f'highpass=f=500,lowpass=f=6000,afade=t=in:st=0:d=0.3,afade=t=out:st=0.3:d=0.25,aformat=channel_layouts=stereo,apad=whole_dur={PRE}',
           '-t', PRE, '-ar', '48000', '-ac', '2', tmp / 'silencio.wav')
    else:
        sh('ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', PRE, tmp / 'silencio.wav')
    sh('ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lista, '-c', 'copy', tmp / 'narracao.wav')
    inicio = [PRE]
    for i in range(len(cenas)):
        inicio.append(inicio[-1] + duracao(partes[i]))
    fim_audio = inicio[-1]
    dur_total = max(MIN_SEG, fim_audio + 0.5)

    # 2) as fotos: cada cena divide o tempo dela entre as fotos dela
    fotos_dir = tmp / 'fotos'; fotos_dir.mkdir(exist_ok=True)
    tomadas = []  # (arquivo, duração)
    k = 0
    for i, c in enumerate(cenas):
        ini = 0 if i == 0 else inicio[i]
        fim = dur_total if i == len(cenas) - 1 else inicio[i + 1]
        fs = c.get('fotos') or []
        if not fs:
            continue
        n = len(fs)
        for j, u in enumerate(fs):
            img = fotos_dir / f'{k:03d}.jpg'
            if not img.exists():
                if re.match(r'^https?://', u):
                    baixar(u, img)
                else:
                    shutil.copy(u, img)
            parte = (fim - ini) / n
            tomadas.append((img, parte))
            k += 1
    if not tomadas:
        raise RuntimeError('sem fotos')
    clipes = []
    for idx, (img, d) in enumerate(tomadas):
        extra = XF if idx < len(tomadas) - 1 else 0
        clipes.append((plano_tomada(img, d + extra, idx, tmp / f'tomada{idx:03d}.mp4'), d + extra))

    # 3) legenda (ASS), selo e chamada final
    fontes = tmp / 'fontes'; fontes.mkdir(exist_ok=True)
    for f in FONTES.glob('*.woff'):
        shutil.copy(f, fontes / f.name)
    cor_bgr = cor_ass(cor)
    linhas = [
        '[Script Info]', 'ScriptType: v4.00+', f'PlayResX: {W}', f'PlayResY: {H}', 'WrapStyle: 2', '',
        '[V4+ Styles]',
        'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
        f'Style: Leg,DM Sans,{LEG_TAM},&H00FFFFFF,&H00FFFFFF,&H00101010,&H78000000,1,0,0,0,100,100,0,0,1,{LEG_CONTORNO},3,2,140,140,520,1',
        f'Style: Tag,DM Sans,46,&H00FFFFFF,&H00FFFFFF,{cor_bgr},&H00000000,1,0,0,0,100,100,1,0,3,14,0,8,140,140,382,1',
        'Style: Tit,DM Sans,46,&H00FFFFFF,&H00FFFFFF,&H00101010,&H78000000,1,0,0,0,100,100,0,0,1,5,2,8,140,140,300,1',
        f'Style: Site,DM Sans,50,&H00FFFFFF,&H00FFFFFF,{cor_bgr},&H00000000,1,0,0,0,100,100,0,0,3,16,0,8,140,140,466,1',
        'Style: Cod,DM Sans,38,&H00FFFFFF,&H00FFFFFF,&H00101010,&H78000000,1,0,0,0,100,100,1,0,1,4,1,8,140,140,552,1',
        '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ]
    fade = r'{\fad(180,120)}'
    t0 = PRE + 0.1 if cp else 0.2   # com capa, o selo e o título entram quando a capa sai
    # Faixa fixa o vídeo inteiro (qualquer quadro que o YouTube escolha para a grade mostra título, preço e bairro):
    # título do imóvel + "R$ preço · bairro", dentro da zona segura (y 288..1536), largura <= 800 px.
    capa = trab.get('capa') or {}
    topo = trab.get('cabecalho') or ''
    if capa.get('gancho'):
        topo = capa['gancho']
    chip = ' · '.join(x for x in [capa.get('preco'), (capa.get('bairro') or '').upper()] if x)
    if not chip and trab.get('nome'):
        chip = trab['nome'].upper()
    def larg(t, tam):   # largura aproximada (px) do texto em corpo `tam`, pela fonte real
        return (_largura(t) - 2 * LEG_CONTORNO) * tam / LEG_TAM + 2 * 5

    def quebrar(t, tam, maximo=860, max_linhas=2):
        """Título em até 2 linhas, cada uma <= maximo px; se ainda não couber, encurta com reticências."""
        ps, ls, at = ' '.join(t.split()).split(), [], ''
        for p_ in ps:
            x = f'{at} {p_}'.strip()
            if at and larg(x, tam) > maximo:
                ls.append(at); at = p_
            else:
                at = x
        if at:
            ls.append(at)
        if len(ls) > max_linhas:
            ls = ls[:max_linhas]
            while larg(ls[-1] + '…', tam) > maximo and ' ' in ls[-1]:
                ls[-1] = ls[-1].rsplit(' ', 1)[0]
            ls[-1] += '…'
        return ls
    TIT_TAM, TAG_TAM = 46, 46
    tit_ls = quebrar(topo, TIT_TAM) if topo else []
    tag_v = 300 + len(tit_ls) * 58 + 18 if tit_ls else 300
    if tit_ls:
        linhas.append(f"Dialogue: 2,{ass_tempo(t0)},{ass_tempo(dur_total)},Tit,,0,0,0,,{{\\fad(180,0)}}" + '\\N'.join(ass_txt(x) for x in tit_ls))
    if chip:
        if larg(chip, TAG_TAM) + 2 * 14 > 860 and capa.get('preco'):
            chip = capa['preco']          # preço inteiro sempre; o bairro já está na capa
        linhas.append(f"Dialogue: 2,{ass_tempo(t0 + 0.1)},{ass_tempo(dur_total)},Tag,,0,0,{tag_v},,{{\\fad(180,0)}}{ass_txt(chip)}")
    for i, c in enumerate(cenas):
        ini, fim = inicio[i], inicio[i + 1] - 0.05
        blocos = pedacos(c['legenda'])
        pesos = [len(b) + 4 for b in blocos]
        t = ini
        for b, p in zip(blocos, pesos):
            d = (fim - ini) * p / sum(pesos)
            linhas.append(f"Dialogue: 1,{ass_tempo(t)},{ass_tempo(t + d - 0.02)},Leg,,0,0,0,,{ass_txt(b)}")
            t += d
    site = trab.get('site') or 'house.corretordofuturo.app'
    t_fim = inicio[len(cenas) - 1]
    linhas.append(f"Dialogue: 2,{ass_tempo(t_fim)},{ass_tempo(dur_total)},Site,,0,0,{tag_v + 92},,{fade}{ass_txt(site)}")
    if trab.get('codigo'):
        linhas.append(f"Dialogue: 2,{ass_tempo(t_fim)},{ass_tempo(dur_total)},Cod,,0,0,{tag_v + 176},,{fade}Código {ass_txt(trab['codigo'])}")
    (tmp / 'legenda.ass').write_text('\n'.join(linhas) + '\n', encoding='utf-8')

    # 4) junta tudo: cruzamentos, legenda, selo, áudio normalizado
    ins, fil = [], []
    for c, _ in clipes:
        ins += ['-i', c]
    acum = clipes[0][1]
    ult = '[0:v]'
    for i in range(1, len(clipes)):
        off = acum - XF
        fil.append(f"{ult}[{i}:v]xfade=transition=fade:duration={XF}:offset={off:.3f}[x{i}]")
        ult = f'[x{i}]'
        acum = off + clipes[i][1]
    n_in = len(clipes)
    ass_arq = str(tmp / 'legenda.ass').replace(':', r'\:')
    fil.append(f"{ult}trim=duration={dur_total:.3f},setpts=PTS-STARTPTS,ass='{ass_arq}':fontsdir='{fontes}'[comleg]")
    if logo:
        ins += ['-i', logo]
        fil.append(f"[comleg][{n_in}:v]overlay=(W-w)/2:110[comlogo]")
        n_in += 1
    else:
        fil.append('[comleg]null[comlogo]')
    if cp:
        # a capa por cima de tudo nos primeiros segundos: foto com leve zoom + gradiente/texto/selo, dissolvendo no fim
        nc = int(round((CAPA_DUR + CAPA_FADE) * FPS))
        ins += ['-i', cp['fundo'], '-i', cp['sobre']]
        fil.append(f"[{n_in}:v]scale={W * 2}:{H * 2}:flags=lanczos,setsar=1,"
                   f"zoompan=z='1+0.07*on/{nc}':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':d={nc}:s={W}x{H}:fps={FPS}[cz]")
        fil.append(f"[cz][{n_in + 1}:v]overlay=0:0:eof_action=repeat,format=yuva420p,fade=t=out:st={CAPA_DUR}:d={CAPA_FADE}:alpha=1[capav]")
        fil.append("[comlogo][capav]overlay=0:0:eof_action=pass,format=yuv420p[v]")
        n_in += 2
    else:
        fil.append('[comlogo]null[v]')
    ins += ['-i', tmp / 'narracao.wav']
    fil.append(f"[{n_in}:a]loudnorm=I=-14:TP=-1.5:LRA=11,apad,atrim=duration={dur_total:.3f},afade=t=out:st={dur_total - 0.4:.3f}:d=0.4[a]")
    sh('ffmpeg', '-v', 'error', '-y', *ins, '-filter_complex', ';'.join(fil), '-map', '[v]', '-map', '[a]',
       '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-r', FPS,
       '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', '-t', f'{dur_total:.3f}', saida)
    out = {'arquivo': str(saida), 'segundos': round(duracao(saida), 2), 'tempo_fala': round(tempo, 3), 'capa': bool(cp)}
    if miniatura:
        out['miniatura'] = miniatura
        out['capa_jpg'] = cp['jpg']
    return out


if __name__ == '__main__':
    if len(sys.argv) < 3:
        print(__doc__); sys.exit(2)
    trab = json.loads(Path(sys.argv[1]).read_text(encoding='utf-8'))
    print(json.dumps(render(trab, sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None), ensure_ascii=False))
