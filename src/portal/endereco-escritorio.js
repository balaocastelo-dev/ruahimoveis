// Endereço oficial do escritório da HOUSE Gestão Imobiliária.
// Só a sede da imobiliária — nunca o endereço de um imóvel da carteira.
//
// CEP 13049-900: site oficial do Swiss Park Office
// (https://swisspark.com.br/swiss-park-office/) e ViaCEP
// (https://viacep.com.br/ws/13049900/json/), grande usuário
// "Swiss Park Office", Av. Antonio Artioli, 570, Swiss Park, Campinas-SP.
//
// Latitude/longitude ficam de fora: o Nominatim/OpenStreetMap achou a
// avenida (way 357293025), mas não o Edifício Santis nem o complexo.
const cfg = require('../config');

function ehHouse() {
  return String(cfg.TEMA || '').toLowerCase() === 'house' || /\bhouse\b/i.test(String(cfg.CLIENTE_NOME || ''));
}

const QUERY_MAPA = 'Edifício Santis, Swiss Park Office, Av. Antônio Artioli, 570, Sala 220, Swiss Park, Campinas - SP, 13049-900';

/** Endereço da sede, ou null quando o tenant não é a HOUSE. */
function enderecoEscritorio() {
  if (!ehHouse()) return null;
  const mapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(QUERY_MAPA)}`;
  const embedUrl = `https://maps.google.com/maps?q=${encodeURIComponent(QUERY_MAPA)}&hl=pt-BR&z=16&output=embed`;
  const linha1 = 'Edifício Santis (Bloco C) – Swiss Park Office';
  const linha2 = 'Av. Antônio Artioli, 570, Sala 220';
  const linha3 = 'Swiss Park, Campinas - SP, CEP 13049-900';
  const texto = `${linha1}, ${linha2}, ${linha3}`;
  return {
    edificio: 'Edifício Santis (Bloco C)',
    complexo: 'Swiss Park Office',
    logradouro: 'Avenida Antônio Artioli',
    numero: '570',
    complemento: 'Sala 220',
    bairro: 'Swiss Park',
    cidade: 'Campinas',
    uf: 'SP',
    cep: '13049-900',
    pais: 'BR',
    linha1,
    linha2,
    linha3,
    linhasRodape: [
      'Edifício Santis – Sala 220',
      'Swiss Park Office',
      'Av. Antônio Artioli, 570 – Swiss Park',
      'Campinas - SP, CEP 13049-900',
    ],
    texto,
    mapsUrl,
    embedUrl,
    postalAddress: {
      '@type': 'PostalAddress',
      streetAddress: 'Av. Antônio Artioli, 570, Edifício Santis (Bloco C) – Swiss Park Office, Sala 220',
      addressLocality: 'Campinas',
      addressRegion: 'SP',
      postalCode: '13049-900',
      addressCountry: 'BR',
    },
  };
}

/** Atendimento da HOUSE: 24 horas, todos os dias. Outros tenants não herdam isso. */
function atendimentoHouse() {
  if (!ehHouse()) return null;
  return {
    texto: 'Atendimento 24 horas, todos os dias',
    dados: 'Atendimento 24 horas, todos os dias, pelo WhatsApp, telefone, e-mail ou pelo formulário desta página.',
    openingHours: 'Mo-Su 00:00-23:59',
    openingHoursSpecification: {
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
      opens: '00:00',
      closes: '23:59',
    },
  };
}

/** Bloco do rodapé com o endereço da sede e, na HOUSE, o horário 24 horas. */
function htmlRodape(esc, classe = 'p-rodape-end') {
  const e = enderecoEscritorio();
  const h = atendimentoHouse();
  if (!e && !h) return '';
  const end = e
    ? `<address class="${classe}">${esc(e.linha1)}<br>${esc(e.linha2)}<br>${esc(e.linha3)}<br><a href="${esc(e.mapsUrl)}" target="_blank" rel="noopener">Como chegar</a></address>`
    : '';
  const horas = h ? `<p class="${classe}-horas">${esc(h.texto)}</p>` : '';
  return `${end}${horas}`;
}

module.exports = { enderecoEscritorio, htmlRodape, atendimentoHouse, ehHouse, QUERY_MAPA };
