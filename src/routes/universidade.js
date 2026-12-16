// Trilha Universidade HOUSE. Corretor estuda e faz a prova. Administrativo edita e vê as notas.
const express = require('express');
const A = require('../auth');
const { audit } = require('../db');
const uni = require('../services/universidade');

const r = express.Router();
const edita = A.exigePerfil('adm', 'gestor');

r.get('/universidade', (req, res) => {
  res.json(uni.lista(req.usuario));
});

r.get('/universidade/equipe', edita, (req, res) => {
  res.json(uni.equipe());
});

r.get('/universidade/prova', (req, res) => {
  res.json(uni.prova(req.usuario));
});

r.post('/universidade/prova', (req, res) => {
  const out = uni.responder(req.usuario, (req.body && req.body.respostas) || {});
  audit(req.usuario.id, 'universidade.prova', `nota ${out.nota} (${out.acertos}/${out.total})`);
  res.json(out);
});

r.get('/universidade/tentativas', (req, res) => {
  res.json(uni.tentativas(req.usuario.id));
});

r.get('/universidade/perguntas', edita, (req, res) => {
  res.json(uni.perguntasAdm());
});

r.patch('/universidade/perguntas/:id', edita, (req, res) => {
  const out = uni.editarPergunta(req.params.id, req.body || {});
  audit(req.usuario.id, 'universidade.pergunta', `pergunta ${out.id}`);
  res.json(out);
});

r.get('/universidade/aulas/:id', (req, res) => {
  res.json(uni.aula(req.usuario, req.params.id));
});

r.post('/universidade/aulas/:id/concluir', (req, res) => {
  const out = uni.concluir(req.usuario, req.params.id);
  audit(req.usuario.id, 'universidade.concluir', `aula ${req.params.id}`);
  res.json(out);
});

r.patch('/universidade/aulas/:id', edita, (req, res) => {
  const out = uni.editarAula(req.params.id, req.body || {});
  audit(req.usuario.id, 'universidade.aula', `aula ${req.params.id}`);
  res.json({ ok: true, aula: out.aula, passos: out.passos });
});

module.exports = r;
