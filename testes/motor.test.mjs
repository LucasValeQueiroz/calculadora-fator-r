import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as m from '../web/motor.js';
const T = m.validarTabelas(JSON.parse(fs.readFileSync(new URL('../web/tabelas.json', import.meta.url))));
const R = (x) => Math.round(x * 100);
const emp = (inicio, lancamentos, mais = {}) => ({ id: 'x', nome: 'Teste', inicio, lancamentos, ...mais });
// mesmos valores em todos os meses
const iguais = (de, ate, receita, folha) => Object.fromEntries(m.compFaixa(de, ate).map((c) => [c, { receita: R(receita), folhaTotal: R(folha) }]));
const perto = (a, b, d = 1e-12) => assert.ok(Math.abs(a - b) <= d, `${a} != ${b}`);
const ap = (e, c) => m.criarApurador(e, T).apurar(c);

// Recibos reais do PGDAS-D publicados nos testes do FatorSimples (Leandro Tavares de Melo, licença MIT)
for (const [comp, receita, rbt, das] of [['2024-12', 17500, 211391.25, 1185.14], ['2025-12', 20150, 236516.36, 1459.38], ['2026-04', 18928.64, 233928.74, 1362.63], ['2026-09', 18928.64, 243973.1, 1393.8]])
  test(`recibo real do PGDAS-D ${comp}: DAS ${das}`, () => {
    const l = iguais(m.compMais(comp, -12), m.compMais(comp, -1), 0, 0), p = m.compMais(comp, -1);
    l[p] = { receita: R(rbt), folhaTotal: R(rbt) }; l[comp] = { receita: R(receita), folhaTotal: 0 };
    assert.equal(ap(emp('2010-01', l), comp).das, R(das));
  });
test('partilha do recibo de 04/2026, tributo a tributo', () => {
  const l = iguais('2025-04', '2026-03', 0, 0); l['2026-03'] = { receita: 23392874, folhaTotal: 23392874 }; l['2026-04'] = { receita: 1892864 };
  assert.deepEqual(ap(emp('2010-01', l), '2026-04').tributos.map((t) => t.valor), [5451, 4769, 19145, 4156, 59138, 43604]);
});

test('28% exato é Anexo III; um centavo a menos é Anexo V; 0,2799 conta como 0,27', () => {
  const l = iguais('2025-01', '2025-12', 10000, 2800);
  assert.equal(ap(emp('2010-01', l), '2026-01').anexo, 'III'); assert.equal(ap(emp('2010-01', l), '2026-01').folgaFolha, 0);
  l['2025-06'].folhaTotal -= 1;
  const a = ap(emp('2010-01', l), '2026-01'); assert.equal(a.anexo, 'V'); assert.equal(a.fator.centesimos, 27); assert.equal(a.folgaFolha, -1);
  assert.equal(ap(emp('2010-01', iguais('2025-01', '2025-12', 10000, 2799)), '2026-01').anexo, 'V');
});
test('bordas de faixa: 180.000,00 fica na 1ª e 180.000,01 vai à 2ª, nos dois regimes', () => {
  for (const [c, de, ate] of [['2026-06', '2025-06', '2026-05'], ['2027-06', '2026-05', '2027-04']]) {
    const l = iguais(de, ate, 15000, 6000); l[c] = { receita: R(1000) };
    if (c === '2027-06') l['2027-05'] = { receita: 0, folhaTotal: 0 };
    assert.equal(ap(emp('2010-01', l), c).faixa, 1); assert.equal(ap(emp('2010-01', l), c).efetiva, 0.06);
    l[de].receita += 1; assert.equal(ap(emp('2010-01', l), c).faixa, 2);
  }
});
test('todas as bordas dos Anexos III e V: a alíquota efetiva não dá salto entre a 1ª e a 5ª faixa', () => {
  for (const v of T.anexos) for (const an of ['III', 'V']) for (let i = 0; i < 4; i++) {
    const f = v[an].faixas[i], g = v[an].faixas[i + 1], ef = (x) => (f.ate * Number(x.aliquota) / 100 - x.deduzir) / f.ate;
    perto(ef(f), ef(g), 1e-9);
  }
});
test('teto do ISS: acima de 14,92537% no Anexo III o ISS trava em 5% e o total não muda', () => {
  const l = iguais('2025-01', '2025-12', 280000, 100000); l['2026-01'] = { receita: R(100000) };
  const a = ap(emp('2010-01', l), '2026-01'); assert.equal(a.faixa, 5); assert.ok(a.efetiva > 0.1492537); assert.ok(a.tetoIss);
  assert.equal(a.tributos.find((t) => t.nome === 'ISS').valor, 500000); assert.ok(Math.abs(a.das - a.totalSemPartir) <= 3);
});
test('folha zero dá 0,01 e Anexo V; receita zero com folha dá 0,28; tudo zero dá 0,01', () => {
  assert.deepEqual([ap(emp('2010-01', iguais('2025-01', '2025-12', 1000, 0)), '2026-01')].map((a) => [a.fator.exato, a.anexo])[0], [0.01, 'V']);
  assert.deepEqual([ap(emp('2010-01', iguais('2025-01', '2025-12', 0, 1000)), '2026-01')].map((a) => [a.fator.exato, a.anexo])[0], [0.28, 'III']);
  assert.equal(ap(emp('2010-01', iguais('2025-01', '2025-12', 0, 0)), '2026-01').fator.exato, 0.01);
});

test('janela: 12/2026 e 01/2027 somam os mesmos meses; 02 e 03/2027 andam um mês', () => {
  const j = (c) => { const x = m.janela(emp('2010-01', {}), c, T).meses; return [x.length, x[0], x.at(-1)]; };
  assert.deepEqual(j('2026-12'), [12, '2025-12', '2026-11']); assert.deepEqual(j('2027-01'), [12, '2025-12', '2026-11']);
  assert.deepEqual(j('2027-02'), [12, '2026-01', '2026-12']); assert.deepEqual(j('2027-03'), [12, '2026-02', '2027-01']);
});
test('ex-MEI: receita do MEI conta, folha zero dá Anexo V, e o pró-labore de janeiro só pesa em março', () => {
  const l = iguais('2025-12', '2026-12', 1000, 0);
  for (const c of ['2027-01', '2027-02', '2027-03', '2027-04']) l[c] = { receita: R(5000), proLabore: R(4000) };
  const x = m.criarApurador(emp('2022-05', l, { saidaMei: '2027-01' }), T);
  assert.ok(x.apurar('2026-12').mei);
  assert.deepEqual(['2027-01', '2027-02'].map((c) => [x.apurar(c).fator.exato, x.apurar(c).anexo, x.apurar(c).das]), [[0.01, 'V', 77500], [0.01, 'V', 77500]]);
  const mar = x.apurar('2027-03'); assert.equal(mar.somaFolha, R(4000)); assert.equal(mar.somaReceita, R(11 * 1000 + 5000)); assert.equal(mar.fator.centesimos, 25); assert.equal(mar.anexo, 'V');
  const abr = x.apurar('2027-04'); assert.equal(abr.somaFolha, R(8000) + 22359); assert.equal(abr.anexo, 'III'); // 223,59 = CPP do DAS de janeiro, pago em fevereiro
});
test('empresa nova em 2026: 1º mês usa a própria receita x 12; 2º ao 12º, média x 12; 13º, soma de 12', () => {
  const l = {}; for (const c of m.compFaixa('2025-03', '2026-04')) l[c] = { receita: R(20000), folhaTotal: R(6000) };
  const x = m.criarApurador(emp('2025-03', l), T);
  assert.equal(x.apurar('2025-03').rbt12, R(240000)); assert.equal(x.apurar('2025-03').faixa, 2);
  assert.equal(x.apurar('2025-04').janela.tipo, 'media'); assert.equal(x.apurar('2025-04').rbt12, R(240000)); assert.equal(x.apurar('2026-02').linhas.length, 11);
  assert.equal(x.apurar('2026-03').janela.tipo, 'normal'); assert.equal(x.apurar('2026-03').linhas.length, 12);
});
test('empresa nova em 2027: 2 meses com 0,28 e 1ª faixa; 3º ao 13º, média pulando um mês; 14º, normal', () => {
  const l = {}; for (const c of m.compFaixa('2027-01', '2028-03')) l[c] = { receita: R(30000), folhaTotal: R(3000) };
  const x = m.criarApurador(emp('2027-01', l), T);
  for (const c of ['2027-01', '2027-02']) assert.deepEqual([x.apurar(c).fator.exato, x.apurar(c).anexo, x.apurar(c).faixa, x.apurar(c).das], [0.28, 'III', 1, 180000]);
  const mar = x.apurar('2027-03'); assert.deepEqual([mar.linhas.map((k) => k.comp), mar.rbt12, mar.anexo, mar.faixa], [['2027-01'], R(360000), 'V', 2]);
  assert.equal(x.apurar('2028-01').janela.tipo, 'media'); assert.equal(x.apurar('2028-01').linhas.length, 11);
  assert.equal(x.apurar('2028-02').janela.tipo, 'normal'); assert.deepEqual([x.apurar('2028-02').linhas[0].comp, x.apurar('2028-02').linhas.length], ['2027-01', 12]);
});
test('2027: CBS e IBS no lugar de PIS e Cofins, com o mesmo DAS total de 2026', () => {
  const l = iguais('2025-01', '2027-02', 15000, 5000), x = m.criarApurador(emp('2010-01', l), T);
  assert.deepEqual(x.apurar('2027-02').tributos.map((t) => t.nome), ['IRPJ', 'CSLL', 'CBS', 'CPP', 'ISS', 'IBS']);
  assert.ok(Math.abs(x.apurar('2027-02').das - x.apurar('2026-12').das) <= 2);
});
test('ISS retido sai do DAS; exportação sai sem ISS, CBS e IBS e com receita acumulada própria', () => {
  const l = iguais('2025-12', '2026-12', 10000, 5000); l['2027-01'] = { receita: R(10000), issRetido: R(10000) };
  const a = ap(emp('2010-01', l), '2027-01'); assert.equal(a.tributos.find((t) => t.nome === 'ISS').valor, 0); assert.equal(a.das, R(600 - 201));
  l['2027-01'] = { receita: 0, exportacao: R(10000) }; const b = ap(emp('2010-01', l), '2027-01');
  assert.deepEqual(b.tributos.filter((t) => t.valor > 0).map((t) => t.nome), ['IRPJ', 'CSLL', 'CPP']); assert.equal(b.das, R(600 * 0.509));
});
test('mês sem lançamento é apontado, e zero digitado não', () => {
  const l = iguais('2025-01', '2025-12', 1000, 500); delete l['2025-04'];
  const a = ap(emp('2010-01', l), '2026-01'); assert.deepEqual(a.faltam, ['2025-04']); assert.ok(a.avisos.some((v) => v.nivel === 'erro'));
  l['2025-04'] = { receita: 0, folhaTotal: 0 }; assert.deepEqual(ap(emp('2010-01', l), '2026-01').faltam, []);
});
test('sem tabela para a competência, o programa avisa em vez de inventar', () => assert.match(ap(emp('2010-01', {}), '2029-01').erro, /Sem tabela/));

test('pró-labore: INSS de 11% com teto, isenção até 5.000 e redução até 7.350', () => {
  const k = (v, e) => { const x = m.custoSocio(R(v), '2026-06', T, e); return [x.inss, x.irrf]; };
  assert.deepEqual(k(1621), [17831, 0]); assert.deepEqual(k(5000), [55000, 0]);
  assert.deepEqual(k(6000), [66000, 38002]); // conta à mão: base 5.340,00 x 27,5% - 908,73 = 559,77; menos a redução de 978,62 - 0,133145 x 6.000 = 179,75
  assert.equal(k(10000)[0], 93231); assert.equal(k(3000, { outraBaseInss: 847555 })[0], 0);
});
test('simulador: o pró-labore achado leva a 28% e um centavo a menos não', () => {
  const e = emp('2022-05', iguais('2025-12', '2026-12', 1000, 0), { saidaMei: '2027-01' }), pr = { receita: R(8000) };
  const p = m.proLaborePara28(e, T, pr, '2027-01', '2027-12');
  const an = (pl) => m.criarApurador(m.comPrevisao(e, { ...pr, proLabore: pl }, '2027-01', '2027-12'), T).apurar('2027-12').anexo;
  assert.equal(an(p), 'III'); assert.equal(an(p - 1), 'V');
});
test('simulador: o melhor pró-labore nunca custa mais que nenhum dos testados numa varredura de 100 em 100', () => {
  const e = emp('2022-05', iguais('2025-12', '2026-12', 1000, 0), { saidaMei: '2027-01' });
  for (const rec of [3000, 8000, 20000, 60000]) {
    const pr = { receita: R(rec) }, r = m.melhorProLabore(e, T, pr, '2027-01', 12, 174300);
    for (let pl = 174300; pl < R(rec * 0.6); pl += 10000) assert.ok(r.melhor.total <= m.simular(e, T, { ...pr, proLabore: pl }, '2027-01', 12).total + 100, `${rec}: ${pl}`);
  }
});
test('previsão não troca mês já lançado', () => {
  const e = emp('2010-01', { '2027-01': { receita: 1 } }), x = m.comPrevisao(e, { receita: 500 }, '2027-01', '2027-02');
  assert.equal(x.lancamentos['2027-01'].receita, 1); assert.equal(x.lancamentos['2027-02'].receita, 500); assert.equal(e.lancamentos['2027-02'], undefined);
});

test('dinheiro e competência digitados de vários jeitos', () => {
  for (const [t, v] of [['1.234,56', 123456], ['1234,5', 123450], ['1234.56', 123456], ['1234.5600000000001', 123456], ['R$ 5.300', 530000], ['5.300.200', 530020000], ['0', 0], ['20500.5', 2050050], ['1,005', 101], ['', null]]) assert.equal(m.lerDinheiro(t), v, t);
  assert.ok(Number.isNaN(m.lerDinheiro('abc'))); assert.ok(Number.isNaN(m.lerDinheiro('-5')));
  for (const t of ['2026-11', '11/2026', '2026-11-01', '01/11/2026', 'nov/26', 'Novembro 2026']) assert.equal(m.lerComp(t), '2026-11', t);
  assert.equal(m.lerComp('13/2026'), null);
});
test('CSV: exportar e importar devolve o mesmo; importar de novo não duplica', () => {
  const l = { '2026-01': { receita: 123456, proLabore: 0, obs: 'nota; com "aspas"' }, '2026-02': { receita: 5, issRetido: 5, exportacao: 7, salarios: 1, cppFora: 2, fgts: 3, cppDas: 0 }, '2026-03': { receita: 0, folhaTotal: 99 } };
  const e = emp('2020-01', l), r = m.importarCsv(m.exportarCsv(e)); assert.deepEqual(r, { lancamentos: l, erros: [] });
});
test('trecho copiado de planilha com folha e faturamento é entendido', () => {
  const r = m.importarCsv('\tExemplo\n\tMês\tFolha \tFaturamento\tFator R\n\t2026-10-01\t6000.4500000000004\t20500.5\t0.29\n\tTotais\t1\t2');
  assert.deepEqual(r, { lancamentos: { '2026-10': { folhaTotal: 600045, receita: 2050050 } }, erros: [] });
});
test('juntar cópia: repetir não duplica empresa nem mês; CNPJ igual cai na mesma empresa', () => {
  const doc = { ...m.documentoVazio(), empresas: [{ id: 'a', nome: 'Alfa', cnpj: '11.111.111/0001-11', inicio: '2020-01', lancamentos: { '2026-01': { receita: 1 } } }] };
  const um = m.juntar(m.documentoVazio(), doc), dois = m.juntar(um.documento, doc);
  assert.deepEqual([um.empresas, um.meses, dois.empresas, dois.meses], [1, 1, 0, 0]); assert.deepEqual(dois.documento, um.documento);
  const outro = structuredClone(doc); outro.empresas[0].id = 'b'; outro.empresas[0].cnpj = '11111111000111'; assert.equal(m.juntar(um.documento, outro).documento.empresas.length, 1);
});
test('arquivo estranho ou estragado é recusado', () => {
  for (const d of [null, {}, { formato: 'calculadora-fator-r', versao: 1, empresas: [{ id: 'a', nome: 'A', inicio: '2020-13', lancamentos: {} }] }, { formato: 'calculadora-fator-r', versao: 1, empresas: [{ id: 'a', nome: 'A', inicio: '2020-01', lancamentos: { '2026-01': { receita: -1 } } }] }]) assert.throws(() => m.validarDocumento(d));
  const t = structuredClone(T); t.anexos[0].III.faixas[0].partilha[0] = '5.00'; assert.throws(() => m.validarTabelas(t), /100%/);
});
