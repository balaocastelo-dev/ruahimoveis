// YouTube Shorts · o roteiro bem-humorado de cada imóvel (sem IA, por regras: nada é inventado).
//
// Três estilos, alternados entre os imóveis:
//   faria-limer    sátira ao corretor ostentação ("mindset de concreto armado")
//   sincerao       realidade vs. luxo, irônico e sincero
//   documentario   documentário da natureza sobre o "habitat do rico"
//
// Só entram características que estão na ficha (quartos, suítes, vagas, áreas, bairro, cidade) ou escritas
// na descrição do imóvel (piscina, churrasqueira, closet...). Nunca o endereço nem o dono; o preço só na capa (função capa), igual ao do portal.
// Cada cena tem a FALA (o que a voz lê; o domínio por extenso) e a LEGENDA (o que aparece na tela).
const ESTILOS = ['faria-limer', 'sincerao', 'documentario'];
const VOZES = { 'faria-limer': 'pt-BR-AntonioNeural', sincerao: 'pt-BR-FranciscaNeural', documentario: 'pt-BR-AntonioNeural' };
const RITMO = { 'faria-limer': '+8%', sincerao: '+6%', documentario: '-2%' };
const NOMES = { 'faria-limer': 'Corretor Faria Limer', sincerao: 'Realidade vs. luxo', documentario: 'O habitat do rico' };
// ~50 s de fala: o Short fica entre 30 e 59 s (o documentário fala mais devagar)
const MAX_PALAVRAS = { 'faria-limer': 128, sincerao: 128, documentario: 112 };

const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const num = (n) => (Number(n) > 0 ? Math.round(Number(n)) : 0);
const milhar = (n) => String(num(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/** O que a descrição diz que o imóvel TEM (a régua é conservadora: na dúvida, não entra). */
function recursos(im) {
  const d = semAcento(im.descricao);
  const tem = (re) => re.test(d);
  const r = {
    piscina: tem(/piscina/),
    piscina_aquecida: tem(/piscina aquecida|piscina (?:com )?aquecimento|aquecimento (?:da|de) piscina/),
    hidro: tem(/hidromassagem|banheira|jacuzzi|ofuro/),
    gourmet: tem(/gourmet|churrasqueira/),
    churrasqueira: tem(/churrasqueira/),
    home_theater: tem(/home theater|sala de cinema/),
    pe_direito: tem(/pe[- ]direito duplo/),
    integrados: tem(/ambientes integrados|living integrado|conceito aberto/),
    // "preparação para energia fotovoltaica" não é ter as placas
    fotovoltaica: /fotovoltaica|placas solares|energia solar/.test(d.replace(/prepara\w* para (?:a )?(?:energia )?(?:fotovoltaica|solar)/g, '')),
    solar: tem(/aquecimento solar/),
    elevador: tem(/elevador (?:privativo|com biometria)/),
    closet: tem(/closet/),
    vista: tem(/vista livre|vista privilegiada|skyline|vista panoramica/),
    duplex: tem(/duplex/) || semAcento(im.tipo).includes('duplex'),
    carro_eletrico: tem(/carro eletrico|veiculo eletrico/),
    mobiliada: tem(/mobiliad|porteira fechada/),
    academia: tem(/academia/),
    canil: tem(/canil/),
    quadra: tem(/quadra/),
    seguranca: tem(/portaria 24|seguranca 24/),
  };
  return r;
}

const artigo = (tipo) => {
  const t = semAcento(tipo);
  if (/apartamento|apto|flat|studio|loft/.test(t)) return { um: 'um apartamento', esse: 'esse apartamento', o: 'o apartamento', casa: false };
  if (/cobertura/.test(t)) return { um: 'uma cobertura', esse: 'essa cobertura', o: 'a cobertura', casa: false };
  if (/chacara|sitio|fazenda/.test(t)) return { um: 'uma chácara', esse: 'essa chácara', o: 'a chácara', casa: true };
  return { um: 'uma casa', esse: 'essa casa', o: 'a casa', casa: true };
};
/** "no Cambuí, em Campinas" / "na Vila Nova, em Sumaré" / "em Campinas". */
const FEMININOS = /^(vila|chacara|fazenda|estancia|cidade|colina|granja|aldeia|nova|reserva|quinta|praia|ilha|serra|alameda|residencia)\b/;
function noBairro(b) { return `${FEMININOS.test(semAcento(b)) ? 'na' : 'no'} ${b}`; }
function lugar(im) {
  const b = String(im.bairro || '').trim(), c = String(im.cidade || '').trim();
  if (b && c && semAcento(b) !== semAcento(c)) return `${noBairro(b)}, em ${c}`;
  return c ? `em ${c}` : b ? noBairro(b) : '';
}

// ------------------------------------------------------------------ as falas de cada estilo
// Cada recurso: [chave do recurso, palavra que ajuda a achar a foto, fala]. A ordem é a prioridade.
const PIADAS = {
  'faria-limer': [
    ['pe_direito', 'sala', 'Pé-direito duplo, porque mindset de crescimento precisa de espaço vertical.'],
    ['piscina', 'piscina', 'E a piscina? Perfeita pra reunião de alinhamento estratégico. Com boia de flamingo.'],
    ['gourmet', 'gourmet', 'A área gourmet vem com uma churrasqueira que nunca vai ver uma carne de segunda. Aqui é picanha com networking.'],
    ['elevador', 'elevador', 'Elevador com biometria. Porque esperar elevador é coisa de quem ainda não escalou.'],
    ['hidro', 'banheira', 'Banheira de hidromassagem, pra relaxar depois de um dia intenso de reuniões que podiam ser um e-mail.'],
    ['closet', 'closet', 'Closet do tamanho de um studio na Faria Lima. Só pra guardar os coletes.'],
    ['duplex', 'escada', 'Duplex. Dois andares, igual ao seu LinkedIn: um pra trabalhar, outro pra postar que trabalhou.'],
    ['home_theater', 'tv', 'Home theater pra assistir palestra de produtividade em vez de produzir.'],
    ['fotovoltaica', 'fachada', 'Energia fotovoltaica: aqui até o sol trabalha pra você. Escalabilidade solar.'],
    ['vista', 'vista', 'Vista livre, pra olhar o horizonte e pensar no próximo round de investimento.'],
    ['carro_eletrico', 'garagem', 'Ponto pra carro elétrico: você recarrega o carro enquanto recarrega o propósito.'],
    ['mobiliada', 'sala', 'Vem mobiliada. Você só traz a escova de dente e o colete.'],
  ],
  sincerao: [
    ['integrados', 'cozinha', 'Ambientes integrados. Na prática, se alguém queimar o alho na cozinha, a suíte master fica sabendo na hora.'],
    ['pe_direito', 'sala', 'O arquiteto chamou isso de pé-direito duplo. Na prática, é o dobro de parede e nenhum quadro pra pendurar.'],
    ['hidro', 'banheira', 'E essa banheira de hidromassagem? Você vai encher uma vez por ano e depois lembrar da conta de água.'],
    ['piscina', 'piscina', 'A piscina é linda. Você vai entrar três fins de semana por ano, mas vai mostrar pra visita todo santo dia.'],
    ['elevador', 'elevador', 'Elevador com biometria. Chique, até o dia em que você chega com as duas mãos cheias de sacola.'],
    ['duplex', 'escada', 'Duplex: dois andares. Ou seja, o seu celular vai estar sempre no andar de baixo.'],
    ['gourmet', 'gourmet', 'Área gourmet com churrasqueira. Gourmet porque o mesmo churrasco aqui vem com o triplo de emoção.'],
    ['closet', 'closet', 'Um closet enorme, que em uma semana vai estar lotado de roupa que você jura que ainda vai usar.'],
    ['home_theater', 'tv', 'Home theater, pra passar quarenta minutos escolhendo o filme e dormir nos créditos de abertura.'],
    ['fotovoltaica', 'fachada', 'Energia solar: finalmente uma conta de luz que não dá vontade de chorar.'],
    ['academia', 'academia', 'Tem academia no condomínio. Fica pertinho. Mesmo assim você vai achar longe.'],
    ['vista', 'vista', 'Vista livre. A única coisa bloqueando a sua visão aqui vai ser a parcela do financiamento.'],
  ],
  documentario: [
    ['piscina_aquecida', 'piscina', 'A piscina é aquecida. Esta espécie não tolera água abaixo de vinte e oito graus.'],
    ['piscina', 'piscina', 'Às margens da piscina, o espécime descansa. Estudos indicam que ele entra na água apenas para a foto.'],
    ['hidro', 'banheira', 'Aqui, a banheira de hidromassagem. Um raro bebedouro, visitado apenas em datas comemorativas.'],
    ['gourmet', 'gourmet', 'Na área gourmet, o espécime dominante demarca território com a churrasqueira, enquanto explica pela décima vez o ponto da picanha.'],
    ['elevador', 'elevador', 'Nesta espécie de residência, ninguém sobe escada. O elevador com biometria evita qualquer esforço desnecessário.'],
    ['pe_direito', 'sala', 'O pé-direito duplo garante que as conversas sobre investimentos ecoem por todos os cômodos.'],
    ['fotovoltaica', 'fachada', 'Placas fotovoltaicas. A espécie aprendeu a se alimentar diretamente do sol.'],
    ['canil', 'jardim', 'Há inclusive um canil. Os animais domésticos deste habitat vivem melhor que muitos de nós.'],
    ['mobiliada', 'sala', 'O habitat é entregue mobiliado. O espécime só precisa trazer o próprio ego.'],
    ['closet', 'closet', 'No closet, a espécie armazena reservas de roupa para três estações e meia.'],
    ['vista', 'vista', 'Do alto, a vista livre permite observar o horizonte. E as cotações da bolsa.'],
  ],
};

function abertura(estilo, im, a) {
  const area = num(im.area_util) || num(im.area_total);
  const onde = lugar(im);
  if (estilo === 'faria-limer') {
    return {
      fala: `Você não está comprando apenas ${a.um}. Você está adquirindo um mindset${area ? ` de ${area} metros quadrados` : ''}${onde ? ` ${onde}` : ''}, com espaço de sobra pro seu ego.`,
      foto: 'capa',
    };
  }
  if (estilo === 'sincerao') {
    const carro = num(im.iptu) >= 10000 ? ' onde o IPTU custa mais que o meu carro.' : num(im.valor_condominio) >= 2500 ? ' onde o condomínio do mês custa mais que o meu aluguel.' : ' onde o único defeito é você ainda não morar aqui.';
    return { fala: `Bem-vindos a mais ${a.um}${onde ? ` ${onde}` : ''},${carro}`, foto: 'capa' };
  }
  const terreno = num(im.area_total) >= 500 && a.casa ? `, num terreno de ${milhar(im.area_total)} metros quadrados` : '';
  return { fala: `Observem em silêncio o habitat natural do milionário brasileiro. Estamos${onde ? ` ${onde}` : ' aqui'}${terreno}.`, foto: 'capa' };
}
function numeros(estilo, im) {
  const q = num(im.quartos), s = num(im.suites), v = num(im.vagas), area = num(im.area_util) || num(im.area_total);
  const partes = [];
  if (s) partes.push(`${s} ${s === 1 ? 'suíte' : 'suítes'}`); else if (q) partes.push(`${q} ${q === 1 ? 'quarto' : 'quartos'}`);
  if (v) partes.push(`${v} ${v === 1 ? 'vaga' : 'vagas'}`);
  if (area) partes.push(`${area} metros quadrados`);
  if (!partes.length) return null;
  const lista = partes.length > 1 ? `${partes.slice(0, -1).join(', ')} e ${partes[partes.length - 1]}` : partes[0];
  if (estilo === 'faria-limer') return { fala: `São ${lista}. Isso não é imóvel, é portfólio.`, foto: 'quarto' };
  if (estilo === 'sincerao') {
    if (s >= 2) return { fala: `São ${lista}. Cada um com o seu banheiro, e acabou a briga de quem demora no banho.`, foto: 'quarto' };
    return { fala: `São ${lista}. Espaço suficiente pra perder o controle remoto todo dia.`, foto: 'quarto' };
  }
  return { fala: `${lista[0].toUpperCase()}${lista.slice(1)}. Um verdadeiro refúgio urbano.`, foto: 'quarto' };
}
const SITE_FALA = 'house ponto corretor do futuro ponto app';
function fecho(estilo, site) {
  const falaSite = site === 'house.corretordofuturo.app' ? SITE_FALA : site.replace(/\./g, ' ponto ');
  if (estilo === 'faria-limer') return { fala: `Não tem esse valor na conta? Sem problema: salva o vídeo, manda no grupo da família e finge que está esperando o Pix cair. Visita pelo link na descrição, ou em ${falaSite}.`, foto: 'capa' };
  if (estilo === 'sincerao') return { fala: `Gostou? O link pra agendar a visita está na descrição, ou em ${falaSite}. Só não esquece o extrato bancário, porque o cafezinho aqui é caro.`, foto: 'capa' };
  return { fala: `Agende sua visita e descubra quantos rins você precisaria vender pra dar a entrada. Link na descrição, ou em ${falaSite}.`, foto: 'capa' };
}
const palavras = (t) => String(t).split(/\s+/).filter(Boolean).length;

/** A legenda na tela: igual à fala, com o domínio escrito do jeito certo e "m²". */
function legendaDe(fala, site) {
  return fala.replace(SITE_FALA, site).replace(/ metros quadrados/g, ' m²');
}

/**
 * O roteiro de um imóvel.
 *   im: { codigo, tipo, bairro, cidade, quartos, suites, vagas, area_util, area_total, iptu, valor_condominio, descricao }
 *   estilo: um dos ESTILOS (ou o índice, para alternar)
 *   site: o domínio do portal (sem https)
 * Devolve { estilo, nome, voz, ritmo, cenas: [{ fala, legenda, foto }], titulo, descricao, tags }.
 */
function roteiro(im, estilo, { site = 'house.corretordofuturo.app', link = null, marca = 'HOUSE' } = {}) {
  if (typeof estilo === 'number') estilo = ESTILOS[((estilo % 3) + 3) % 3];
  if (!ESTILOS.includes(estilo)) estilo = ESTILOS[0];
  const a = artigo(im.tipo);
  const r = recursos(im);
  const ini = abertura(estilo, im, a);
  const nums = numeros(estilo, im);
  const fim = fecho(estilo, site);
  const usados = new Set();
  let meio = [];
  for (const [k, foto, fala] of PIADAS[estilo]) {
    if (!r[k]) continue;
    // piscina aquecida já fala da piscina; banheira e piscina não repetem "conta de água"
    if (k === 'piscina' && usados.has('piscina_aquecida')) continue;
    usados.add(k);
    meio.push({ fala, foto, recurso: k });
  }
  const conta = () => [ini, ...meio, nums, fim].filter(Boolean).reduce((s, c) => s + palavras(c.fala), 0);
  while (meio.length > 2 && conta() > MAX_PALAVRAS[estilo]) meio.pop();
  // pouca coisa na ficha: o vídeo fica curto, mas nunca inventa recurso
  const cenas = [ini, ...meio.slice(0, Math.ceil(meio.length / 2)), nums, ...meio.slice(Math.ceil(meio.length / 2)), fim]
    .filter(Boolean).map((c) => ({ fala: c.fala, legenda: legendaDe(c.fala, site), foto: c.foto, ...(c.recurso ? { recurso: c.recurso } : {}) }));
  const tipoTit = String(im.tipo || 'Imóvel');
  const titulo = `${tipoTit}${im.bairro ? ` ${noBairro(im.bairro)}` : ''}${im.cidade ? `, ${im.cidade}` : ''} · ${NOMES[estilo]} #Shorts`.slice(0, 100);
  const specs = [num(im.suites) ? `${num(im.suites)} suítes` : num(im.quartos) ? `${num(im.quartos)} quartos` : '', num(im.vagas) ? `${num(im.vagas)} vagas` : '', num(im.area_util) ? `${num(im.area_util)} m² úteis` : '', num(im.area_total) && num(im.area_total) !== num(im.area_util) ? `${milhar(im.area_total)} m² de terreno` : ''].filter(Boolean).join(' · ');
  const descricao = [
    `${tipoTit}${[im.bairro, im.cidade].filter(Boolean).length ? ` · ${[im.bairro, im.cidade].filter(Boolean).join(', ')}` : ''}`,
    specs,
    '',
    `Agende sua visita: ${link || `https://${site}`}`,
    `Código ${im.codigo} · ${marca}`,
    '',
    'Vídeo bem-humorado: as piadas são ficção; as características são da ficha do imóvel.',
    '#Shorts #imoveis #imovelavenda' + (im.cidade ? ` #${semAcento(im.cidade).replace(/[^a-z0-9]/g, '')}` : ''),
  ].join('\n').replace(/\n{3,}/g, '\n\n');
  const tags = [...new Set(['imóveis', 'imóvel à venda', 'shorts', 'casa de alto padrão', marca, im.tipo, im.bairro, im.cidade, `imóveis ${im.cidade || ''}`.trim()].filter(Boolean))].slice(0, 15);
  return { estilo, nome: NOMES[estilo], voz: VOZES[estilo], ritmo: RITMO[estilo], cenas, titulo, descricao, tags, palavras: conta() };
}

// ------------------------------------------------------------------ a CAPA (primeiros ~1,5 s e miniatura)
// Só campos da ficha: tipo, bairro, cidade, preço (o mesmo que o portal mostra). Nunca endereço, nunca telefone.
const tipoBase = (tipo) => {
  const t = semAcento(tipo);
  if (/cobertura/.test(t)) return { nome: 'COBERTURA', esse: 'ESSA' };
  if (/apartamento|apto|flat|studio|loft/.test(t)) return { nome: 'APARTAMENTO', esse: 'ESSE' };
  if (/chacara|sitio|fazenda/.test(t)) return { nome: 'CHÁCARA', esse: 'ESSA' };
  if (/terreno|lote/.test(t)) return { nome: 'TERRENO', esse: 'ESSE' };
  if (/sobrado/.test(t)) return { nome: 'SOBRADO', esse: 'ESSE' };
  if (/casa/.test(t)) return { nome: 'CASA', esse: 'ESSA' };
  return { nome: 'IMÓVEL', esse: 'ESSE' };
};
/** "R$ 2,5 MILHÕES" / "R$ 850 MIL" (para o gancho; o valor exato vai na faixa de preço). */
function valorCurto(v) {
  const n = num(v);
  if (!n) return null;
  if (n >= 1e6) {
    const m = Math.round((n / 1e6) * 100) / 100;
    return `R$ ${String(m).replace('.', ',')} ${m === 1 ? 'MILHÃO' : 'MILHÕES'}`;
  }
  if (n >= 1000) return `R$ ${Math.round(n / 1000)} MIL`;
  return `R$ ${n}`;
}
/**
 * O texto da capa. `preco`: valor em reais (venda) ou aluguel mensal; null quando não há preço
 * (ou quando o portal reserva o valor aos membros). `locacao`: o preço é aluguel.
 */
function capa(im, { preco = null, locacao = false } = {}) {
  const t = tipoBase(im.tipo);
  const bairro = String(im.bairro || '').trim(), cidade = String(im.cidade || '').trim();
  const v = num(preco);
  // bairro comprido não cabe no gancho: usa a cidade
  const onde = bairro && bairro.length <= 16 ? noBairro(bairro) : cidade ? `em ${cidade}` : bairro ? noBairro(bairro) : '';
  let gancho;
  if (v && locacao) gancho = `${t.nome} PRA ALUGAR${onde ? ' ' + onde : ''}?`;
  else if (v) gancho = `${t.nome} DE ${valorCurto(v)}${onde ? ' ' + onde : ''}?`;
  else {
    const r = recursos(im);
    if (t.nome === 'CASA' && r.piscina && cidade) gancho = `CASA COM PISCINA EM ${cidade}`;
    else gancho = `VEJA ${t.esse} ${t.nome}`;
  }
  const reais = v ? `R$ ${milhar(v)}${locacao ? '/mês' : ''}` : null;
  return { gancho: gancho.toUpperCase(), preco: reais, bairro: bairro || null, cidade: cidade || null, tipo: t.nome };
}

module.exports = { ESTILOS, VOZES, NOMES, recursos, roteiro, MAX_PALAVRAS, capa, valorCurto };
