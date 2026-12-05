// Converte os CSVs do CNEFE 2022 (IBGE) em public/data/casas.json.
// Cada fonte é uma região de trabalho da missão. Uso: npm run dados
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Regiões da missão. `distrito` (opcional) filtra pelo COD_DISTRITO do IBGE.
const FONTES = [
  { regiao: 'Vargem Bonita', arquivo: '3170602_VARGEM_BONITA.csv' },
  { regiao: 'São José do Barreiro', arquivo: 'dados-fonte/3164308_SAO_JOSE_DO_BARREIRO.csv', distrito: '316430810' },
];
const saida = resolve(raiz, 'public/data/casas.json');

// Códigos de COD_ESPECIE segundo o dicionário do CNEFE 2022.
const ESPECIES = {
  1: 'Domicílio particular',
  2: 'Domicílio coletivo',
  3: 'Estabelecimento agropecuário',
  4: 'Estabelecimento de ensino',
  5: 'Estabelecimento de saúde',
  6: 'Estabelecimento de outras finalidades',
  7: 'Edificação em construção',
  8: 'Estabelecimento religioso',
};

const junta = (...p) => p.map((s) => (s || '').trim()).filter(Boolean).join(' ');
const titulo = (s) =>
  s.toLowerCase().replace(/(^|[\s(/-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase())
    .replace(/\b(De|Da|Do|Das|Dos|E)\b/g, (m) => m.toLowerCase());

// Área de trabalho de cada endereço: o quarteirão do IBGE. Na zona rural o
// IBGE usa a "quadra 0" para o setor inteiro (milhares de hectares); ali a
// área passa a ser a comunidade (localidade).
function idArea(setor, quadra, localidade) {
  if (quadra === '0' || quadra === '') return `rural-${localidade}`;
  return `${setor.slice(-6, -1)}-${quadra}`;
}

const casas = [];
let semCoord = 0;
for (const fonte of FONTES) {
  // O arquivo do IBGE costuma vir em UTF-8; se aparecer o caractere de
  // substituição, relê como Latin-1.
  const bruto = readFileSync(resolve(raiz, fonte.arquivo));
  let texto = bruto.toString('utf8');
  if (texto.includes('\uFFFD')) texto = bruto.toString('latin1');
  texto = texto.replace(/^\uFEFF/, '');
  const linhas = texto.split(/\r?\n/).filter((l) => l.trim());
  const cab = linhas[0].split(';');
  const col = Object.fromEntries(cab.map((n, i) => [n, i]));
  for (const n of ['COD_UNICO_ENDERECO', 'LATITUDE', 'LONGITUDE', 'COD_ESPECIE', 'DSC_LOCALIDADE']) {
    if (!(n in col)) throw new Error(`Coluna ${n} não encontrada em ${fonte.arquivo}`);
  }
  for (const linha of linhas.slice(1)) {
    const c = linha.split(';');
    const g = (n) => (c[col[n]] || '').trim();
    if (fonte.distrito && g('COD_DISTRITO') !== fonte.distrito) continue;
    const lat = parseFloat(g('LATITUDE'));
    const lng = parseFloat(g('LONGITUDE'));
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) { semCoord++; continue; }

    const complemento = [1, 2, 3, 4, 5]
      .map((i) => junta(g(`NOM_COMP_ELEM${i}`), g(`VAL_COMP_ELEM${i}`)))
      .filter(Boolean).join(', ');
    const numero = g('NUM_ENDERECO');

    casas.push({
      id: g('COD_UNICO_ENDERECO'),
      logradouro: titulo(junta(g('NOM_TIPO_SEGLOGR'), g('NOM_TITULO_SEGLOGR'), g('NOM_SEGLOGR'))),
      numero: numero && numero !== '0' ? junta(numero, g('DSC_MODIFICADOR')) : 'S/N',
      complemento: titulo(complemento),
      localidade: titulo(g('DSC_LOCALIDADE')),
      estabelecimento: titulo(g('DSC_ESTABELECIMENTO')),
      lat: +lat.toFixed(6),
      lng: +lng.toFixed(6),
      especie: Number(g('COD_ESPECIE')) || 0,
      q: idArea(g('COD_SETOR'), g('NUM_QUADRA'), titulo(g('DSC_LOCALIDADE'))),
      r: fonte.regiao,
    });
  }
}

mkdirSync(dirname(saida), { recursive: true });
writeFileSync(saida, JSON.stringify({ especies: ESPECIES, casas }));

const conta = (f) => Object.entries(casas.reduce((a, x) => ((a[f(x)] = (a[f(x)] || 0) + 1), a), {}))
  .sort((a, b) => b[1] - a[1]);

console.log(`\n${casas.length} pontos gravados em ${saida}`);
for (const f of FONTES) console.log(`  ${f.regiao}: ${casas.filter((c) => c.r === f.regiao).length}`);
if (semCoord) console.log(`${semCoord} linhas descartadas por não terem coordenada`);
console.log('\nPor espécie:');
for (const [k, n] of conta((x) => x.especie)) console.log(`  ${String(n).padStart(5)}  ${k} - ${ESPECIES[k] || '?'}`);
console.log('\nPor localidade:');
for (const [k, n] of conta((x) => x.localidade)) console.log(`  ${String(n).padStart(5)}  ${k}`);
