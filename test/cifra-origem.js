// CIFRA_ORIGEM: tokens cifrados com o DATABASE_URL antigo continuam legíveis depois da troca de banco.
const assert = require('assert');
delete process.env.CIFRA_ORIGEM;
process.env.DATABASE_URL = 'postgres://antigo@exemplo/db';
const origem = require('../src/cifra-origem');
assert.strictEqual(origem(), 'postgres://antigo@exemplo/db', 'sem CIFRA_ORIGEM usa o DATABASE_URL (comportamento de antes)');
const R = require('../src/social/redes');
const tok = R.cifra('token-de-teste');
assert.strictEqual(R.decifra(tok), 'token-de-teste');
process.env.DATABASE_URL = 'postgres://novo@127.0.0.1/house';
assert.strictEqual(R.decifra(tok), null, 'banco novo sem CIFRA_ORIGEM não lê o token antigo');
process.env.CIFRA_ORIGEM = 'postgres://antigo@exemplo/db';
assert.strictEqual(R.decifra(tok), 'token-de-teste', 'CIFRA_ORIGEM devolve a leitura');
console.log('cifra-origem: ok');
