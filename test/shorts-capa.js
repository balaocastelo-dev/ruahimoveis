// Teste das capas dos Shorts (capa vertical 1080x1920 e miniatura 1280x720): nada de texto, selo ou foto fora da
// zona segura da interface do Shorts, e a foto sempre inteira (contain), nunca recortada.
//   node test/shorts-capa.js
// Precisa de python3 + Pillow (o robô dos Shorts usa os dois); sem eles o teste avisa e passa.
const { spawnSync } = require('child_process');
const path = require('path');
const assert = require('assert');

const py = spawnSync('python3', ['-c', 'import PIL'], { encoding: 'utf8' });
if (py.status !== 0) {
  console.log('shorts-capa: python3/Pillow ausentes, teste pulado');
  process.exit(0);
}
const r = spawnSync('python3', [path.join(__dirname, '..', 'scripts', 'shorts', 'capa.py'), '--teste'], { encoding: 'utf8' });
assert.strictEqual(r.status, 0, `capa.py --teste falhou:\n${r.stdout}\n${r.stderr}`);
assert.match(r.stdout, /dentro da zona segura, fotos inteiras/);
console.log(r.stdout.trim());
