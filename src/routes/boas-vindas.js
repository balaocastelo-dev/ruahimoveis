// Tela de boas-vindas do administrativo: resumo do dia e QR code do WhatsApp da HOUSE.
// Só o perfil adm. Sem a ponte, devolve um aviso e o resumo — a tela não quebra.
const express = require('express');
const A = require('../auth');
const { one, audit } = require('../db');
const { temColuna } = require('../util');
const qr = require('../services/captacao-ia-wa');

const r = express.Router();
const soAdm = A.exigePerfil('adm');

function agoraSP() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  const data = `${p.year}-${p.month}-${p.day}`;
  return { data, inicio: data + ' 00:00:00', fim: data + ' 23:59:59' };
}

function conta(sql, ...params) {
  try {
    const row = one(sql, ...params);
    return row && row.n != null ? Number(row.n) : 0;
  } catch {
    return null;
  }
}

function resumoDia() {
  const h = agoraSP();
  const semArquivo = temColuna('leads', 'arquivado_em') ? ' AND arquivado_em IS NULL' : '';
  const semContato = temColuna('leads', 'primeiro_contato_em')
    ? conta(`SELECT count(*) n FROM leads WHERE primeiro_contato_em IS NULL AND etapa NOT IN ('perdido','escritura')${semArquivo}`)
    : null;
  const pendentes = temColuna('imoveis', 'aprovacao')
    ? conta(`SELECT count(*) n FROM imoveis WHERE aprovacao='pendente'`)
    : null;
  return {
    data: h.data,
    leads_novos: conta(`SELECT count(*) n FROM leads WHERE criado_em >= ? AND criado_em <= ? AND etapa NOT IN ('perdido')`, h.inicio, h.fim),
    sem_contato: semContato,
    visitas_hoje: conta(`SELECT count(*) n FROM visitas WHERE data_hora >= ? AND data_hora <= ? AND status <> 'cancelada'`, h.inicio, h.fim),
    imoveis_pendentes: pendentes,
    links: {
      leads_novos: '#/leads',
      sem_contato: '#/alertas',
      visitas_hoje: '#/visitas',
      imoveis_pendentes: '#/imoveis?aprovacao=pendente',
    },
  };
}

r.get('/boas-vindas', soAdm, async (req, res) => {
  const whatsapp = await qr.estadoAoVivo();
  res.json({
    nome: req.usuario.nome,
    perfil: req.usuario.perfil,
    dia: resumoDia(),
    whatsapp,
  });
});

r.post('/boas-vindas/desconectar', soAdm, async (req, res) => {
  const out = await qr.pedirAoVivo('desconectar');
  audit(req.usuario.id, 'whatsapp.desconectar', out.numero || out.estado || '');
  res.json(out);
});

module.exports = r;
