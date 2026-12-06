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

/** Bloco do rodapé com o endereço da sede (portal ou blog). */
function htmlRodape(esc, classe = 'p-rodape-end') {
  const e = enderecoEscritorio();
  if (!e) return '';
  return `<address class="${classe}">${esc(e.linha1)}<br>${esc(e.linha2)}<br>${esc(e.linha3)}<br><a href="${esc(e.mapsUrl)}" target="_blank" rel="noopener">Como chegar</a></address>`;
}

module.exports = { enderecoEscritorio, htmlRodape, ehHouse, QUERY_MAPA };
