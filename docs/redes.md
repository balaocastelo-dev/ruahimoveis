# Redes e publicações

Tela: **Conteúdo › Redes e publicações** (`#/redes`). Cada imobiliária gerencia as próprias redes e publicações.

## O que faz

- Gera sozinho os posts do **Instagram**, **Facebook** e **Google Meu Negócio** com o que já está público:
  - imóveis do portal (rodízio: quem nunca saiu primeiro; o mesmo imóvel só volta depois de alguns dias);
  - textos do blog (cada um uma vez, depois de publicado no blog);
  - **revista da semana** (sábado, 10h): capa com 4 imóveis + um slide por imóvel + convite final;
  - guias de bairro (o mesmo bairro só volta depois de 4 semanas).
- Calendário mensal: abrir o post, mudar dia/hora, editar legenda e hashtags, escolher as redes, trocar o imóvel,
  tirar do calendário, aprovar, publicar agora, baixar as artes.
- Aba **Escolher imóveis**: post extra para imóveis escolhidos (lançamento, baixa de preço…).
- **Modo**: "saem sozinhas" (padrão) ou "aprovar antes" (cada post espera o gestor; "Aprovar o mês").

## Cadência (pelo plano da plataforma)

| Plano | Imóveis | Blog | Bairro | Revista |
|---|---|---|---|---|
| Essencial | seg, qua, sex 12h | ter, qui 9h | — | sáb 10h |
| Profissional | todo dia 12h | seg a sex 9h | qua 18h30 | sáb 10h |
| Rede / Fundador | todo dia 12h e 19h | todo dia 9h | ter e sex 18h30 | sáb 10h |

O plano vem de `plataforma.imobiliarias.plano` pela função `plataforma.meu_plano()`. Sem ela, vale `PLANO` (padrão profissional).
Código: `src/social/planos.js`.

## Artes

`src/social/arte.js` monta JPEGs com sharp: foto + logo e cores do tema (`public/temas/<TEMA>`) + texto em curvas
(fontes DM Sans e Cormorant em `src/social/fontes`, licença OFL; a Vercel não tem fontes instaladas).
Feed 1080×1350 (4:5) e Google 1200×900 (4:3). Valor e números vêm do banco na hora de desenhar.
Signature (≥ R$ 10 mi) sai sem valor. Nunca endereço, dono ou CRM. Fotos internas nunca entram.
Portal de demonstração (`PORTAL_DEMONSTRACAO=1`): carimbo "Imagem ilustrativa" e nada vai para redes de verdade.

Endereço público assinado: `/social/arte/<id>/<n>.jpg?f=feed|google&v=<versão>&s=<assinatura>`.

## Publicação

- Ciclo: `POST /social-ciclo` com o cabeçalho `x-social-ciclo` = `config.social_ciclo_token` (criado junto com a imobiliária em `plataforma.criar_imobiliaria`, ou pelo próprio ciclo).
- Imobiliária nova já nasce com tudo: as tabelas vêm da imobiliária (o molde), o usuário de banco ganha `plataforma.meu_plano()` e o token do ciclo. Quando ela fica ativa e publicada, o calendário se monta sozinho na rodada seguinte.
  O Supabase chama a cada 10 min (`plataforma.social_ciclo()`, pg_cron `plataforma-social-ciclo`) todas as imobiliárias ativas e publicadas.
- O ciclo planeja os próximos 35 dias (no máximo 1 vez por hora) e publica o que chegou a hora (até 3 por rodada).
- Sem conta conectada: o post fica **pronto para postar** (baixar artes, copiar legenda, "Já postei à mão").
- Falha numa conta: "saiu em parte" e tenta de novo só nela (até 3 vezes, a cada 15 min). As outras contas do mesmo post seguem. Limite de chamadas da Meta adia aquela conta e não consome as 3 tentativas. Mais de 24 h atrasado não sai sozinho.
- Facebook e Instagram: cada conta pode ter um segmento. Cada imóvel sai em uma conta só, nesta ordem: acima de R$ 2 milhões (Select), Paulínia, casa, terreno/área/chácara, e o resto na conta principal. Dicas e bairros vão para o segmento de conteúdo. Bastidores vão para o segmento de bastidores. Enquanto nenhuma conta tiver segmento, as marcadas continuam recebendo os posts. O resultado, o link e as tentativas ficam por conta. Arte do Instagram em `f=feed` e do Facebook em `f=facebook`.
- Imóvel vendido/retirado: o post sai do calendário e o horário volta para o rodízio.

### Contas (`src/social/redes.js`)

- **Facebook + Instagram**: app da plataforma na Meta. Variáveis `META_APP_ID`, `META_APP_SECRET` (e opcional `META_GRAPH_VERSION`, padrão v24.0)
  em cada projeto da Vercel. Endereço de retorno a cadastrar no app: `https://<imobiliária>/redes/retorno/meta`.
  Permissões: pages_show_list, pages_read_engagement, pages_manage_posts, business_management, instagram_basic, instagram_content_publish
  (exigem a revisão do app e a verificação da empresa na Meta). O Instagram precisa ser conta profissional ligada à Página.
  A conexão lista `/me/accounts` (papel direto na Página) e, com `business_management` aceito no token, `owned_pages` e `client_pages` de cada portfólio (`/me/businesses`), mais o Instagram do portfólio. Página sem token de acesso ou Instagram sem Página ligada aparecem no aviso e não publicam.
  Várias Páginas e Instagrams podem estar conectados. Conta nova nasce desmarcada e sem segmento. Em Contas, escolha o segmento e marque a principal se houver mais de uma. Rafael Lorenzo Garcia, @rafael.lorenzo_ e A.RamosGrupo/L7 não entram. Conta que já estava marcada continua marcada, sem reconectar. Nas outras redes segue uma conta por vez.
- **Google Meu Negócio**: o mesmo projeto do Google do Drive (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`), escopo business.manage
  (o Google precisa liberar o acesso às APIs do Business Profile). Retorno: `https://<imobiliária>/redes/retorno/google`.
- **Threads** (`src/social/redes/threads.js`): caso de uso Threads do mesmo app da Meta. Variáveis `THREADS_APP_ID` e `THREADS_APP_SECRET`
  (o app tem dois IDs: vale o "ID do app do Threads", em Configurações do app › Básico). Permissões `threads_basic` e `threads_content_publish`;
  a conta @house.gestaoimobiliaria entra como Testador do Threads (sem App Review). Retorno: `https://<imobiliária>/redes/retorno/threads`;
  desinstalar: `/redes/threads/desinstalar`; apagar dados: `/redes/threads/excluir` (os dois com `signed_request`). Também conecta colando o token
  (`POST /api/social/conectar-threads-token`). Token longo de 60 dias, renovado sozinho ao publicar (faltando < 10 dias). Foto única ou carrossel
  (até 20), texto até 500 (emoji conta 4) com o link rastreado `/r/<id>h`. Entra DESLIGADO; ao conectar, `liberar()` liga a rede, põe o Threads nos
  posts agendados e agenda uma cópia dos já publicados (origem `threads`, chave `<chave>#threads`), 1 por dia (20:00, 10:30, 15:00, 21:30), até 4 posts do Threads por dia.
  Reexecutar: `POST /api/social/threads/liberar`.
- **LinkedIn** (`src/social/redes/linkedin.js`, rotas em `src/routes/social-linkedin.js`): HOUSE Gestão Imobiliária. App em developer.linkedin.com
  (aba Auth: `LINKEDIN_CLIENT_ID` e `LINKEDIN_CLIENT_SECRET` na Vercel; redirect `https://<imobiliária>/redes/retorno/linkedin`). O modo vigente é
  `LINKEDIN_MODO=pagina|perfil` (padrão **perfil** enquanto a Página não tem Community Management). No modo perfil os escopos são
  `openid profile w_member_social` (Share on LinkedIn + OpenID Connect) e o post sai no perfil de quem conectou; o painel mostra
  "Publicando no perfil pessoal até o LinkedIn aprovar a Página". Postar na Página exige o produto **Community Management API**
  (escopos `w_organization_social` e `rw_organization_admin`), um app separado, e as credenciais `LINKEDIN_PAGE_CLIENT_ID` /
  `LINKEDIN_PAGE_CLIENT_SECRET` (quando existirem, o modo pagina as usa; senão cai no app atual). Quem conecta a Página precisa ser administrador.
  Também conecta colando token do gerador do portal + número da Página (`POST /api/social/linkedin/token`). Posta com Images API + Posts API (`Linkedin-Version` padrão 202611,
  `LINKEDIN_VERSION` troca): uma foto (`content.media`) ou várias (`multiImage`, até 10), arte em alta resolução igual à do Facebook, texto com os reservados do formato "little" escapados,
  até 4 hashtags e o link rastreado `/r/<id>n`. Token de 60 dias, renovado com o refresh token quando faltam < 3 dias (sem refresh, a tela avisa e é preciso reconectar).
  Entra DESLIGADO (`ajustes.redes.linkedin=false`); ao conectar, `aoConectar()` liga a rede, põe o LinkedIn nos posts agendados, cria uma cópia só-LinkedIn (chave `<chave>#linkedin`, status
  `pausado` até conectar) dos já publicados e dos "prontos para postar", em horários livres (07:00, 13:00, 17:00; no máximo 3 por dia na rede), e solta as cópias.
  Preparar antes de conectar: `POST /api/social/linkedin/preparar` (`{"simular":true}` só mostra o plano). Reexecutar não duplica.
- **Pinterest** (`src/social/redes/pinterest.js`): conta comercial da imobiliária, API v5. Variáveis `PINTEREST_APP_ID`, `PINTEREST_APP_SECRET`
  e `PINTEREST_ACESSO` (`trial`, o padrão, ou `standard`); opcionais `PINTEREST_MAX_DIA` (padrão 3) e `PINTEREST_SANDBOX=1`. Escopos `boards:read`,
  `boards:write`, `pins:read`, `pins:write`, `user_accounts:read`. Retorno: `https://<imobiliária>/redes/retorno/pinterest`. No **Trial** os pins e boards
  só o dono vê (sandbox): a conta conecta, mas fica DESLIGADA e a rede desligada nos Ajustes. Com o **Standard** aprovado (`PINTEREST_ACESSO=standard`),
  reconectar liga a conta e a rede, põe o Pinterest nos posts agendados com página própria (imóvel, Signature, blog, bairro, revista) e cria uma cópia
  (origem `pinterest`, chave `pin:<id>`) dos já publicados, um por imóvel/texto, em horário livre, no máximo 3 pins por dia contando os do calendário.
  Um pin por post, com a arte do Facebook (original, até 2048 px), board por tipo e cidade (ex.: "Casas em condomínio em Campinas"), link `/r/<id>p`
  (UTM `utm_source=pinterest`). O mesmo imóvel/texto não gera um segundo pin. Conferir: `GET /api/social/pinterest/status`; reexecutar as cópias:
  `POST /api/social/pinterest/retroativos` (`{"simular":true}` só mostra).
- Tokens cifrados no banco (chave derivada do DATABASE_URL, igual no PC e no link). No Facebook e no Instagram, `ativo` quer dizer "recebe posts" e pode haver várias. Nas outras redes, uma conta ativa por vez. Sem coluna nova: o resultado por conta fica no JSON de `social_posts.resultado`.

## Visibilidade e retorno

- Link rastreado `/r/<id><i|f|g|h|n|p|l>`: conta o clique (`social_cliques`), guarda a origem por 30 dias e leva à página com UTM.
  O cliente que pedir visita no portal entra no CRM como "Portal <cliente> · redes (Instagram/Facebook/Google/link na bio)".
- **Link na bio**: `/links` mostra as últimas publicações, cada uma levando à página certa (o visitante não sai do site).
- Painel do gestor: posts nas redes no mês e contas conectadas de cada imobiliária.

## Banco

`social_posts`, `social_contas`, `social_cliques` (`sql/social.sql`, aplicado em todos os schemas; a imobiliária é o molde para as próximas).
Teste: `node test/social.js`.
