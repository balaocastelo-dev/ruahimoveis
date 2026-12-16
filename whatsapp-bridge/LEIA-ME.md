# Ponte do WhatsApp da HOUSE

A Vercel não guarda a sessão do WhatsApp: cada função nasce e morre. Esta pasta é um processo que fica ligado, segura o pareamento por QR code (Baileys, aparelho conectado) e fala com o painel.

O painel em https://house.corretordofuturo.app nunca manda mensagem de verdade sem `CAPTACAO_IA_ENVIAR=1`. Esta ponte também recusa `POST /send` enquanto `CAPTACAO_IA_ENVIAR` não for `1` aqui. Os dois lugares precisam concordar.

Mensagem que chega no celular entra no pré-atendimento que já existe: a ponte faz `POST` em `/webhook/captacao-ia-whatsapp` com o cabeçalho `x-captacao-token`.

## O que a ponte expõe

Todas as rotas exigem o token (`Authorization: Bearer …` ou `x-bridge-token`). Sem ele a resposta é 401.

| Método | Caminho | Função |
| --- | --- | --- |
| GET | `/status` | `estado`, `numero`, `conectado`, `qr` (imagem em data URL quando está pareando) |
| GET | `/qr` | O mesmo estado, com o QR code atual |
| POST | `/logout` | Desconecta o aparelho e gera outro QR code |
| POST | `/send` | `{ "telefone", "texto" }`. Só transmite com `CAPTACAO_IA_ENVIAR=1` |
| GET | `/conversas` | Conversas registradas (nome, número, última mensagem, total). `?busca=` filtra |
| GET | `/conversas/mensagens?jid=` | Mensagens de uma conversa |
| POST | `/conversas/historico` | `{ "jid" }`: pede ao celular mensagens anteriores (não envia nada ao contato) |
| POST | `/aviso` | `{ "texto" }`: avisa só os números de `WHATSAPP_AVISO_PARA` (o dono do sistema). Não depende de `CAPTACAO_IA_ENVIAR` e nunca alcança clientes |

Não há segredo no código. O token fica no ambiente.

## Variáveis

Crie `whatsapp-bridge/.env` a partir de `.env.example` (não commite esse arquivo):

- `WHATSAPP_BRIDGE_TOKEN` — 16 caracteres ou mais. O mesmo valor na Vercel, na variável `WHATSAPP_BRIDGE_TOKEN`.
- `PORT` — padrão `8787`.
- `HOST` — padrão `0.0.0.0` (todas as interfaces). Use `127.0.0.1` quando o painel roda na mesma máquina: aí `WHATSAPP_BRIDGE_URL=http://127.0.0.1:8787` e a ponte não fica aberta na rede.
- `WHATSAPP_BRIDGE_SESSAO` — pasta da sessão. Padrão `./sessao`. Não apague enquanto quiser o aparelho pareado.
- `CAPTACAO_IA_WEBHOOK_URL` — `https://house.corretordofuturo.app/webhook/captacao-ia-whatsapp`
- `CAPTACAO_IA_WEBHOOK_TOKEN` — o mesmo `CAPTACAO_IA_WEBHOOK_TOKEN` já usado no painel.
- `WHATSAPP_BRIDGE_REGISTRAR` — `0` desliga o registro das conversas. Ligado, a ponte guarda em SQLite (`WHATSAPP_BRIDGE_CONVERSAS`, padrão ao lado da pasta da sessão) as mensagens individuais que chegam e saem e o histórico que o celular entregar. Grupos e status não entram; localização não guarda coordenadas.
- `WHATSAPP_AVISO_PARA` — números (com DDI, separados por vírgula) que podem receber avisos do sistema por `POST /aviso`. Vazio: nenhum aviso sai.
- `CAPTACAO_IA_ENVIAR` — deixe vazio até o QR code estar pareado e conferido. Só então coloque `1` aqui e na Vercel.

Na Vercel (projeto imob-house), além do token:

- `WHATSAPP_BRIDGE_URL` — endereço que a Vercel alcança, por exemplo `https://whatsapp.seudominio`. Um IP da rede do escritório não serve: a Vercel está fora dessa rede. Use um túnel ou um servidor com HTTPS.
- `CAPTACAO_IA_WHATSAPP=qr`
- `CAPTACAO_IA_ENVIAR=1` só quando for para sair mensagem de verdade.

Quem entra como administrativo vê o QR code na tela de boas-vindas. No celular: WhatsApp > Aparelhos conectados > Conectar aparelho.

## Linux

Precisa do Node.js 22.

```bash
cd whatsapp-bridge
npm install
cp .env.example .env
# edite o .env
npm start
```

Para ficar no ar depois do logout, um serviço systemd (ajuste o caminho):

```ini
[Service]
WorkingDirectory=/opt/house/whatsapp-bridge
ExecStart=/usr/bin/node server.js
Restart=always
Environment=NODE_ENV=production
```

O `.env` da pasta já é lido pelo processo. Não coloque o token na linha de comando: ela aparece na lista de processos.

## Windows

1. Instale o Node.js 22 em https://nodejs.org.
2. Abra o PowerShell na pasta `whatsapp-bridge`.
3. `npm install`
4. Copie `.env.example` para `.env` e preencha.
5. `node server.js`

Para subir com o Windows como serviço que reinicia sozinho, o NSSM serve: `nssm install house-whatsapp-ponte node.exe server.js`, com `AppDirectory` nesta pasta e `WHATSAPP_BRIDGE_SESSAO` fora da pasta do código (assim uma atualização não apaga o pareamento). Outra opção é o Agendador de Tarefas: tarefa "Ao iniciar", ação `node.exe` com argumento `server.js` e "Iniciar em" apontando para esta pasta. Deixe "Executar estando o usuário conectado ou não".

## Docker

Na pasta `whatsapp-bridge`:

```bash
docker build -t house-whatsapp-bridge .
docker run -d --name house-wa --restart unless-stopped -p 8787:8787 --env-file .env -v house-wa-sessao:/opt/whatsapp-bridge/sessao house-whatsapp-bridge
```

O volume guarda o pareamento. Sem ele, cada container novo pede o QR code de novo.

## Conferir

Com o token no ambiente (não cole o token em histórico compartilhado):

```bash
curl -s -H "Authorization: Bearer $WHATSAPP_BRIDGE_TOKEN" http://127.0.0.1:8787/status
```

`estado` vale `qr` (tem imagem), `conectado` (com `numero`) ou `desconectado`.
