// Motor de cálculo do Fator R e do DAS (Anexos III e V). Sem tela e sem rede: recebe dados, devolve contas.
// Dinheiro entra e sai em centavos inteiros. As contas usam BigInt para não ter erro de arredondamento.
// Todos os números da lei ficam em tabelas.json.

const E4 = 10000n;
const B = (n) => BigInt(n);

// ---------- competências "AAAA-MM" ----------
export const compValida = (c) => typeof c === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(c);
export function compIndice(c) { const [a, m] = c.split('-').map(Number); return a * 12 + m - 1; }
export function compDe(i) { return `${String(Math.floor(i / 12)).padStart(4, '0')}-${String((i % 12) + 1).padStart(2, '0')}`; }
export const compMais = (c, n) => compDe(compIndice(c) + n);
export const compDif = (a, b) => compIndice(a) - compIndice(b);
export const compTexto = (c) => `${c.slice(5)}/${c.slice(0, 4)}`;
export function compFaixa(de, ate) { const r = []; for (let i = compIndice(de); i <= compIndice(ate); i++) r.push(compDe(i)); return r; }

const MESES = { jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12 };
export function lerComp(t) {
  const s = String(t ?? '').trim().toLowerCase();
  let m, a, mes;
  if ((m = s.match(/^(\d{4})-(\d{1,2})(-\d{1,2}.*)?$/))) [a, mes] = [m[1], m[2]];
  else if ((m = s.match(/^\d{1,2}\/(\d{1,2})\/(\d{4})$/))) [a, mes] = [m[2], m[1]];
  else if ((m = s.match(/^(\d{1,2})[/-](\d{4})$/))) [a, mes] = [m[2], m[1]];
  else if ((m = s.match(/^([a-zç]{3})[a-zç]*\.?[/ -](\d{2}|\d{4})$/)) && MESES[m[1]]) [a, mes] = [m[2].length === 2 ? `20${m[2]}` : m[2], MESES[m[1]]];
  else return null;
  const c = `${a}-${String(Number(mes)).padStart(2, '0')}`;
  return compValida(c) ? c : null;
}

// ---------- dinheiro ----------
// Aceita 1.234,56 · 1234,56 · 1234.56 · 1234.5600000000001 · R$ 5.300 (ponto com três casas = milhar)
export function lerDinheiro(t) {
  if (typeof t === 'number') return Number.isFinite(t) && t >= 0 ? Math.round(t * 100) : null;
  let s = String(t ?? '').replace(/R\$|\s|\u00a0/g, '');
  if (s === '' || s === '-') return null;
  if (!/^[\d.,]+$/.test(s)) return NaN;
  if (s.includes(',')) { s = s.replace(/\./g, ''); if ((s.match(/,/g) || []).length > 1) return NaN; s = s.replace(',', '.'); }
  else if ((s.match(/\./g) || []).length > 1 || /^\d{1,3}\.\d{3}$/.test(s)) s = s.replace(/\./g, '');
  const [i, d = ''] = s.split('.');
  if (!/^\d*$/.test(i) || !/^\d*$/.test(d) || (i === '' && d === '')) return NaN;
  const v = Number(BigInt(i || '0') * 100n + BigInt((d + '00').slice(0, 2))) + (Number(d[2] || 0) >= 5 ? 1 : 0);
  return Number.isSafeInteger(v) && v <= 1e13 ? v : NaN;
}
export const dinheiro = (c) => (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// "12.82" -> 1282n (centésimos de por cento)
const pc = (s) => { const [i, d = ''] = String(s).split('.'); return B(i) * 100n + B((d + '00').slice(0, 2)); };
// divisão arredondando meio para cima (só valores positivos)
const divArred = (n, d) => (2n * n + d) / (2n * d);
const divTeto = (n, d) => (n + d - 1n) / d;

export function vigente(lista, c) {
  return lista.find((v) => v.de <= c && (!v.ate || c <= v.ate)) || null;
}

// ---------- janela de 12 meses ----------
export function janela(empresa, c, tabelas) {
  const regra = vigente(tabelas.janelas, c);
  if (!regra) return null;
  const nMes = compDif(c, empresa.inicio) + 1; // 1 = mês de abertura
  const base = { regra: regra.regra, fonte: regra.fonte, nMes };
  if (regra.regra === 'ate2026') {
    if (nMes === 1) return { ...base, tipo: 'primeiro', meses: [c], fator: 12, divisor: 1 };
    if (nMes <= 12) return { ...base, tipo: 'media', meses: compFaixa(empresa.inicio, compMais(c, -1)), fator: 12, divisor: nMes - 1 };
    return { ...base, tipo: 'normal', meses: compFaixa(compMais(c, -12), compMais(c, -1)), fator: 1, divisor: 1 };
  }
  if (nMes <= 2) return { ...base, tipo: 'fixo', meses: [], fator: 1, divisor: 1 };
  if (nMes <= 13) return { ...base, tipo: 'media', meses: compFaixa(empresa.inicio, compMais(c, -2)), fator: 12, divisor: nMes - 2 };
  return { ...base, tipo: 'normal', meses: compFaixa(compMais(c, -13), compMais(c, -2)), fator: 1, divisor: 1 };
}

export const CAMPOS = ['receita', 'issRetido', 'exportacao', 'proLabore', 'salarios', 'cppFora', 'fgts', 'cppDas', 'folhaTotal'];

const acharFaixa = (faixas, rbt) => { const i = faixas.findIndex((f) => rbt <= B(f.ate)); return i < 0 ? faixas.length - 1 : i; };

// alíquota efetiva como fração {n, d}
function efetiva(faixa, rbt) {
  const n = rbt * pc(faixa.aliquota) - B(faixa.deduzir) * E4;
  return { n: n > 0n ? n : 0n, d: rbt * E4 };
}
const numero = (f) => Number((f.n * 10n ** 18n) / f.d) / 1e18;

// Percentual efetivo de cada tributo, já com o teto de 5% do ISS. Frações com o mesmo denominador.
function repartir(tab, anexo, iFaixa, rbt, fixo) {
  const t = tab[anexo], nomes = tab.tributos, iIss = nomes.indexOf('ISS'), iIbs = nomes.indexOf('IBS');
  const faixa = t.faixas[iFaixa];
  const ef = fixo ? { n: pc(faixa.aliquota), d: E4 } : efetiva(faixa, rbt);
  const partes = faixa.partilha.map((p) => ({ n: ef.n * pc(p), d: ef.d * E4 }));
  let teto = false;
  const limitar = (efBase, pIss) => efBase.n * pIss * 100n > 5n * efBase.d * E4;
  if (limitar(ef, pc(faixa.partilha[iIss]))) {
    teto = true;
    const sobra = { n: ef.n * 100n - 5n * ef.d, d: ef.d * 100n };
    const coef = t.sobraDoIss;
    const outros = faixa.partilha.reduce((s, p, i) => (i === iIss ? s : s + pc(p)), 0n);
    nomes.forEach((_, i) => {
      if (i === iIss) partes[i] = { n: 5n, d: 100n };
      else partes[i] = coef ? { n: sobra.n * pc(coef[i]), d: sobra.d * E4 } : { n: sobra.n * pc(faixa.partilha[i]), d: sobra.d * outros };
    });
  }
  // Acima de R$ 3,6 milhões: ISS e IBS pela 5ª faixa (Resolução CGSN 140/2018, art. 21)
  if (!fixo && iFaixa === 5) {
    const f5 = t.faixas[4], ef5 = efetiva(f5, rbt);
    const iss = { n: ef5.n * pc(f5.partilha[iIss]), d: ef5.d * E4 };
    partes[iIss] = iss.n * 100n > 5n * iss.d ? { n: 5n, d: 100n } : iss;
    if (iIbs >= 0) partes[iIbs] = { n: ef5.n * pc(f5.partilha[iIbs]), d: ef5.d * E4 };
  }
  return { ef, partes, teto, faixa, iFaixa };
}

const FORA_NA_EXPORTACAO = new Set(['ISS', 'Cofins', 'PIS/Pasep', 'CBS', 'IBS']);

// ---------- apuração ----------
export function criarApurador(empresa, tabelas) {
  const cache = new Map();
  const lanc = empresa.lancamentos || {};
  const val = (l, k) => (l && Number.isSafeInteger(l[k]) ? l[k] : 0);
  const noSimples = (c) => c >= empresa.inicio && (!empresa.saidaMei || c >= empresa.saidaMei);

  function cppDas(c) {
    const l = lanc[c];
    if (l && l.cppDas != null) return { valor: l.cppDas, origem: 'digitada' };
    const ant = compMais(c, -1);
    if (!noSimples(ant)) return { valor: 0, origem: ant >= empresa.inicio ? 'mei' : 'nenhuma' };
    const a = apurar(ant);
    if (!a || a.erro || a.semLancamento || a.faltam.length) return { valor: 0, origem: 'desconhecida' };
    return { valor: a.cpp, origem: 'calculada' };
  }

  function mes(c) {
    const l = lanc[c];
    if (!l) return { comp: c, existe: false, receita: 0, exportacao: 0, folha: 0, cpp: { valor: 0, origem: 'nenhuma' } };
    const receita = val(l, 'receita'), exportacao = val(l, 'exportacao');
    if (l.folhaTotal != null) return { comp: c, existe: true, receita, exportacao, folha: l.folhaTotal, cpp: { valor: 0, origem: 'total' }, previsto: !!l.previsto };
    const cpp = cppDas(c);
    return { comp: c, existe: true, receita, exportacao, cpp, previsto: !!l.previsto,
      folha: val(l, 'proLabore') + val(l, 'salarios') + val(l, 'cppFora') + val(l, 'fgts') + cpp.valor };
  }

  function apurar(c) {
    if (cache.has(c)) return cache.get(c);
    const r = calcular(c);
    cache.set(c, r);
    return r;
  }

  function calcular(c) {
    if (c < empresa.inicio) return { comp: c, erro: 'Antes da abertura da empresa.' };
    if (!noSimples(c)) return { comp: c, mei: true, mes: mes(c) };
    const j = janela(empresa, c, tabelas), tab = vigente(tabelas.anexos, c);
    if (!j || !tab) return { comp: c, erro: `Sem tabela para ${compTexto(c)}. Carregue tabelas mais novas em Tabelas e regras.` };
    const atual = lanc[c];
    const linhas = j.meses.map(mes);
    const faltam = linhas.filter((l) => !l.existe).map((l) => l.comp);
    const cppDesconhecida = linhas.filter((l) => l.existe && l.cpp.origem === 'desconhecida').map((l) => l.comp);
    const soma = (k) => linhas.reduce((s, l) => s + B(l[k]), 0n);
    const anualizar = (v) => divArred(v * B(j.fator), B(j.divisor));
    const sInt = soma('receita'), sExt = soma('exportacao'), sFolha = soma('folha'), sRec = sInt + sExt;
    const rbtInt = anualizar(sInt), rbtExt = anualizar(sExt), rbt = anualizar(sRec), fs = anualizar(sFolha);

    // Fator R: a decisão usa os totais exatos, sem anualizar (o fator 12/n se cancela)
    let fator;
    if (j.tipo === 'fixo') fator = { centesimos: 28, exato: 0.28, motivo: 'fixo' };
    else if (sFolha === 0n) fator = { centesimos: 1, exato: 0.01, motivo: sRec === 0n ? 'tudoZero' : 'folhaZero' };
    else if (sRec === 0n) fator = { centesimos: 28, exato: 0.28, motivo: 'receitaZero' };
    else fator = { centesimos: Number((sFolha * 100n) / sRec), exato: Number((sFolha * 10n ** 18n) / sRec) / 1e18, motivo: 'divisao' };
    const minimo = tabelas.limites.fatorRMinimo;
    const anexo = fator.centesimos >= minimo ? 'III' : 'V';

    const receita = B(val(atual, 'receita')), exportacao = B(val(atual, 'exportacao'));
    const retida = B(Math.min(val(atual, 'issRetido'), val(atual, 'receita')));
    const calcularNo = (an) => {
      const fixo = j.tipo === 'fixo', t = tab[an];
      const um = (v) => (v > 0n ? v : 100n); // receita acumulada zero vale R$ 1,00 (art. 21, parágrafo único)
      const rI = repartir(tab, an, fixo ? 0 : acharFaixa(t.faixas, um(rbtInt)), um(rbtInt), fixo);
      const rE = exportacao > 0n ? repartir(tab, an, fixo ? 0 : acharFaixa(t.faixas, um(rbtExt)), um(rbtExt), fixo) : null;
      const parcelas = [];
      const parcela = (nome, valor, rep, fora) => {
        if (valor <= 0n) return;
        const v = rep.partes.map((p, i) => (fora(tab.tributos[i]) ? 0n : divArred(valor * p.n, p.d)));
        parcelas.push({ nome, receita: Number(valor), valores: v.map(Number) });
      };
      parcela('Mercado interno', receita - retida, rI, () => false);
      parcela('Mercado interno com ISS retido pelo cliente', retida, rI, (n) => n === 'ISS');
      if (rE) parcela('Exportação de serviços', exportacao, rE, (n) => FORA_NA_EXPORTACAO.has(n));
      const tributos = tab.tributos.map((nome, i) => ({ nome, partilha: Number(pc(rI.faixa.partilha[i])) / 100, efetivo: Number((rI.partes[i].n * 10n ** 18n) / rI.partes[i].d) / 1e18,
        valor: parcelas.reduce((s, p) => s + p.valores[i], 0) }));
      const das = tributos.reduce((s, x) => s + x.valor, 0);
      const totalSemPartir = Number((receita * rI.ef.n * 10n ** 10n) / rI.ef.d) / 1e10; // centavos com frações
      return { anexo: an, faixa: rI.iFaixa + 1, aliquota: Number(pc(rI.faixa.aliquota)) / 100, deduzir: rI.faixa.deduzir, efetiva: numero(rI.ef), efetivaExportacao: rE ? numero(rE.ef) : null,
        tetoIss: rI.teto, tributos, parcelas, das, totalSemPartir };
    };
    const usado = calcularNo(anexo), outro = calcularNo(anexo === 'III' ? 'V' : 'III');
    const cpp = usado.tributos.find((t) => t.nome === 'CPP').valor;

    // Quanto falta ou sobra para 28%, na soma real da janela
    const folhaMin = divTeto(sRec * B(minimo), 100n);
    const folgaFolha = Number(sFolha - folhaMin);
    const folgaReceita = Number((sFolha * 100n) / B(minimo) - sRec);
    const ano = c.slice(0, 4);
    const noAno = Object.keys(lanc).filter((k) => k.startsWith(ano) && k <= c).reduce((s, k) => s + val(lanc[k], 'receita'), 0);
    const r = { comp: c, janela: j, linhas, faltam, cppDesconhecida, semLancamento: !atual, previsto: !!atual?.previsto,
      somaReceita: Number(sRec), somaFolha: Number(sFolha), rbt12: Number(rbt), rbt12Interno: Number(rbtInt), rbt12Externo: Number(rbtExt), fs12: Number(fs),
      fator, anexo, ...usado, outro, cpp, folgaFolha, folgaReceita, receita: Number(receita), exportacao: Number(exportacao), issRetido: Number(retida), receitaNoAno: noAno, fonteTabela: tab.fonte };
    r.avisos = avisos(empresa, tabelas, r);
    return r;
  }
  return { apurar, mes, noSimples };
}

function avisos(empresa, tabelas, r) {
  const a = [], add = (nivel, texto) => a.push({ nivel, texto });
  // 01/2026, 02/2026, 03/2026 vira 01/2026 a 03/2026
  const lista = (m) => { const g = []; for (const c of m) { const u = g.at(-1); if (u && compDif(c, u[1]) === 1) u[1] = c; else g.push([c, c]); } return g.map(([a, b]) => (a === b ? compTexto(a) : compDif(b, a) === 1 ? `${compTexto(a)}, ${compTexto(b)}` : `${compTexto(a)} a ${compTexto(b)}`)).join(', '); };
  if (r.semLancamento) add('info', `Ainda não há lançamento em ${compTexto(r.comp)}: o Fator R já vale, o DAS aparece quando a receita entrar.`);
  if (r.faltam.length) add('erro', `Falta lançar ${lista(r.faltam)}. Enquanto isso esses meses contam como zero e o resultado pode sair errado. Se não houve movimento, lance zero.`);
  if (r.cppDesconhecida.length && !r.faltam.length) add('aviso', `A CPP do DAS pago em ${lista(r.cppDesconhecida)} não pôde ser calculada, por falta de meses mais antigos, e contou como zero. Digite o valor que está no extrato do DAS: ele aumenta o Fator R.`);
  if (r.fator.motivo === 'folhaZero') add('aviso', 'Sem folha nos meses da conta, o Fator R é fixo em 0,01 e vale o Anexo V.');
  if (r.fator.motivo === 'divisao') {
    const p = r.fator.exato * 100;
    if (r.anexo === 'III' && p < 29.5) add('aviso', `Fator R com pouca folga: sobram R$ ${dinheiro(r.folgaFolha)} de folha acima dos 28%.`);
    if (r.anexo === 'V' && p >= 26) add('aviso', `Faltaram R$ ${dinheiro(-r.folgaFolha)} de folha na soma dos meses para chegar aos 28%.`);
  }
  const L = tabelas.limites;
  if (r.rbt12 > L.limiteAnual || r.receitaNoAno > L.limiteAnual) add('erro', 'Receita acima de R$ 4,8 milhões: a empresa pode ser excluída do Simples. Não use este DAS sem conferir.');
  else if (r.rbt12 > L.sublimite || r.receitaNoAno > L.sublimite) add('erro', 'Receita acima de R$ 3,6 milhões: ISS e IBS podem ter de ser pagos fora do DAS. Este programa não trata essa situação por completo; confira no PGDAS-D.');
  if (empresa.saidaMei === '2027-01' && r.comp >= '2027-01' && r.comp <= '2028-01') add('aviso', 'Empresa que saiu do MEI em 2026: confira no PGDAS-D, em Receitas Anteriores à Opção, se a receita e a folha de 12/2025 a 12/2026 estão certas. O prazo era 20/12/2026 para os meses até novembro e é 20/01/2027 para dezembro.');
  if (r.comp >= '2027-01' && r.janela.tipo !== 'fixo') add('info', `Regra de 2027: ${compTexto(compMais(r.comp, -1))} ainda não entra nesta conta. O que for pago nele só pesa a partir de ${compTexto(compMais(r.comp, 1))}.`);
  return a;
}

// ---------- pró-labore: INSS e IR do sócio ----------
export function custoSocio(bruto, c, tabelas, { dependentes = 0, outraBaseInss = 0 } = {}) {
  const ti = vigente(tabelas.inss, c) || tabelas.inss.at(-1), tr = vigente(tabelas.irrf, c) || tabelas.irrf.at(-1);
  const provisorio = ti.conferencia === 'provisorio' || tr.conferencia === 'provisorio' || !vigente(tabelas.inss, c) || !vigente(tabelas.irrf, c);
  const base = Math.min(bruto, Math.max(0, ti.teto - outraBaseInss));
  const inss = Number(divArred(B(base) * pc(ti.aliquota), E4));
  const tabela = (b) => { const f = tr.faixas.find((x) => x.ate == null || b <= x.ate); return Math.max(0, Number(divArred(B(b) * pc(f.aliquota), E4)) - f.deduzir); };
  const legal = tabela(Math.max(0, bruto - inss - dependentes * tr.dependente)), simples = tabela(Math.max(0, bruto - tr.simplificado));
  const antes = Math.min(legal, simples);
  const rd = tr.reducao;
  let reducao = 0;
  if (bruto <= rd.isentoAte) reducao = rd.maxima;
  else if (bruto <= rd.ate) { const [, d] = rd.fator.split('.'); reducao = Math.max(0, rd.fixo - Number(divArred(B(bruto) * B(d), 10n ** B(d.length)))); }
  const irrf = Math.max(0, antes - reducao);
  return { bruto, inss, irrf, liquido: bruto - inss - irrf, provisorio };
}
export function custoSocios(total, c, tabelas, e) {
  const n = Math.max(1, e.socios || 1), cada = Math.floor(total / n), resto = total - cada * n;
  let inss = 0, irrf = 0, prov = false;
  for (let i = 0; i < n; i++) { const k = custoSocio(cada + (i < resto ? 1 : 0), c, tabelas, { dependentes: e.dependentes || 0, outraBaseInss: e.outraBaseInss || 0 }); inss += k.inss; irrf += k.irrf; prov ||= k.provisorio; }
  return { inss, irrf, provisorio: prov };
}

// ---------- previsão e simulador ----------
export function ultimoLancamento(e) { return Object.keys(e.lancamentos || {}).sort().at(-1) || null; }

// Completa os meses sem lançamento de "de" até "ate" com as premissas. Mês já lançado nunca é trocado.
export function comPrevisao(e, premissas, de, ate) {
  const lancamentos = { ...e.lancamentos };
  let receita = premissas.receita || 0;
  for (const c of compFaixa(de, ate)) {
    if (!lancamentos[c] && c >= e.inicio) {
      lancamentos[c] = { receita: Math.round(receita), proLabore: premissas.proLabore || 0, salarios: premissas.salarios || 0, fgts: premissas.fgts || 0, previsto: true };
    }
    receita *= 1 + (premissas.crescimento || 0) / 100;
  }
  return { ...e, lancamentos };
}

export function simular(e, tabelas, premissas, de, meses) {
  const ate = compMais(de, meses - 1), x = comPrevisao(e, premissas, de, ate), ap = criarApurador(x, tabelas);
  let das = 0, inss = 0, irrf = 0, proLabore = 0, provisorio = false; const linhas = [];
  for (const c of compFaixa(de, ate)) {
    const a = ap.apurar(c), pl = x.lancamentos[c]?.proLabore || 0;
    if (!a.das && a.das !== 0) { linhas.push({ comp: c, ...a }); continue; }
    const k = custoSocios(pl, c, tabelas, e);
    das += a.das; inss += k.inss; irrf += k.irrf; proLabore += pl; provisorio ||= k.provisorio;
    linhas.push({ comp: c, fator: a.fator, anexo: a.anexo, efetiva: a.efetiva, receita: a.receita + a.exportacao, das: a.das, proLabore: pl, inss: k.inss, irrf: k.irrf, previsto: a.previsto, total: a.das + k.inss + k.irrf, faltam: a.faltam });
  }
  return { premissas, linhas, das, inss, irrf, proLabore, total: das + inss + irrf, provisorio, mesesNoIII: linhas.filter((l) => l.anexo === 'III').length,
    primeiroIII: linhas.find((l) => l.anexo === 'III')?.comp || null };
}

// Menor pró-labore mensal que leva a competência alvo ao Anexo III (a folha só cresce com ele: busca binária)
export function proLaborePara28(e, tabelas, premissas, de, alvo) {
  const serve = (pl) => criarApurador(comPrevisao(e, { ...premissas, proLabore: pl }, de, alvo), tabelas).apurar(alvo).anexo === 'III';
  if (serve(0)) return 0;
  let lo = 0, hi = 100000;
  while (!serve(hi)) { hi *= 2; if (hi > 1e10) return null; }
  while (hi - lo > 1) { const m = Math.floor((lo + hi) / 2); if (serve(m)) hi = m; else lo = m; }
  return hi;
}

// Testa vários pró-labores fixos e devolve o de menor imposto total no período
export function melhorProLabore(e, tabelas, premissas, de, meses, piso) {
  const media = premissas.receita || 0, testados = new Map();
  const custo = (pl) => { if (!testados.has(pl)) testados.set(pl, simular(e, tabelas, { ...premissas, proLabore: pl }, de, meses)); return testados.get(pl); };
  const candidatos = new Set([piso]);
  const topo = Math.max(piso * 2, Math.round(media * 0.6));
  for (let i = 1; i <= 24; i++) candidatos.add(Math.round((piso + ((topo - piso) * i) / 24) / 1000) * 1000);
  // os pontos em que algum mês do período vira Anexo III são os únicos em que o imposto pode cair
  for (const c of compFaixa(de, compMais(de, meses - 1))) { const p = proLaborePara28(e, tabelas, premissas, de, c); if (p != null) candidatos.add(Math.max(piso, Math.ceil(p / 100) * 100)); }
  let melhor = null;
  for (const pl of [...candidatos].filter((p) => p >= piso).sort((a, b) => a - b)) { const s = custo(pl); if (!melhor || s.total < melhor.total) melhor = s; }
  return { melhor, piso: custo(piso), testados: testados.size };
}

// ---------- documento, importação e exportação ----------
export const documentoVazio = () => ({ formato: 'calculadora-fator-r', versao: 1, empresas: [] });

export function validarDocumento(d) {
  if (!d || d.formato !== 'calculadora-fator-r' || !Array.isArray(d.empresas)) throw new Error('Este arquivo não é uma cópia desta calculadora.');
  if (d.versao > 1) throw new Error('Esta cópia foi feita por uma versão mais nova do programa.');
  const ids = new Set();
  for (const e of d.empresas) {
    if (!e || typeof e.id !== 'string' || !e.id || ids.has(e.id) || typeof e.nome !== 'string') throw new Error('Há uma empresa sem identificação ou repetida no arquivo.');
    ids.add(e.id);
    if (!compValida(e.inicio)) throw new Error(`A empresa ${e.nome} está sem a data de abertura.`);
    if (e.saidaMei != null && !compValida(e.saidaMei)) throw new Error(`A data de saída do MEI de ${e.nome} não é válida.`);
    if (!e.lancamentos || typeof e.lancamentos !== 'object') throw new Error(`A empresa ${e.nome} está sem lançamentos no arquivo.`);
    for (const [c, l] of Object.entries(e.lancamentos)) {
      if (!compValida(c) || !l || typeof l !== 'object') throw new Error(`Há um mês inválido em ${e.nome}.`);
      for (const k of CAMPOS) if (l[k] != null && (!Number.isSafeInteger(l[k]) || l[k] < 0)) throw new Error(`Há um valor inválido em ${e.nome}, ${compTexto(c)}.`);
    }
  }
  return d;
}

const soDigitos = (s) => String(s || '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();
// Junta outra cópia a esta. Mesma empresa (código ou CNPJ) e mesmo mês: vale o do arquivo. Repetir não duplica.
export function juntar(atual, novo) {
  validarDocumento(novo);
  const r = structuredClone(atual); let empresas = 0, meses = 0;
  for (const e of novo.empresas) {
    const cnpj = soDigitos(e.cnpj);
    const alvo = r.empresas.find((x) => x.id === e.id) || (cnpj && r.empresas.find((x) => soDigitos(x.cnpj) === cnpj));
    if (!alvo) { r.empresas.push(structuredClone(e)); empresas++; meses += Object.keys(e.lancamentos).length; continue; }
    const { lancamentos, id, ...cad } = e;
    Object.assign(alvo, structuredClone(cad));
    for (const [c, l] of Object.entries(lancamentos)) { if (JSON.stringify(alvo.lancamentos[c]) !== JSON.stringify(l)) meses++; alvo.lancamentos[c] = structuredClone(l); }
  }
  return { documento: r, empresas, meses };
}

const COLUNAS = [
  ['competencia', 'Competência'], ['receita', 'Receita'], ['issRetido', 'Receita com ISS retido'], ['exportacao', 'Exportação'], ['proLabore', 'Pró-labore'],
  ['salarios', 'Salários'], ['cppFora', 'CPP fora do DAS'], ['fgts', 'FGTS'], ['cppDas', 'CPP do DAS'], ['folhaTotal', 'Folha total'], ['obs', 'Observação'],
];
export function exportarCsv(e) {
  const q = (s) => { const t = /^[=+\-@\t]/.test(s) ? `'${s}` : s; return /[;"\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const linhas = Object.keys(e.lancamentos).sort().map((c) => COLUNAS.map(([k]) => {
    if (k === 'competencia') return compTexto(c);
    const v = e.lancamentos[c][k];
    return k === 'obs' ? q(v || '') : v == null ? '' : (v / 100).toFixed(2).replace('.', ',');
  }).join(';'));
  return '\ufeff' + [COLUNAS.map((c) => c[1]).join(';'), ...linhas].join('\r\n') + '\r\n';
}

const norma = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const APELIDOS = [
  ['competencia', /^(competencia|mes|periodo|data)$/], ['issRetido', /iss/], ['exportacao', /export|externo/], ['receita', /receita|faturamento/], ['proLabore', /pro ?labore/],
  ['cppFora', /cpp fora|patronal/], ['cppDas', /cpp/], ['fgts', /fgts/], ['folhaTotal', /folha/], ['salarios', /salario|autonom/], ['obs', /observa|obs/],
];
function dividirLinhas(texto) {
  const sep = texto.includes('\t') ? '\t' : texto.includes(';') ? ';' : ',';
  const linhas = []; let campo = '', linha = [], aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i];
    if (aspas) { if (ch === '"') { if (texto[i + 1] === '"') { campo += '"'; i++; } else aspas = false; } else campo += ch; }
    else if (ch === '"' && campo === '') aspas = true;
    else if (ch === sep) { linha.push(campo); campo = ''; }
    else if (ch === '\n') { linha.push(campo); linhas.push(linha); linha = []; campo = ''; }
    else if (ch !== '\r') campo += ch;
  }
  linha.push(campo); linhas.push(linha);
  return linhas;
}
// Lê CSV ou um trecho copiado do Excel que tenha uma linha de títulos
export function importarCsv(texto) {
  const linhas = dividirLinhas(String(texto).replace(/^\ufeff/, '')), erros = [], lancamentos = {};
  const iT = linhas.findIndex((l) => l.some((c) => /^(competencia|mes|periodo)$/.test(norma(c))));
  if (iT < 0) return { lancamentos, erros: ['Não achei a linha de títulos. Ela precisa ter uma coluna chamada Competência.'] };
  const mapa = linhas[iT].map((t) => { const n = norma(t); return n ? APELIDOS.find(([, re]) => re.test(n))?.[0] || null : null; });
  mapa.forEach((k, i) => { if (k && mapa.indexOf(k) !== i) mapa[i] = null; });
  linhas.slice(iT + 1).forEach((l, n) => {
    const c = lerComp(l[mapa.indexOf('competencia')]);
    if (!c) return;
    const r = {};
    mapa.forEach((k, i) => {
      if (!k || k === 'competencia') return;
      if (k === 'obs') { if (l[i]?.trim()) r.obs = l[i].replace(/^'(?=[=+\-@])/, '').trim().slice(0, 300); return; }
      const v = lerDinheiro(l[i]);
      if (Number.isNaN(v)) erros.push(`${compTexto(c)}: não entendi o valor "${String(l[i]).slice(0, 20)}".`);
      else if (v != null) r[k] = v;
    });
    if (lancamentos[c]) erros.push(`${compTexto(c)} aparece duas vezes; valeu a última linha.`);
    lancamentos[c] = r;
  });
  return { lancamentos, erros };
}

export function validarTabelas(t) {
  const ok = t?.formato === 'calculadora-fator-r/tabelas' && /^\d{4}-\d{2}-\d{2}$/.test(t.versao) && t.limites && [t.janelas, t.anexos, t.salarioMinimo, t.inss, t.irrf, t.regras].every(Array.isArray);
  if (!ok) throw new Error('Este arquivo não é uma tabela desta calculadora.');
  for (const v of [...t.janelas, ...t.anexos, ...t.salarioMinimo, ...t.inss, ...t.irrf]) if (!compValida(v.de) || (v.ate && !compValida(v.ate))) throw new Error('Há uma vigência inválida na tabela.');
  for (const v of t.anexos) for (const an of ['III', 'V']) {
    if (v[an]?.faixas?.length !== 6) throw new Error(`O Anexo ${an} precisa ter seis faixas.`);
    v[an].faixas.forEach((f, i) => { const s = f.partilha.reduce((x, p) => x + pc(p), 0n); if (f.partilha.length !== v.tributos.length || s !== E4) throw new Error(`A partilha da faixa ${i + 1} do Anexo ${an} não soma 100%.`); });
  }
  return t;
}
