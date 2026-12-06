// Google Ads · o anúncio de 1 clique de um imóvel (só a parte que pensa; nada aqui fala com o Google).
//
// A partir da ficha PÚBLICA do imóvel (a mesma do portal: sem rua, número, unidade, CEP, coordenadas
// nem proprietário) monta a campanha de Pesquisa: URL final com UTM, palavras-chave, negativas,
// anúncio responsivo (15 títulos de até 30 caracteres e 4 descrições de até 90), raio da cidade,
// orçamento diário e CPC máximo sugeridos. Também o CSV para o Google Ads Editor e um texto para copiar.
//
// Políticas do Google para imóveis: nada de público-alvo por idade, sexo, família, religião ou origem;
// nada de promessa ("garantido", "o melhor", "aprovação certa"), nada de "!" nos títulos, nada de
// MAIÚSCULAS gritadas e nunca telefone nem endereço no texto (o telefone vai como recurso, não no texto).
const fs = require('fs');
const path = require('path');

const LIMITE = { titulo: 30, descricao: 90, caminho: 15, palavra: 80, palavrasPorTermo: 10, titulos: 15, descricoes: 4 };
const MARCA = 'HOUSE';
const MARCA_LONGA = 'HOUSE Gestão Imobiliária';

// imóveis com dados ruins conhecidos: nunca anunciar
const BLOQUEADOS = new Set(['CA000195', 'CA000196', 'CA000197', 'CA000198']);

// centro aproximado de cada cidade (o raio sai do centro da cidade, nunca da casa)
const CIDADES = {
  'campinas': [-22.9056, -47.0608, 15], 'paulinia': [-22.7611, -47.1543, 10], 'sumare': [-22.8219, -47.2669, 10],
  'hortolandia': [-22.8583, -47.22, 10], 'valinhos': [-22.9706, -46.9958, 10], 'cosmopolis': [-22.6458, -47.1964, 8],
  'indaiatuba': [-23.0903, -47.2181, 10], 'vinhedo': [-23.0297, -46.975, 10], 'nova odessa': [-22.7797, -47.2958, 8],
  'itatiba': [-23.0058, -46.8389, 10], 'americana': [-22.7392, -47.3314, 10], 'jundiai': [-23.1864, -46.8842, 12],
  'louveira': [-23.0864, -46.9506, 8], 'monte mor': [-22.9467, -47.3158, 8], 'artur nogueira': [-22.5731, -47.1725, 8],
  'salto': [-23.2003, -47.2869, 8], 'itu': [-23.2642, -47.2992, 10], 'mogi guacu': [-22.3719, -46.9419, 10],
  'sao paulo': [-23.5505, -46.6333, 20], 'cotia': [-23.6036, -46.9192, 10], 'poa': [-23.5286, -46.3447, 8],
  'guaruja': [-23.9931, -46.2564, 10], 'porto feliz': [-23.215, -47.5239, 8], 'jaguariuna': [-22.7056, -46.9858, 8],
  'santa barbara d\'oeste': [-22.7536, -47.4136, 10], 'holambra': [-22.6331, -47.0556, 6], 'pedreira': [-22.7414, -46.9014, 6],
};

// palavras que o Google barra ou que viram promessa: fora de títulos e descrições
const PROIBIDAS = /\b(garantid[oa]s?|o melhor|a melhor|melhores|imperd[ií]vel|[uú]nico no mercado|aprova[cç][aã]o (certa|garantida)|sem consulta|n[uú]mero 1|n[º°] ?1|clique aqui|gr[aá]tis)\b/i;
// público-alvo discriminatório (Google: habitação não segmenta por características pessoais)
const DISCRIMINA = /\b(s[oó] para|exclusivo para|ideal para (casais|solteir|fam[ií]lia|idos|jovens|crist|evang)|sem crian[cç]as|n[aã]o aceita (crian|pets|animais)|para (homens|mulheres|crist[aã]os|evang[eé]licos|cat[oó]licos|brancos|negros))\b/i;

const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const chave = (s) => semAcento(s).toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
const slug = (s, max = 15) => { let r = chave(s).replace(/'/g, '').replace(/ /g, '-'); if (r.length > max) r = r.slice(0, max).replace(/-[^-]*$/, '') || r.slice(0, max); return r.replace(/-+$/, ''); };
const limpa = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const primeiraMaiuscula = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

// o tipo como a pessoa digita no Google
function termoTipo(tipo) {
  const t = chave(tipo);
  const mapa = { 'casa em condominio': 'casa em condomínio', 'terreno em condominio': 'terreno em condomínio', 'sala comercial': 'sala comercial', 'chacara': 'chácara', 'sitio': 'sítio', 'galpao': 'galpão', 'salao': 'salão', 'predio': 'prédio' };
  return mapa[t] || (t || 'imóvel').replace(/^imovel$/, 'imóvel');
}
function plural(tipo) {
  const t = termoTipo(tipo);
  const p = { 'apartamento': 'apartamentos', 'casa': 'casas', 'casa em condomínio': 'casas em condomínio', 'terreno': 'terrenos', 'terreno em condomínio': 'terrenos em condomínio', 'sala comercial': 'salas comerciais', 'cobertura': 'coberturas', 'sobrado': 'sobrados', 'chácara': 'chácaras', 'galpão': 'galpões', 'loja': 'lojas', 'kitnet': 'kitnets', 'studio': 'studios', 'flat': 'flats' };
  return p[t] || t;
}
const residencial = (tipo) => !/terreno|sala|loja|galp|sal[aã]o|pr[eé]dio|ponto|hotel|[aá]rea/i.test(String(tipo || ''));
const moeda = (v) => {
  const n = Number(v) || 0;
  if (n >= 1e6) { const m = n / 1e6; return `R$ ${m.toLocaleString('pt-BR', { maximumFractionDigits: m >= 10 ? 1 : 2 })} mi`; }
  if (n >= 1e4) return `R$ ${Math.round(n / 1e3).toLocaleString('pt-BR')} mil`;
  return `R$ ${Math.round(n).toLocaleString('pt-BR')}`;
};
const moedaCheia = (v) => `R$ ${Math.round(Number(v) || 0).toLocaleString('pt-BR')}`;

/** Quais imóveis não dá para anunciar (dados ruins ou faltando). Devolve a lista de motivos; vazia = pode. */
function problemasDosDados(im, negocio) {
  const m = [];
  if (!im || !im.codigo) return ['Imóvel não encontrado.'];
  if (BLOQUEADOS.has(String(im.codigo).toUpperCase())) m.push('Este imóvel está na lista de dados ruins (CA000195 a CA000198) e não pode ser anunciado.');
  if (!im.tipo) m.push('Falta o tipo do imóvel.');
  if (!im.cidade) m.push('Falta a cidade.');
  if (!im.bairro) m.push('Falta o bairro.');
  const q = Number(im.quartos);
  if (im.quartos != null && (q < 0 || q > 12)) m.push(`A ficha diz ${im.quartos} quartos: confira antes de anunciar.`);
  if (Number(im.suites) > 12) m.push(`A ficha diz ${im.suites} suítes: confira antes de anunciar.`);
  const preco = negocio === 'locacao' ? im.valor_locacao : im.valor;
  if (!(Number(preco) > 0)) m.push(negocio === 'locacao' ? 'Falta o valor do aluguel.' : 'Falta o preço de venda.');
  if (negocio !== 'locacao' && Number(preco) > 0 && (Number(preco) < 20000 || Number(preco) > 200e6)) m.push('O preço de venda parece errado: confira antes de anunciar.');
  if (negocio === 'locacao' && Number(preco) > 0 && (Number(preco) < 200 || Number(preco) > 500000)) m.push('O valor do aluguel parece errado: confira antes de anunciar.');
  return m;
}

/** Venda ou aluguel: o que a ficha permite e o que foi pedido. */
function negocioDe(im, pedido) {
  const f = String(im.finalidade || 'venda');
  if (f === 'locacao') return 'locacao';
  if (f === 'venda_locacao' && pedido === 'locacao' && Number(im.valor_locacao) > 0) return 'locacao';
  return 'venda';
}

// ------------------------------------------------------------------ arquivos da pesquisa de palavras (opcionais)
// src/ads/dados/palavras-chave.csv e negativas.csv: a pesquisa de SEO/Ads. Se existirem, somam com as regras.
function partesCsv(l) {
  const out = []; let cur = ''; let q = false;
  for (let i = 0; i < l.length; i++) {
    const ch = l[i];
    if (q) { if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur); return out.map(limpa);
}
function lerCsv(nome) {
  try {
    const linhas = fs.readFileSync(path.join(__dirname, 'dados', nome), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
    const cab = partesCsv(linhas[0] || '').map(chave);
    const col = cab.indexOf('palavra');
    if (col < 0) return [];
    return linhas.slice(1).map((l) => { const cs = partesCsv(l); const linha = Object.fromEntries(cab.map((c, i) => [c, cs[i] || ''])); return { termo: String(cs[col] || '').toLowerCase(), linha }; })
      .filter((x) => x.termo && !/[{}]/.test(x.termo)); // as linhas "modelo" ({tipo} {bairro}) já são as regras daqui
  } catch { return []; }
}
let cacheCsv = null;
function pesquisa() {
  if (!cacheCsv) cacheCsv = { palavras: lerCsv('palavras-chave.csv'), negativas: lerCsv('negativas.csv') };
  return cacheCsv;
}

// ------------------------------------------------------------------ palavras-chave
function termoValido(t) {
  const s = limpa(t).toLowerCase();
  return s.length >= 3 && s.length <= LIMITE.palavra && s.split(' ').length <= LIMITE.palavrasPorTermo && !/[!@%,*=;<>\[\]{}|^~]/.test(s);
}
function palavrasChave(im, negocio) {
  const tipo = termoTipo(im.tipo);
  const tipos = plural(im.tipo);
  const bairro = limpa(im.bairro).toLowerCase();
  const cidade = limpa(im.cidade).toLowerCase();
  const cond = im.condominio ? limpa(im.condominio).toLowerCase() : null;
  const q = Number(im.quartos) > 0 && Number(im.quartos) <= 12 ? Number(im.quartos) : null;
  const venda = negocio !== 'locacao';
  const lista = [];
  const add = (texto, tipoCorresp) => { const t = limpa(texto).toLowerCase(); if (termoValido(t) && !lista.some((x) => chave(x.texto) === chave(t))) lista.push({ texto: t, correspondencia: tipoCorresp }); };
  if (venda) {
    add(`${tipo} à venda ${bairro}`, 'EXACT');
    add(`${tipo} à venda no ${bairro}`, 'PHRASE');
    add(`comprar ${tipo} ${bairro}`, 'PHRASE');
    add(`${tipo} ${bairro} ${cidade}`, 'PHRASE');
    add(`${tipos} à venda ${bairro} ${cidade}`, 'PHRASE');
    if (q) { add(`${tipo} ${q} quartos ${bairro}`, 'PHRASE'); add(`${tipo} ${q} quartos à venda ${cidade}`, 'PHRASE'); }
    if (cond) { add(`${cond}`, 'PHRASE'); add(`${tipo} ${cond}`, 'PHRASE'); add(`${cond} à venda`, 'PHRASE'); add(`${cond} ${cidade}`, 'PHRASE'); }
    add(`imóveis à venda ${bairro} ${cidade}`, 'PHRASE');
    if (Number(im.valor) >= 1e6) add(`${tipo} alto padrão ${cidade}`, 'PHRASE');
    add(`${tipo} à venda ${cidade}`, 'PHRASE');
  } else {
    add(`${tipo} para alugar ${bairro}`, 'EXACT');
    add(`aluguel ${tipo} ${bairro}`, 'PHRASE');
    add(`alugar ${tipo} ${bairro} ${cidade}`, 'PHRASE');
    add(`${tipo} ${bairro} ${cidade} aluguel`, 'PHRASE');
    if (q) { add(`${tipo} ${q} quartos para alugar ${bairro}`, 'PHRASE'); add(`alugar ${tipo} ${q} quartos ${cidade}`, 'PHRASE'); }
    if (cond) { add(`${cond} aluguel`, 'PHRASE'); add(`${tipo} ${cond} para alugar`, 'PHRASE'); }
    add(`${tipo} para alugar ${cidade}`, 'PHRASE');
  }
  // termos da pesquisa (CSV) que casam com este imóvel: mesmo tipo e (bairro, condomínio ou cidade)
  const kt = chave(tipo).split(' ')[0];
  let daCidade = 0;
  for (const { termo, linha } of pesquisa().palavras) {
    const k = chave(termo);
    if (/marca/i.test(linha.grupo || '')) continue; // marca fica numa campanha própria, não no anúncio do imóvel
    const casaTipo = k.includes(kt);
    const casaLugar = (bairro && k.includes(chave(bairro))) || (cond && k.includes(chave(cond)));
    const casaNegocio = venda ? !/alug|locac/.test(k) : /alug|locac/.test(k);
    // nível da cidade: só se não sobrar o nome de OUTRO bairro ("apartamento cambuí campinas" não serve para o Proença)
    const conhecidas = new Set([...chave(`${tipo} ${tipos} ${cidade} ${bairro} ${cond || ''}`).split(' '), ...GENERICAS]);
    const casaCidade = cidade && k.includes(chave(cidade)) && k.split(' ').every((w) => conhecidas.has(w) || /^\d+$/.test(w));
    const corresp = /exata/i.test(linha.correspondencia || '') ? 'EXACT' : 'PHRASE';
    if (casaTipo && casaNegocio && casaLugar) add(termo, corresp);
    else if (casaTipo && casaNegocio && casaCidade && daCidade < 4) { const n = lista.length; add(termo, corresp); if (lista.length > n) daCidade++; } // da pesquisa, no nível da cidade
    if (lista.length >= 20) break;
  }
  return lista.slice(0, 20);
}

const GENERICAS = ['a', 'as', 'o', 'os', 'em', 'no', 'na', 'de', 'do', 'da', 'para', 'com', 'venda', 'vendas', 'comprar', 'compra', 'alugar', 'aluguel', 'locacao',
  'alto', 'padrao', 'luxo', 'condominio', 'condominios', 'fechado', 'fechados', 'novo', 'novos', 'pronto', 'morar', 'quartos', 'quarto', 'suite', 'suites', 'imovel', 'imoveis', 'sp'];
const NEGATIVAS_BASE = [
  'grátis', 'gratis', 'emprego', 'vagas de emprego', 'trabalhe conosco', 'curso', 'concurso', 'creci curso', 'estágio',
  'planta baixa', 'desenho', 'maquete', 'decoração', 'reforma', 'pintura', 'móveis', 'material de construção',
  'modelo de contrato', 'contrato pdf', 'pdf', 'como fazer', 'o que é', 'significado', 'wikipedia',
  'olx', 'zap imóveis', 'viva real', 'vivareal', 'quinto andar', 'quintoandar', 'imovelweb', 'chaves na mão',
  'leilão', 'leilao', 'invasão', 'ocupação',
];
// palavras que aparecem em buscas boas de imóvel ("2 vagas", "kitnet para estudante") e não podem ser negadas
const NUNCA_NEGAR = new Set(['vaga', 'vagas']);
function negativas(im, negocio, palavras = []) {
  const lista = new Set(NEGATIVAS_BASE);
  if (negocio === 'locacao') ['comprar', 'à venda', 'venda', 'financiamento', 'financiar', 'escritura', 'itbi'].forEach((x) => lista.add(x));
  else ['aluguel', 'alugar', 'para alugar', 'locação', 'temporada', 'airbnb', 'diária', 'por dia', 'quarto para alugar', 'república', 'pensão'].forEach((x) => lista.add(x));
  if (Number(im.valor) > 600000 && negocio !== 'locacao') ['minha casa minha vida', 'mcmv', 'casa verde e amarela', 'popular', 'barato', 'baratos'].forEach((x) => lista.add(x));
  if (residencial(im.tipo)) ['comercial', 'galpão', 'sala comercial'].forEach((x) => lista.add(x));
  for (const { termo, linha } of pesquisa().negativas) {
    const nivel = chave(linha.nivel || 'conta');
    // "campanha: 02..06" = campanhas de venda (negam aluguel); "campanha: 07" = aluguel (nega compra)
    if (/campanha/.test(nivel)) { const soAluguel = /\b07\b/.test(nivel); if (soAluguel !== (negocio === 'locacao')) continue; }
    if (/popular|mcmv/i.test(linha.categoria || '') && !(Number(im.valor) >= 400000 && negocio !== 'locacao')) continue;
    if (NUNCA_NEGAR.has(chave(termo))) continue;
    lista.add(termo);
  }
  return [...lista].filter((t) => termoValido(t) || t.length >= 2).filter((t) => !palavras.some((p) => (' ' + chave(p.texto) + ' ').includes(' ' + chave(t) + ' '))).slice(0, 250);
}

// ------------------------------------------------------------------ textos do anúncio
function textoOk(t) { return t && !PROIBIDAS.test(t) && !DISCRIMINA.test(t) && !/\d{4,}[\s-]?\d{4}/.test(t) && !/\(\d{2}\)/.test(t); }
function escolher(cands, max, limite) {
  const out = [];
  for (const c of cands) {
    const t = limpa(c).replace(/!/g, '');
    if (!t || t.length > limite || !textoOk(t)) continue;
    if (out.some((o) => chave(o) === chave(t))) continue;
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}
function titulos(im, negocio, semPreco) {
  const T = primeiraMaiuscula(termoTipo(im.tipo));
  const b = limpa(im.bairro); const c = limpa(im.cidade);
  const cond = im.condominio ? limpa(im.condominio) : null;
  const q = Number(im.quartos) > 0 && Number(im.quartos) <= 12 ? Number(im.quartos) : null;
  const s = Number(im.suites) > 0 && Number(im.suites) <= 12 ? Number(im.suites) : null;
  const v = Number(im.vagas) > 0 && Number(im.vagas) <= 20 ? Number(im.vagas) : null;
  const a = Number(im.area_util || im.area_total) > 0 ? Math.round(Number(im.area_util || im.area_total)) : null;
  const venda = negocio !== 'locacao';
  const preco = semPreco ? null : venda ? im.valor : im.valor_locacao;
  const acao = venda ? 'à venda' : 'para alugar';
  const Tc = primeiraMaiuscula(termoTipo(im.tipo).split(' ')[0]); // "Casa" quando "Casa em condomínio" não cabe
  const c1 = [
    `${T} ${acao} no ${b}`, `${T} ${acao} ${b}`, `${Tc} ${acao} no ${b}`, `${Tc} ${acao} ${b}`, `${T} no ${b}`, `${Tc} no ${b}`,
    cond && `${cond}`, cond && `${T} no ${cond}`, cond && `${Tc} no ${cond}`,
    q && `${q} quartos no ${b}`, q && `${T} com ${q} quartos`, q && `${Tc} com ${q} quartos`,
    preco && (venda ? `Por ${moeda(preco)}` : `Aluguel ${moeda(preco)}/mês`),
    a && `${T} de ${a} m²`, a && `${Tc} de ${a} m²`, a && `${a} m² no ${b}`,
    q && s && `${q} quartos e ${s} suíte${s > 1 ? 's' : ''}`,
    v && `${v} vaga${v > 1 ? 's' : ''} de garagem`,
    `${T} ${acao} em ${c}`, `${Tc} ${acao} em ${c}`,
    semPreco && `Seleção ${MARCA} Signature`, semPreco && 'Valor sob consulta',
    MARCA_LONGA, 'Agende sua visita', 'Veja fotos e a ficha completa', 'Atendimento 24 horas',
    im.lazer && 'Condomínio com lazer',
    `Imóveis ${acao} em ${c}`, 'Fale com um corretor', `${MARCA} Imobiliária ${c}`, 'Visita com corretor CRECI',
    `Imóveis no ${b}`, 'Fotos reais do imóvel', 'Tire suas dúvidas agora', `Ref. ${im.codigo}`,
  ].filter(Boolean);
  return escolher(c1, LIMITE.titulos, LIMITE.titulo);
}
function descricoes(im, negocio, semPreco) {
  const T = primeiraMaiuscula(termoTipo(im.tipo));
  const b = limpa(im.bairro); const c = limpa(im.cidade);
  const cond = im.condominio ? limpa(im.condominio) : null;
  const q = Number(im.quartos) > 0 && Number(im.quartos) <= 12 ? Number(im.quartos) : null;
  const s = Number(im.suites) > 0 && Number(im.suites) <= 12 ? Number(im.suites) : null;
  const v = Number(im.vagas) > 0 && Number(im.vagas) <= 20 ? Number(im.vagas) : null;
  const a = Number(im.area_util || im.area_total) > 0 ? Math.round(Number(im.area_util || im.area_total)) : null;
  const venda = negocio !== 'locacao';
  const acao = venda ? 'à venda' : 'para alugar';
  const preco = semPreco ? null : venda ? im.valor : im.valor_locacao;
  const Tc = primeiraMaiuscula(termoTipo(im.tipo).split(' ')[0]);
  const ficha = [q && `${q} quartos`, s && `${s} suíte${s > 1 ? 's' : ''}`, a && `${a} m²`, v && `${v} vaga${v > 1 ? 's' : ''}`].filter(Boolean);
  const f = (n) => ficha.slice(0, n).join(', ').replace(/, ([^,]*)$/, ' e $1');
  // um texto de cada grupo (ficha, lugar, preço, atendimento), para as 4 descrições não dizerem a mesma coisa
  const grupos = [
    [ficha.length > 2 && `${T} ${acao} no ${b}, ${c}: ${f(4)}.`, ficha.length > 2 && `${T} ${acao} no ${b}, ${c}: ${f(3)}.`, ficha.length && `${T} ${acao} no ${b}: ${f(3)}.`, ficha.length && `${Tc} ${acao} no ${b}: ${f(3)}.`, `${T} ${acao} no ${b}, em ${c}. Veja a ficha completa.`, `${Tc} ${acao} no ${b}, em ${c}.`],
    [cond && `No ${cond}, em ${c}. Veja as fotos e a ficha completa do imóvel.`, cond && `No ${cond}. Veja as fotos e a ficha completa.`, 'Veja todas as fotos, a ficha completa e agende sua visita com um corretor CRECI.'],
    [preco && (venda ? `Por ${moedaCheia(preco)}. Veja todas as fotos e agende sua visita com a ${MARCA}.` : `Aluguel de ${moedaCheia(preco)} por mês. Veja as fotos e agende sua visita.`), 'Fale com a gente e tire suas dúvidas sobre o imóvel, a visita e a documentação.'],
    [`Atendimento 24 horas pelo WhatsApp. ${MARCA} Gestão Imobiliária, em Campinas e região.`, `${MARCA}: imóveis em ${c} e região, com atendimento rápido e sem compromisso.`],
  ];
  const out = [];
  for (const g of grupos) { const x = escolher(g.filter(Boolean), 1, LIMITE.descricao).find((t) => !out.some((o) => chave(o) === chave(t))); if (x) out.push(x); }
  const extra = ['Veja todas as fotos, a ficha completa e agende sua visita com um corretor CRECI.', `${MARCA}: imóveis em ${c} e região, com atendimento rápido e sem compromisso.`, 'Fale com a gente e tire suas dúvidas sobre o imóvel, a visita e a documentação.'];
  return escolher([...out, ...extra], LIMITE.descricoes, LIMITE.descricao);
}

// ------------------------------------------------------------------ orçamento, lance e raio
function sugestaoOrcamento(im, negocio) {
  const v = Number(negocio === 'locacao' ? im.valor_locacao : im.valor) || 0;
  if (negocio === 'locacao') return { diario: 10, cpcMax: 1.5 };
  if (v >= 1.5e6) return { diario: 20, cpcMax: 3 };
  if (v >= 500000) return { diario: 15, cpcMax: 2 };
  return { diario: 10, cpcMax: 1.5 };
}
function geo(im, raioPedido) {
  const k = chave(im.cidade).replace(/'/g, "'");
  const c = CIDADES[k] || CIDADES[k.replace(/'/g, '')];
  const raio = Math.min(50, Math.max(3, Number(raioPedido) || (c ? c[2] : 10)));
  if (c) return { cidade: im.cidade, uf: im.uf || 'SP', lat: c[0], lon: c[1], raioKm: raio, origem: 'centro da cidade' };
  return { cidade: im.cidade, uf: im.uf || 'SP', lat: CIDADES.campinas[0], lon: CIDADES.campinas[1], raioKm: Math.max(raio, 25), origem: 'centro de Campinas (cidade sem coordenada na tabela)' };
}

function urlFinal(base, pagina, im) {
  const u = new URL(`${String(base).replace(/\/+$/, '')}/imoveis/${pagina.slug}`);
  u.searchParams.set('utm_source', 'google');
  u.searchParams.set('utm_medium', 'cpc');
  u.searchParams.set('utm_campaign', `imovel-${String(im.codigo).toLowerCase()}`);
  u.searchParams.set('utm_content', 'rsa');
  return u.toString();
}

/**
 * Monta o anúncio completo. `im` = ficha pública do portal, `pagina` = { slug }, `base` = https://…
 * o = { negocio, orcamento, cpcMax, raioKm, titulos, descricoes } (o que a pessoa editou na prévia)
 */
function gerar(im, pagina, base, o = {}) {
  const negocio = negocioDe(im, o.negocio);
  const problemas = problemasDosDados(im, negocio);
  const sug = sugestaoOrcamento(im, negocio);
  const palavras = palavrasChave(im, negocio);
  const neg = negativas(im, negocio, palavras);
  const tits = Array.isArray(o.titulos) && o.titulos.length ? escolher(o.titulos, LIMITE.titulos, LIMITE.titulo) : titulos(im, negocio, !!o.semPreco);
  const descs = Array.isArray(o.descricoes) && o.descricoes.length ? escolher(o.descricoes, LIMITE.descricoes, LIMITE.descricao) : descricoes(im, negocio, !!o.semPreco);
  const orc = Math.round(Math.min(500, Math.max(5, Number(o.orcamento) || sug.diario)) * 100) / 100;
  const cpc = Math.round(Math.min(20, Math.max(0.3, Number(o.cpcMax) || sug.cpcMax)) * 100) / 100;
  const g = geo(im, o.raioKm);
  const nome = `HOUSE · ${im.codigo} · ${termoTipo(im.tipo)} ${negocio === 'locacao' ? 'aluguel' : 'venda'} ${limpa(im.bairro)}`.slice(0, 120);
  const a = {
    codigo: im.codigo, negocio, campanha: nome, grupo: `${im.codigo} · ${limpa(im.bairro)}`.slice(0, 120),
    urlFinal: urlFinal(base, pagina, im), dominio: new URL(base).host,
    caminho1: slug(chave(termoTipo(im.tipo)).replace(/\b(em|de|do|da|no|na)\b/g, ' ')), caminho2: slug(chave(im.bairro).replace(/^(jardim|parque|vila|residencial) (?=\S{6,})/, '')),
    palavras, negativas: neg, titulos: tits, descricoes: descs,
    geo: g, idioma: 'pt', orcamentoDiario: orc, cpcMax: cpc, sugestao: sug,
    status: 'PAUSED', problemas, semPreco: !!o.semPreco,
  };
  a.erros = validar(a);
  return a;
}

/** Confere tudo o que o Google confere (e um pouco mais). Lista vazia = pode enviar. */
function validar(a) {
  const e = [];
  if (!a.titulos || a.titulos.length < 3) e.push('O anúncio precisa de pelo menos 3 títulos.');
  if (a.titulos && a.titulos.length > LIMITE.titulos) e.push('No máximo 15 títulos.');
  (a.titulos || []).forEach((t, i) => { if (t.length > LIMITE.titulo) e.push(`Título ${i + 1} passa de 30 caracteres.`); if (/!/.test(t)) e.push(`Título ${i + 1} tem "!", que o Google não aceita.`); if (!textoOk(t)) e.push(`Título ${i + 1} fere a política de anúncios.`); });
  if (!a.descricoes || a.descricoes.length < 2) e.push('O anúncio precisa de pelo menos 2 descrições.');
  if (a.descricoes && a.descricoes.length > LIMITE.descricoes) e.push('No máximo 4 descrições.');
  (a.descricoes || []).forEach((t, i) => { if (t.length > LIMITE.descricao) e.push(`Descrição ${i + 1} passa de 90 caracteres.`); if (!textoOk(t)) e.push(`Descrição ${i + 1} fere a política de anúncios.`); });
  const vistos = new Set(); (a.titulos || []).forEach((t) => { const k = chave(t); if (vistos.has(k)) e.push(`Título repetido: ${t}`); vistos.add(k); });
  if ((a.caminho1 || '').length > LIMITE.caminho || (a.caminho2 || '').length > LIMITE.caminho) e.push('Caminho da URL passa de 15 caracteres.');
  if (!a.palavras || !a.palavras.length) e.push('Nenhuma palavra-chave.');
  (a.palavras || []).forEach((p) => { if (!termoValido(p.texto)) e.push(`Palavra-chave inválida: ${p.texto}`); });
  if (!/^https:\/\//.test(a.urlFinal || '')) e.push('A URL final precisa ser https.');
  if (a.status !== 'PAUSED') e.push('A campanha precisa nascer pausada.');
  return e;
}

// ------------------------------------------------------------------ CSV (Google Ads Editor) e texto para copiar
const csvCampo = (v) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
function csvEditor(a) {
  const cab = ['Campaign', 'Campaign Type', 'Networks', 'Budget', 'Budget type', 'Bid Strategy Type', 'Campaign Status', 'Languages', 'Location', 'Radius', 'Unit',
    'Ad Group', 'Max CPC', 'Ad Group Status', 'Keyword', 'Criterion Type', 'Status', 'Ad type',
    ...Array.from({ length: 15 }, (_, i) => `Headline ${i + 1}`), ...Array.from({ length: 4 }, (_, i) => `Description ${i + 1}`), 'Path 1', 'Path 2', 'Final URL'];
  const linha = (o) => cab.map((c) => csvCampo(o[c])).join(',');
  const L = [cab.join(',')];
  L.push(linha({ Campaign: a.campanha, 'Campaign Type': 'Search', Networks: 'Google search', Budget: a.orcamentoDiario.toFixed(2), 'Budget type': 'Daily', 'Bid Strategy Type': 'Manual CPC', 'Campaign Status': 'Paused', Languages: 'pt' }));
  L.push(linha({ Campaign: a.campanha, Location: `(${a.geo.lat}, ${a.geo.lon})`, Radius: a.geo.raioKm, Unit: 'km' }));
  L.push(linha({ Campaign: a.campanha, 'Ad Group': a.grupo, 'Max CPC': a.cpcMax.toFixed(2), 'Ad Group Status': 'Paused' }));
  for (const p of a.palavras) L.push(linha({ Campaign: a.campanha, 'Ad Group': a.grupo, Keyword: p.texto, 'Criterion Type': p.correspondencia === 'EXACT' ? 'Exact' : 'Phrase', Status: 'Enabled' }));
  for (const n of a.negativas) L.push(linha({ Campaign: a.campanha, Keyword: n, 'Criterion Type': 'Campaign Negative Phrase' }));
  const rsa = { Campaign: a.campanha, 'Ad Group': a.grupo, 'Ad type': 'Responsive search ad', Status: 'Enabled', 'Path 1': a.caminho1, 'Path 2': a.caminho2, 'Final URL': a.urlFinal };
  a.titulos.forEach((t, i) => { rsa[`Headline ${i + 1}`] = t; });
  a.descricoes.forEach((t, i) => { rsa[`Description ${i + 1}`] = t; });
  L.push(linha(rsa));
  return '\uFEFF' + L.join('\r\n') + '\r\n';
}
function textoPronto(a) {
  const br = (n) => n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return [
    `Campanha: ${a.campanha} (Pesquisa, criar PAUSADA)`,
    `URL final: ${a.urlFinal}`,
    `Caminho: ${a.dominio}/${a.caminho1}/${a.caminho2}`,
    `Orçamento diário: R$ ${br(a.orcamentoDiario)} · CPC máximo: R$ ${br(a.cpcMax)} · Lances: CPC manual · Rede: só Pesquisa do Google`,
    `Local: raio de ${a.geo.raioKm} km do ${a.geo.origem} (${a.geo.cidade}) · Idioma: português`,
    '', 'TÍTULOS (até 30 caracteres)', ...a.titulos.map((t, i) => `${i + 1}. ${t} (${t.length})`),
    '', 'DESCRIÇÕES (até 90 caracteres)', ...a.descricoes.map((t, i) => `${i + 1}. ${t} (${t.length})`),
    '', 'PALAVRAS-CHAVE', ...a.palavras.map((p) => (p.correspondencia === 'EXACT' ? `[${p.texto}]` : `"${p.texto}"`)),
    '', 'NEGATIVAS (frase, na campanha)', a.negativas.join(', '),
  ].join('\n');
}

module.exports = { gerar, validar, csvEditor, textoPronto, problemasDosDados, palavrasChave, negativas, titulos, descricoes, geo, LIMITE, BLOQUEADOS, CIDADES, termoTipo, _limparCache: () => { cacheCsv = null; } };
