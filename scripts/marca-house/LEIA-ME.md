# Robô marca-house (ProLiant)

Trata as fotos NOVAS da pasta "Fotos" da carteira da HOUSE: tira a marca d'água reconhecida e aplica o logo
da HOUSE no canto inferior direito (13% da largura, 70% de opacidade, igual ao lote das 8.378 fotos).

- Fila: gatilho `tg_fotos_marca` (sql/fotos-marca.sql) marca `arquivos.marca_status='pendente'` em todo INSERT de
  foto na pasta "Fotos". Fotos antigas ficam com `marca_status` NULL e nunca são tocadas.
- Sistema: `/marca-api` (src/routes/fotos-marca.js), chave própria no cabeçalho `X-Marca-Chave`
  (hash em `config.marca_chave_hash`).
- Marca d'água: L7 central (molde conhecido, `alpha_canon.npy`, mesma regra do lote) + marca repetida entre as fotos
  do mesmo imóvel (consenso de gradientes, `detecta.py`), apagada com LaMa (`simple-lama-inpainting`, CPU).
- Saída: `D:\fotos-house\<CÓDIGO>\a<id>.jpg` (servida pelo serviço fotos-house / Tailscale Funnel); original em
  `D:\fotos-house-originais\<CÓDIGO>\a<id>.*` e em `arquivos.marca_origem`.

Instalação no ProLiant (já feita em 02/12/2026):
```
D:\Python312\python.exe -m venv D:\marca-house\venv
D:\marca-house\venv\Scripts\pip install torch --index-url https://download.pytorch.org/whl/cpu
D:\marca-house\venv\Scripts\pip install numpy opencv-python-headless pillow requests
D:\marca-house\venv\Scripts\pip install --no-deps simple-lama-inpainting
# modelo: D:\marca-house\modelo\big-lama.pt (variável LAMA_MODEL)
# código: D:\marca-house\app (estes arquivos + config.json com app e chave; config.json só SYSTEM/Administradores)
D:\bin\nssm.exe install marca-house D:\marca-house\venv\Scripts\python.exe D:\marca-house\app\worker.py
# log: D:\logs\marca-house.log
```
