import * as M from './motor.js';

const $ = (id) => document.getElementById(id);
// Monta elementos sem passar texto por HTML: nome de empresa nunca vira código.
function h(tag, props, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v; else if (k === 'style') e.style.cssText = v; else if (k === 'value') e.value = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...filhos.flat(9).filter((f) => f != null && f !== false).map((f) => (f instanceof Node ? f : String(f))));
  return e;
}
const NS = 'http://www.w3.org/2000/svg';
function s(tag, props, ...filhos) { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(props || {})) if (v != null) e.setAttribute(k, v); e.append(...filhos.flat().filter((f) => f != null)); return e; }

const rs = (c) => `R$ ${M.dinheiro(c)}`;
const corta = (x, n) => { const p = 10 ** n; return Math.floor(x * p + 1e-9) / p; };
// Corta em vez de arredondar: 27,999% nunca aparece como 28%
const pct = (x, n = 2) => `${corta(x * 100, n).toLocaleString('pt-BR', { minimumFractionDigits: n, maximumFractionDigits: n })}%`;
const pctA = (x, n = 2) => `${(x * 100).toLocaleString('pt-BR', { minimumFractionDigits: n, maximumFractionDigits: n })}%`;
const txt = M.compTexto;
const hojeComp = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

let doc = M.documentoVazio(), revisao = 0, T, TEmbutida, info = {}, tela = { nome: 'painel' }, aba = 'resultado', comp = hojeComp();
let vivo = null, salvando = false, sujo = false, copiaForcada = false, parado = false;
const atual = () => doc.empresas.find((e) => e.id === tela.id);

// ---------- conversa com o programa ----------
async function api(caminho, op = {}) {
  const r = await fetch(`/api/${caminho}`, { ...op, headers: { 'X-Pedido': 'calculadora', ...(op.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.erro || 'O programa não respondeu.'); e.codigo = r.status; throw e; }
  return j;
}
async function salvar(comCopia = false) {
  sujo = true; copiaForcada ||= comCopia;
  if (salvando) return;
  salvando = true;
  try {
    while (sujo) {
      sujo = false; const forcar = copiaForcada; copiaForcada = false;
      const r = await api('dados', { method: 'PUT', body: JSON.stringify(doc), headers: { 'X-Revisao': String(revisao), 'X-Copia': forcar ? 'sim' : 'nao' } });
      revisao = r.revisao; estadoSalvo(`Salvo às ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`);
    }
  } catch (e) {
    sujo = true; estadoSalvo('Não salvo');
    if (e.codigo === 409) perguntar('Os dados mudaram em outra janela', 'Para não apagar o que foi feito lá, a última alteração desta janela não foi salva. Recarregue para ver os dados atuais.', 'Recarregar', () => { sujo = false; location.reload(); }, null);
    else if (!parado) perguntar('Não consegui salvar', `${e.message} Sua última alteração ainda está na tela.`, 'Tentar de novo', () => salvar(), null);
  } finally { salvando = false; }
}
const estadoSalvo = (t) => { const e = $('salvo'); if (e) e.textContent = t; };
let relogioRecado; function recado(t) { const r = $('recado'); r.textContent = t; r.classList.add('v'); clearTimeout(relogioRecado); relogioRecado = setTimeout(() => r.classList.remove('v'), 4500); }
window.addEventListener('beforeunload', (e) => { if (sujo || salvando) e.preventDefault(); });

function dialogo(titulo, corpo, botoes) {
  const d = h('dialog', { 'aria-label': titulo }, h('h2', null, titulo), corpo, h('div', { class: 'botoes' }, botoes.map((b) => h('button', { class: `b ${b.classe || ''}`, type: 'button', onclick: async () => { if ((await b.acao?.()) !== false) d.close(); } }, b.texto))));
  d.addEventListener('close', () => d.remove()); document.body.append(d); d.showModal(); return d;
}
function perguntar(titulo, texto, sim, acao, nao = 'Cancelar', classe = 'p') {
  return dialogo(titulo, h('p', null, texto), [nao && { texto: nao }, { texto: sim, classe, acao }].filter(Boolean));
}
function baixar(nome, conteudo, tipo) {
  const u = URL.createObjectURL(new Blob([conteudo], { type: tipo })); h('a', { href: u, download: nome }).click(); setTimeout(() => URL.revokeObjectURL(u), 10000);
}
const nomeArquivo = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'empresa';

// ---------- peças ----------
function campoDinheiro(valor, aoMudar, props = {}) {
  const i = h('input', { inputmode: 'decimal', autocomplete: 'off', ...props, value: valor == null ? '' : M.dinheiro(valor) });
  i.addEventListener('focus', () => i.select());
  i.addEventListener('change', () => {
    const v = M.lerDinheiro(i.value);
    if (Number.isNaN(v)) { i.setAttribute('aria-invalid', 'true'); recado('Não entendi esse valor. Exemplo: 1.234,56'); return; }
    i.removeAttribute('aria-invalid'); i.value = v == null ? '' : M.dinheiro(v); aoMudar(v);
  });
  return i;
}
const campo = (rotulo, entrada, ajuda) => h('label', null, rotulo, entrada, ajuda && h('small', null, ajuda));
const selo = (a) => (a.mei ? h('span', { class: 'selo mei' }, 'MEI') : a.anexo ? h('span', { class: `selo ${a.anexo}` }, a.anexo === 'III' ? '✓' : '▲', ` Anexo ${a.anexo}`) : '');
function listaAvisos(av) {
  if (!av?.length) return null;
  const nome = { erro: ['!', 'erro'], aviso: ['▲', 'aviso-n'], info: ['i', 'info'] };
  return h('div', { class: 'avisos' }, ['erro', 'aviso', 'info'].flatMap((n) => av.filter((a) => a.nivel === n)).map((a) => h('div', { class: `aviso ${nome[a.nivel][1]}` }, h('b', { 'aria-hidden': 'true' }, nome[a.nivel][0]), h('span', null, a.texto))));
}
function seletorMes(valor, aoMudar, props = {}) {
  const i = h('input', { type: 'text', style: 'width:104px;text-align:center', value: txt(valor), 'aria-label': 'Mês', ...props });
  i.addEventListener('change', () => { const c = M.lerComp(i.value); if (!c) { i.setAttribute('aria-invalid', 'true'); recado('Escreva o mês assim: 01/2027'); return; } aoMudar(c); });
  return i;
}
function navegarMes() {
  const ir = (c) => { comp = c; desenhar(); };
  return h('div', { class: 'botoes' }, h('button', { class: 'b', 'aria-label': 'Mês anterior', onclick: () => ir(M.compMais(comp, -1)) }, '‹'), seletorMes(comp, ir, { 'aria-label': 'Mês da apuração', id: 'mes' }), h('button', { class: 'b', 'aria-label': 'Mês seguinte', onclick: () => ir(M.compMais(comp, 1)) }, '›'));
}
const fatorTexto = (a) => (a.fator ? pct(a.fator.exato) : '');

// ---------- telas ----------
function lateral() {
  const item = (texto, ativo, ir) => h('button', { 'aria-current': ativo ? 'page' : null, onclick: ir }, texto);
  const l = $('lateral'), salvo = $('salvo')?.textContent || 'Os dados ficam só neste computador';
  l.replaceChildren(...[h('div', { class: 'titulo' }, h('img', { src: 'favicon.ico', alt: '' }), 'Calculadora de Fator\u00a0R'),
    item('Todas as empresas', tela.nome === 'painel', () => ir({ nome: 'painel' })),
    h('div', { class: 'rotulo' }, 'Empresas'),
    doc.empresas.map((e) => item(e.nome, tela.nome === 'empresa' && tela.id === e.id, () => ir({ nome: 'empresa', id: e.id }))),
    item('+ Nova empresa', tela.nome === 'nova', () => ir({ nome: 'nova' })),
    h('div', { class: 'fim' }, item('Tabelas e regras', tela.nome === 'regras', () => ir({ nome: 'regras' })), item('Cópias e arquivos', tela.nome === 'copias', () => ir({ nome: 'copias' })),
      item('Fechar o programa', false, sairDoPrograma), h('div', { class: 'salvo', id: 'salvo' }, salvo))].flat());
}
function ir(t) { tela = t; if (t.aba) aba = t.aba; desenhar(); $('tela').focus(); window.scrollTo(0, 0); }
function desenhar() {
  lateral();
  const telas = { painel: telaPainel, empresa: telaEmpresa, nova: () => telaCadastro(null), regras: telaRegras, copias: telaCopias };
  if (tela.nome === 'empresa' && !atual()) tela = { nome: 'painel' };
  $('tela').replaceChildren(...[telas[tela.nome]()].flat(9).filter(Boolean));
}

function telaPainel() {
  if (!doc.empresas.length) return h('div', { class: 'vazio' }, h('h1', null, 'Saiba todo mês se a empresa fica no Anexo III ou no V'), h('p', null, 'Lance a receita e a folha de cada mês. O programa soma os 12 meses certos, mostra o Fator R, o DAS tributo por tributo e quanto de pró-labore compensa pagar.'),
    h('div', { class: 'botoes' }, h('button', { class: 'b p', onclick: () => ir({ nome: 'nova' }) }, 'Cadastrar a primeira empresa'), h('button', { class: 'b', onclick: criarExemplo }, 'Ver com uma empresa de exemplo'), h('button', { class: 'b', onclick: () => ir({ nome: 'copias' }) }, 'Abrir uma cópia')));
  const linhas = doc.empresas.map((e) => ({ e, a: M.criarApurador(e, T).apurar(comp) }));
  const vale = linhas.filter((x) => x.a.das != null && !x.a.semLancamento);
  return [h('div', { class: 'topo' }, h('div', null, h('h1', null, 'Todas as empresas'), h('small', null, `Apuração de ${txt(comp)}`)), navegarMes()),
    h('div', { class: 'cartao rola' }, h('table', null, h('thead', null, h('tr', null, ['Empresa', 'Receita do mês', 'Fator R', 'Anexo', 'Alíquota efetiva', 'DAS', 'Situação'].map((t, i) => h('th', { class: i === 3 || i === 6 ? 'e' : null }, t)))),
      h('tbody', null, linhas.map(({ e, a }) => h('tr', { class: 'clica', onclick: () => ir({ nome: 'empresa', id: e.id, aba: 'resultado' }) },
        h('td', { class: 'texto' }, h('a', { href: '#', onclick: (ev) => ev.preventDefault() }, e.nome)), h('td', null, a.receita != null ? M.dinheiro(a.receita + a.exportacao) : ''), h('td', null, fatorTexto(a)), h('td', { class: 'e' }, selo(a)), h('td', null, a.efetiva != null ? pctA(a.efetiva) : ''), h('td', null, a.das != null && !a.semLancamento ? M.dinheiro(a.das) : ''),
        h('td', { class: 'e texto' }, a.erro || (a.mei ? 'Ainda no MEI' : a.faltam.length ? `Faltam ${a.faltam.length} ${a.faltam.length === 1 ? 'mês' : 'meses'} de lançamento` : a.semLancamento ? 'Sem lançamento neste mês' : a.avisos.some((v) => v.nivel !== 'info') ? 'Ver avisos' : 'Em ordem'))))),
      vale.length > 1 && h('tfoot', null, h('tr', null, h('td', null, 'Total'), h('td', null, M.dinheiro(vale.reduce((t, x) => t + x.a.receita + x.a.exportacao, 0))), h('td'), h('td'), h('td'), h('td', null, M.dinheiro(vale.reduce((t, x) => t + x.a.das, 0))), h('td')))))];
}

const ABAS = [['resultado', 'Resultado do mês'], ['lancamentos', 'Lançamentos'], ['previsao', 'Previsão'], ['prolabore', 'Pró-labore'], ['relatorio', 'Relatório'], ['cadastro', 'Cadastro']];
function telaEmpresa() {
  const e = atual();
  const corpo = { resultado: abaResultado, lancamentos: abaLancamentos, previsao: abaPrevisao, prolabore: abaProLabore, relatorio: abaRelatorio, cadastro: telaCadastro }[aba](e);
  return [h('div', { class: 'topo' }, h('div', null, h('h1', null, e.nome), h('small', null, [e.cnpj, `aberta em ${txt(e.inicio)}`, e.saidaMei && `fora do MEI desde ${txt(e.saidaMei)}`].filter(Boolean).join(' · '))), ['resultado', 'relatorio'].includes(aba) && navegarMes()),
    h('div', { class: 'abas', role: 'tablist' }, ABAS.map(([k, t]) => h('button', { role: 'tab', 'aria-selected': String(aba === k), onclick: () => { aba = k; desenhar(); } }, t))), corpo];
}

function semResultado(a) {
  if (a.erro) return h('div', { class: 'cartao' }, h('h2', null, 'Sem conta para este mês'), h('p', null, a.erro));
  if (a.mei) return h('div', { class: 'cartao' }, h('h2', null, `Em ${txt(a.comp)} a empresa ainda era MEI`), h('p', null, 'O MEI paga valor fixo, sem Fator R. A receita deste mês continua contando: ela entra na soma dos 12 meses depois da saída.'));
  if (a.linhas.length && a.faltam.length === a.linhas.length) return h('div', { class: 'cartao' }, h('h2', null, `Faltam os lançamentos para apurar ${txt(a.comp)}`), h('p', null, `A conta soma ${txt(a.linhas[0].comp)} a ${txt(a.linhas.at(-1).comp)}, e nenhum desses meses foi lançado ainda. Se não houve movimento, lance zero.`), h('button', { class: 'b p', onclick: () => { aba = 'lancamentos'; desenhar(); } }, 'Ir para os lançamentos'));
  return null;
}

function abaResultado(e) {
  const a = M.criarApurador(e, T).apurar(comp), sem = semResultado(a);
  if (sem) return sem;
  const maxEscala = Math.max(0.5, Math.ceil(a.fator.exato * 10) / 10), pos = (x) => `${Math.min(100, (x / maxEscala) * 100)}%`;
  const dif = a.outro.das - a.das, iss = a.tributos.find((t) => t.nome === 'ISS');
  return [listaAvisos(a.avisos),
    h('div', { class: 'cartao' }, h('div', { class: 'heroi' }, h('span', { class: 'grande' }, fatorTexto(a)), selo(a), h('span', { class: 'leve' }, `Fator R de ${txt(comp)}. No PGDAS-D aparece ${(a.fator.centesimos / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}.`)),
      h('div', { class: 'medidor', role: 'img', 'aria-label': `Fator R de ${fatorTexto(a)}; o mínimo para o Anexo III é 28%` }, h('i', { style: `width:${pos(a.fator.exato)}` }), h('u', { style: `left:${pos(0.28)}` }), h('em', { style: `left:${pos(0.28)}` }, 'mínimo de 28%')),
      h('div', { class: 'numeros' }, h('div', null, h('span', null, 'DAS do mês'), h('b', null, rs(a.das)), !a.semLancamento && h('small', null, dif === 0 ? '' : dif > 0 ? `No Anexo ${a.outro.anexo} seria ${rs(a.outro.das)}` : `No Anexo ${a.outro.anexo} seria ${rs(a.outro.das)}, ${rs(-dif)} a menos`)),
        h('div', null, h('span', null, 'Alíquota efetiva'), h('b', null, pctA(a.efetiva, 4)), h('small', null, `${a.faixa}ª faixa, nominal de ${pctA(a.aliquota / 100)}`)),
        h('div', null, h('span', null, 'Alíquota do ISS'), h('b', null, pctA(iss.efetivo, 4)), h('small', null, a.tetoIss ? 'No teto de 5%' : `${pctA(iss.partilha / 100)} da alíquota efetiva`)),
        h('div', null, h('span', null, a.anexo === 'III' ? 'Folga acima dos 28%' : 'Folha que faltou'), h('b', null, a.fator.motivo === 'fixo' ? 'Não se aplica' : rs(Math.abs(a.folgaFolha))), h('small', null, a.fator.motivo === 'fixo' ? 'Empresa nos dois primeiros meses' : a.anexo === 'III' ? `ou ${rs(Math.max(0, a.folgaReceita))} a mais de receita na soma` : 'na soma dos meses da conta')))),
    h('div', { class: 'duas' }, h('div', { class: 'cartao' }, h('h2', null, 'DAS por tributo'), tabelaTributos(a)), h('div', { class: 'cartao' }, h('h2', null, 'Como a conta foi feita'), memoria(a))),
    h('div', { class: 'cartao' }, h('h2', null, 'Meses que entraram na soma'), tabelaJanela(a))];
}
function tabelaTributos(a) {
  return h('div', { class: 'rola' }, h('table', null, h('thead', null, h('tr', null, ['Tributo', 'Partilha', 'Alíquota', 'Valor'].map((t) => h('th', null, t)))), h('tbody', null, a.tributos.map((t) => h('tr', null, h('td', null, t.nome), h('td', null, pctA(t.partilha / 100)), h('td', null, pctA(t.efetivo, 4)), h('td', null, M.dinheiro(t.valor))))),
    h('tfoot', null, h('tr', null, h('td', null, 'DAS'), h('td'), h('td', null, pctA(a.efetiva, 4)), h('td', null, M.dinheiro(a.das))))),
    a.parcelas.length > 1 && h('small', null, a.parcelas.map((p) => `${p.nome}: receita de ${rs(p.receita)}, DAS de ${rs(p.valores.reduce((x, y) => x + y, 0))}`).join('. ') + '.'));
}
function memoria(a) {
  const j = a.janela, D = M.dinheiro, bloco = (t, c, f) => h('div', null, h('dt', null, t), h('dd', null, c, f && h('small', null, f)));
  const meses = a.linhas.length ? `${txt(a.linhas[0].comp)} a ${txt(a.linhas.at(-1).comp)}` : '';
  const soma = { fixo: 'Dois primeiros meses de atividade: 1ª faixa e Fator R 0,28, sem soma.', primeiro: `Mês de abertura: receita do próprio mês x 12 = ${D(a.rbt12)}`, media: `Média de ${meses} x 12: ${D(a.somaReceita)} ÷ ${j.divisor} x 12 = ${D(a.rbt12)}`, normal: `Soma de ${meses} = ${D(a.rbt12)}` }[j.tipo];
  const fr = { fixo: 'Fixo em 0,28 nos dois primeiros meses', folhaZero: 'Folha zero: fixo em 0,01', tudoZero: 'Folha e receita zero: fixo em 0,01', receitaZero: 'Receita zero com folha: fixo em 0,28', divisao: `${D(a.somaFolha)} ÷ ${D(a.somaReceita)} = ${corta(a.fator.exato, 6).toLocaleString('pt-BR', { minimumFractionDigits: 6 })}` }[a.fator.motivo];
  return h('dl', { class: 'conta' }, bloco('1. Receita dos 12 meses', soma, j.fonte), bloco('2. Fator R', fr, `${a.anexo === 'III' ? 'Chegou a 0,28' : 'Ficou abaixo de 0,28'}, então vale o Anexo ${a.anexo}. LC 123/2006, art. 18, §§ 5º-J e 5º-M`),
    bloco('3. Alíquota efetiva', j.tipo === 'fixo' ? `${pctA(a.aliquota / 100)}, a da 1ª faixa` : a.rbt12Externo && a.receita === 0 ? `${pctA(a.efetivaExportacao ?? a.efetiva, 6)}` : `(${D(a.rbt12Interno || 100)} x ${pctA(a.aliquota / 100)} - ${D(a.deduzir)}) ÷ ${D(a.rbt12Interno || 100)} = ${pctA(a.efetiva, 6)}`, a.fonteTabela),
    a.efetivaExportacao != null && bloco('Alíquota da exportação', pctA(a.efetivaExportacao, 6), 'Exportação usa a própria receita acumulada e sai sem ISS, CBS, IBS, PIS e Cofins.'),
    bloco('4. DAS', `${D(a.receita + a.exportacao)} de receita, tributo por tributo, cada um arredondado no centavo = ${D(a.das)}`, Math.abs(a.das - a.totalSemPartir) >= 0.5 && Math.abs(a.das - a.totalSemPartir) < 6 && !a.exportacao && !a.issRetido ? `Multiplicando direto daria ${(a.totalSemPartir / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}. O PGDAS-D soma os tributos já arredondados.` : null));
}
function tabelaJanela(a) {
  if (!a.linhas.length) return h('p', null, 'Nos dois primeiros meses de atividade nenhum mês é somado.');
  const orig = { calculada: 'calculada', digitada: 'digitada', desconhecida: 'falta', total: 'na folha total', mei: 'MEI, não há', nenhuma: 'não há' };
  return h('div', { class: 'rola' }, h('table', null, h('thead', null, h('tr', null, h('th', null, 'Mês'), h('th', null, 'Receita'), h('th', null, 'Folha com encargos'), h('th', null, 'CPP do DAS incluída'), h('th', { class: 'e' }, 'Origem da CPP'))),
    h('tbody', null, a.linhas.map((l) => (l.existe ? h('tr', { class: l.previsto ? 'previsto' : null }, h('td', null, txt(l.comp), l.previsto && ' (previsto)'), h('td', null, M.dinheiro(l.receita + l.exportacao)), h('td', null, M.dinheiro(l.folha)), h('td', null, l.cpp.valor ? M.dinheiro(l.cpp.valor) : ''), h('td', { class: 'e' }, orig[l.cpp.origem])) : h('tr', { class: 'falta' }, h('td', null, txt(l.comp)), h('td', { colspan: 4, class: 'e' }, 'Sem lançamento, contou como zero'))))),
    h('tfoot', null, h('tr', null, h('td', null, 'Soma'), h('td', null, M.dinheiro(a.somaReceita)), h('td', null, M.dinheiro(a.somaFolha)), h('td'), h('td')))));
}

const COLUNAS = [['receita', 'Receita', 'Notas emitidas no mês, sem a exportação'], ['issRetido', 'Com ISS retido', 'Parte da receita em que o cliente reteve o ISS'], ['exportacao', 'Exportação', 'Serviço para fora do Brasil'], ['proLabore', 'Pró-labore', 'Valor bruto pago no mês'], ['salarios', 'Salários e autônomos', 'Bruto pago no mês, com férias e 13º'], ['fgts', 'FGTS', 'Recolhido no mês'], ['cppFora', 'CPP fora do DAS', 'Contribuição patronal paga fora do DAS, se houver'], ['cppDas', 'CPP do DAS', 'Em branco, o programa calcula pelo DAS do mês anterior'], ['folhaTotal', 'Folha total', 'Preencha só se já tiver a folha pronta, com todos os encargos']];
let inicioGrade = null, todasColunas = false;
function abaLancamentos(e) {
  const RARAS = ['issRetido', 'exportacao', 'cppFora'], usa = (k) => Object.values(e.lancamentos).some((l) => l[k] != null);
  const GRADE = COLUNAS.filter(([k]) => todasColunas || !RARAS.includes(k) || usa(k));
  const ult = M.ultimoLancamento(e), fim = [ult || comp, hojeComp()].sort().at(-1);
  const padrao = [e.inicio, M.compMais(fim, -14)].sort().at(-1), de = inicioGrade?.id === e.id ? [inicioGrade.de, e.inicio].sort().at(-1) : padrao;
  const meses = M.compFaixa(de, fim < de ? de : fim), ap = M.criarApurador(e, T), corpo = h('tbody');
  const mudar = (c, k, v) => {
    const l = { ...(e.lancamentos[c] || {}) }; delete l.previsto;
    if (v == null) delete l[k]; else l[k] = v;
    if (k === 'issRetido' && v > (l.receita || 0)) recado('A parte com ISS retido é maior que a receita do mês. Vai valer até o valor da receita.');
    if (Object.keys(l).length) e.lancamentos[c] = l; else delete e.lancamentos[c];
  };
  const refazer = (foco) => { const y = window.scrollY, x = corpo.closest('.rola')?.scrollLeft || 0; desenhar(); window.scrollTo(0, y); const r = document.querySelector('.grade')?.closest('.rola'); if (r) r.scrollLeft = x; if (foco) document.querySelector(`[data-cel="${foco}"]`)?.focus(); };
  const celula = (c, k, i, j) => {
    const l = e.lancamentos[c] || {}, m = ap.mes(c), total = l.folhaTotal != null && ['proLabore', 'salarios', 'fgts', 'cppFora', 'cppDas'].includes(k);
    const dica = k === 'cppDas' && !total && l.cppDas == null && m.existe ? (m.cpp.origem === 'calculada' ? M.dinheiro(m.cpp.valor) : m.cpp.origem === 'desconhecida' ? 'falta' : '') : k === 'folhaTotal' && l.folhaTotal == null && m.existe ? M.dinheiro(m.folha) : '';
    const inp = campoDinheiro(l[k], (v) => { mudar(c, k, v); salvar(); setTimeout(() => refazer(document.activeElement?.dataset?.cel), 0); }, { 'data-cel': `${i}-${j}`, 'aria-label': `${GRADE[j][1]} de ${txt(c)}`, disabled: total, placeholder: dica });
    inp.addEventListener('keydown', (ev) => { const d = { ArrowDown: 1, Enter: 1, ArrowUp: -1 }[ev.key]; if (d) { ev.preventDefault(); document.querySelector(`[data-cel="${i + d}-${j}"]`)?.focus(); } });
    inp.addEventListener('paste', (ev) => {
      const t = ev.clipboardData.getData('text'); if (!/[\t\n]/.test(t.trim())) return;
      ev.preventDefault(); let n = 0, ruins = 0;
      t.replace(/\r/g, '').replace(/\n$/, '').split('\n').forEach((lin, a) => lin.split('\t').forEach((val, b) => { const cc = meses[i + a], kk = GRADE[j + b]?.[0]; if (!cc || !kk) return; const v = M.lerDinheiro(val); if (Number.isNaN(v)) ruins++; else if (v != null) { mudar(cc, kk, v); n++; } }));
      salvar(true); refazer(`${i}-${j}`); recado(`${n} valores colados${ruins ? `, ${ruins} não entendidos` : ''}.`);
    });
    return h('td', null, inp);
  };
  meses.forEach((c, i) => {
    const l = e.lancamentos[c], a = ap.apurar(c);
    corpo.append(h('tr', null, h('td', null, txt(c)), GRADE.map(([k], j) => celula(c, k, i, j)), a.faltam?.length ? h('td', { class: 'lido e leve', colspan: 3, title: `Falta lançar ${a.faltam.length} dos 12 meses que entram nesta conta` }, `faltam ${a.faltam.length} meses antes`) : [h('td', { class: 'lido' }, a.fator && fatorTexto(a)), h('td', { class: 'lido e' }, a.mei ? 'MEI' : a.anexo && h('span', { class: `selo ${a.anexo}` }, a.anexo)), h('td', { class: 'lido' }, a.das != null && l ? M.dinheiro(a.das) : '')],
      h('td', null, l ? h('button', { class: 'b x', title: `Apagar ${txt(c)}`, 'aria-label': `Apagar ${txt(c)}`, onclick: () => perguntar(`Apagar o lançamento de ${txt(c)}?`, 'Os valores deste mês somem da conta. Uma cópia dos dados de agora fica guardada em Cópias e arquivos.', 'Apagar', () => { delete e.lancamentos[c]; salvar(true); desenhar(); }, 'Cancelar', 'perigo') }, '×')
        : h('button', { class: 'b x', title: 'Repetir o mês anterior', 'aria-label': `Repetir em ${txt(c)} os valores do mês anterior`, onclick: () => { const p = e.lancamentos[M.compMais(c, -1)]; if (!p) { recado('O mês anterior também está vazio.'); return; } const { cppDas, obs, previsto, ...resto } = p; e.lancamentos[c] = { ...resto }; salvar(); refazer(); } }, '↧'))));
  });
  const vazios = M.compFaixa(de, ult || de).filter((c) => !e.lancamentos[c]);
  return [h('div', { class: 'cartao' }, h('p', null, 'Lance a folha no mês em que ela foi paga e só o que foi informado no eSocial. Dá para colar um bloco copiado do Excel: clique na primeira célula e cole.'),
    h('div', { class: 'botoes' }, h('button', { class: 'b', onclick: () => { inicioGrade = { id: e.id, de: M.compMais(de, -12) }; desenhar(); } }, 'Mostrar mais 12 meses antes'), GRADE.length < COLUNAS.length && h('button', { class: 'b', onclick: () => { todasColunas = true; desenhar(); } }, 'Mostrar ISS retido, exportação e CPP fora do DAS'), h('button', { class: 'b', onclick: () => dialogoImportar(e) }, 'Importar de planilha'), h('button', { class: 'b', onclick: () => baixar(`${nomeArquivo(e.nome)}-lancamentos.csv`, M.exportarCsv(e), 'text/csv;charset=utf-8') }, 'Exportar para Excel'),
      vazios.length > 0 && ult && h('button', { class: 'b', onclick: () => { vazios.forEach((c) => { e.lancamentos[c] = { receita: 0 }; }); salvar(true); desenhar(); recado(`${vazios.length} meses vazios agora valem zero.`); } }, `Lançar zero nos ${vazios.length} meses vazios`))),
    h('div', { class: 'cartao rola' }, h('table', { class: 'grade' }, h('thead', null, h('tr', null, h('th', null, 'Mês'), GRADE.map(([, t, d]) => h('th', { title: d }, t)), h('th', null, 'Fator R'), h('th', { class: 'e' }, 'Anexo'), h('th', null, 'DAS'), h('th'))), corpo)),
    h('details', { class: 'cartao' }, h('summary', null, 'O que vai em cada coluna'), h('dl', { class: 'conta', style: 'margin-top:12px' }, COLUNAS.map(([, t, d]) => h('div', null, h('dt', null, t), h('dd', null, `${d}.`)))))];
}

function dialogoImportar(e) {
  const area = h('textarea', { placeholder: 'Competência\tReceita\tPró-labore\n12/2026\t5000,00\t1621,00', 'aria-label': 'Conteúdo da planilha' }), arq = h('input', { type: 'file', accept: '.csv,.txt,text/csv', 'aria-label': 'Arquivo CSV' });
  arq.addEventListener('change', async () => { const f = arq.files[0]; if (!f) return; const b = await f.arrayBuffer(); try { area.value = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { area.value = new TextDecoder('windows-1252').decode(b); } });
  dialogo('Importar de planilha', h('div', null, h('p', null, 'Escolha um arquivo CSV ou cole as linhas copiadas do Excel, com os títulos. Precisa ter uma coluna Competência; as outras podem ser Receita ou Faturamento, Folha, Pró-labore, Salários e FGTS.'), h('p', null, arq), area), [{ texto: 'Cancelar' }, { texto: 'Conferir', classe: 'p', acao: () => {
    const r = M.importarCsv(area.value), cs = Object.keys(r.lancamentos).sort(), fora = cs.filter((c) => c < e.inicio);
    if (!cs.length) { recado(r.erros[0] || 'Não achei nenhum mês nesse conteúdo.'); return false; }
    const troca = cs.filter((c) => e.lancamentos[c]);
    dialogo(`${cs.length} meses encontrados`, h('div', null, h('p', null, `De ${txt(cs[0])} a ${txt(cs.at(-1))}. ${troca.length ? `${troca.length} já têm lançamento e serão trocados pelos do arquivo.` : 'Nenhum mês já lançado será trocado.'}`), fora.length > 0 && h('p', null, `${fora.length} são de antes da abertura (${txt(e.inicio)}) e não entram na conta.`), r.erros.length > 0 && h('div', { class: 'aviso erro' }, h('b', null, '!'), h('span', null, r.erros.slice(0, 6).join(' ')))),
      [{ texto: 'Cancelar' }, { texto: 'Importar', classe: 'p', acao: () => { for (const c of cs) e.lancamentos[c] = r.lancamentos[c]; salvar(true); desenhar(); recado(`${cs.length} meses importados.`); } }]);
  } }]);
}

function premissasDe(e) {
  const cs = Object.keys(e.lancamentos).sort().slice(-3), med = (k) => (cs.length ? Math.round(cs.reduce((t, c) => t + (e.lancamentos[c][k] || 0), 0) / cs.length) : 0);
  const mes = M.compMais(M.ultimoLancamento(e) || M.compMais(hojeComp(), -1), 1);
  const p = { receita: med('receita'), crescimento: 0, proLabore: med('proLabore'), salarios: med('salarios'), fgts: med('fgts'), meses: 12, de: mes < e.inicio ? e.inicio : mes }, g = e.premissas || {};
  for (const k of ['receita', 'proLabore', 'salarios', 'fgts']) if (Number.isSafeInteger(g[k]) && g[k] >= 0) p[k] = g[k];
  if (g.crescimento >= -50 && g.crescimento <= 50) p.crescimento = Number(g.crescimento);
  if ([12, 18, 24].includes(g.meses)) p.meses = g.meses;
  return p;
}
function inicioPrevisao(e, p) { const prox = M.compMais(M.ultimoLancamento(e) || M.compMais(e.inicio, -1), 1); return [p.de || prox, prox, e.saidaMei || '0000-01'].sort().at(-1); }
function formPremissas(e, p, comProLabore) {
  const por = (k) => (v) => { e.premissas = { ...p, [k]: v ?? 0 }; salvar(); desenhar(); };
  const cres = h('input', { inputmode: 'decimal', value: String(p.crescimento).replace('.', ',') });
  cres.addEventListener('change', () => { const v = Number(cres.value.replace(',', '.')); if (!(v >= -50 && v <= 50)) { recado('Use um valor entre -50 e 50.'); return; } por('crescimento')(v); });
  const mes = h('select', { onchange: (ev) => por('meses')(Number(ev.target.value)) }, [12, 18, 24].map((n) => h('option', { value: n, selected: p.meses === n }, `${n} meses`)));
  return h('div', { class: 'campos' }, campo('Receita por mês', campoDinheiro(p.receita, por('receita'))), campo('Crescimento por mês, em %', cres), comProLabore && campo('Pró-labore por mês', campoDinheiro(p.proLabore, por('proLabore')), 'Total dos sócios'), campo('Salários por mês', campoDinheiro(p.salarios, por('salarios'))), campo('FGTS por mês', campoDinheiro(p.fgts, por('fgts'))), campo('Período', mes, `a partir de ${txt(inicioPrevisao(e, p))}`));
}

function abaPrevisao(e) {
  const p = premissasDe(e), de = inicioPrevisao(e, p), ate = M.compMais(de, p.meses - 1), x = M.comPrevisao(e, p, de, ate), ap = M.criarApurador(x, T);
  const passado = [M.compMais(de, -6), e.saidaMei || e.inicio].sort().at(-1), linhas = M.compFaixa(passado, ate).map((c) => ap.apurar(c)).filter((a) => a.fator && (a.comp >= de || !a.faltam.length));
  const vira = linhas.filter((a, i) => i && a.anexo !== linhas[i - 1].anexo && a.comp >= de);
  return [h('div', { class: 'cartao' }, h('h2', null, 'Se os próximos meses forem assim'), formPremissas(e, p, true), h('p', null, vira.length ? `${vira.map((a) => `Em ${txt(a.comp)} a empresa passa para o Anexo ${a.anexo}`).join('. ')}.` : linhas.length ? `A empresa fica no Anexo ${linhas.at(-1).anexo} até ${txt(ate)}.` : 'Sem meses para mostrar.')),
    linhas.length > 1 && h('div', { class: 'cartao' }, h('h2', null, 'Fator R mês a mês'), grafico(linhas, de)),
    h('div', { class: 'cartao rola' }, h('table', null, h('thead', null, h('tr', null, h('th', null, 'Mês'), h('th', null, 'Receita'), h('th', null, 'Folha paga'), h('th', null, 'Fator R'), h('th', { class: 'e' }, 'Anexo'), h('th', null, 'Alíquota efetiva'), h('th', null, 'DAS'))), h('tbody', null, linhas.map((a) => h('tr', { class: a.comp >= de ? 'previsto' : null }, h('td', null, txt(a.comp)), h('td', null, M.dinheiro(a.receita + a.exportacao)), h('td', null, M.dinheiro(ap.mes(a.comp).folha)), h('td', null, fatorTexto(a)), h('td', { class: 'e' }, selo(a)), h('td', null, pctA(a.efetiva)), h('td', null, M.dinheiro(a.das)))))), h('small', null, 'Em itálico, o que é previsão. Mês já lançado nunca é trocado.'))];
}
function grafico(linhas, de) {
  const W = 900, H = 260, L = 46, D = 16, C = 18, B = 34, max = Math.max(0.4, Math.ceil(Math.max(...linhas.map((a) => a.fator.exato)) * 10) / 10);
  const x = (i) => L + (i * (W - L - D)) / Math.max(1, linhas.length - 1), y = (v) => C + (1 - v / max) * (H - C - B), dica = h('div', { class: 'dica', hidden: true }), corte = linhas.findIndex((a) => a.comp >= de);
  const d = (as, o) => as.map((a, i) => `${i ? 'L' : 'M'}${x(i + o).toFixed(1)} ${y(a.fator.exato).toFixed(1)}`).join('');
  const passo = Math.ceil(linhas.length / 12), marcas = []; for (let v = 0; v <= max + 1e-9; v += max > 0.8 ? 0.2 : 0.1) marcas.push(v);
  const reais = corte < 0 ? linhas : linhas.slice(0, corte + 1), prev = corte < 0 ? [] : linhas.slice(Math.max(0, corte - 1));
  const guia = s('line', { y1: C, y2: H - B, stroke: 'var(--tinta2)', 'stroke-width': 1, visibility: 'hidden' });
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Fator R de ${txt(linhas[0].comp)} a ${txt(linhas.at(-1).comp)}. Os valores estão na tabela abaixo.` },
    marcas.map((v) => [s('line', { x1: L, x2: W - D, y1: y(v), y2: y(v), stroke: 'var(--linha)' }), s('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, `${Math.round(v * 100)}%`)]).flat(),
    s('line', { x1: L, x2: W - D, y1: y(0.28), y2: y(0.28), stroke: 'var(--tinta)', 'stroke-width': 1.5 }), s('text', { x: W - D, y: y(0.28) + (linhas.at(-1).fator.exato >= 0.28 ? 16 : -6), 'text-anchor': 'end' }, 'mínimo de 28%'),
    linhas.map((a, i) => (i % passo ? null : s('text', { x: x(i), y: H - 10, 'text-anchor': i === 0 ? 'start' : i === linhas.length - 1 ? 'end' : 'middle' }, txt(a.comp)))).filter(Boolean), guia,
    corte !== 0 && s('path', { d: d(corte < 0 ? reais : reais.slice(0, -1), 0), fill: 'none', stroke: 'var(--serie)', 'stroke-width': 2, 'stroke-linejoin': 'round' }), prev.length ? s('path', { d: d(prev, Math.max(0, corte - 1)), fill: 'none', stroke: 'var(--serie)', 'stroke-width': 2, 'stroke-dasharray': '6 5', 'stroke-linejoin': 'round' }) : null,
    linhas.map((a, i) => s('circle', { cx: x(i), cy: y(a.fator.exato), r: 4, fill: a.comp >= de ? '#fff' : 'var(--serie)', stroke: 'var(--serie)', 'stroke-width': 2 })));
  const cx = h('div', { class: 'grafico' }, svg, dica);
  svg.addEventListener('pointermove', (ev) => { const r = svg.getBoundingClientRect(), px = ((ev.clientX - r.left) / r.width) * W, i = Math.max(0, Math.min(linhas.length - 1, Math.round(((px - L) / (W - L - D)) * (linhas.length - 1)))), a = linhas[i]; guia.setAttribute('x1', x(i)); guia.setAttribute('x2', x(i)); guia.setAttribute('visibility', 'visible'); dica.hidden = false; dica.replaceChildren(`${txt(a.comp)}${a.comp >= de ? ' (previsto)' : ''}`, h('br'), `Fator R ${fatorTexto(a)}, Anexo ${a.anexo}`, h('br'), `DAS ${rs(a.das)}`); dica.style.left = `${Math.max(90, Math.min(r.width - 90, (x(i) / W) * r.width))}px`; dica.style.top = `${Math.max(74, (y(a.fator.exato) / H) * r.height)}px`; });
  svg.addEventListener('pointerleave', () => { dica.hidden = true; guia.setAttribute('visibility', 'hidden'); });
  return cx;
}

function abaProLabore(e) {
  const p = premissasDe(e), de = inicioPrevisao(e, p), ate = M.compMais(de, p.meses - 1), sal = (M.vigente(T.salarioMinimo, de) || T.salarioMinimo.at(-1)).valor, piso = sal * Math.max(1, e.socios || 1);
  const topo = h('div', { class: 'cartao' }, h('h2', null, 'Quanto de pró-labore compensa pagar'), h('p', null, 'O pró-labore aumenta o Fator R e pode levar a empresa ao Anexo III, mas o sócio paga INSS e, acima de R$ 5.000, imposto de renda. Aqui os três são somados.'), formPremissas(e, p, true), h('small', null, `Sócios com pró-labore: ${e.socios || 1}. Para mudar isso, dependentes ou outra contribuição ao INSS, abra o Cadastro.`));
  if (!p.receita) return [topo, h('div', { class: 'cartao' }, h('p', null, 'Informe a receita esperada por mês para ver a comparação.'))];
  const lugar = h('div', null, h('p', null, 'Fazendo as contas…'));
  setTimeout(() => {
    if (!lugar.isConnected) return;
    const { melhor, piso: minimo } = M.melhorProLabore(e, T, p, de, p.meses, piso), meu = M.simular(e, T, p, de, p.meses);
    const casos = [['Só o salário mínimo', minimo], ['Menor imposto no período', melhor], ...(p.proLabore && ![minimo, melhor].some((k) => k.premissas.proLabore === p.proLabore) ? [['O valor que você digitou', meu]] : [])];
    const eco = minimo.total - melhor.total, pl = melhor.premissas.proLabore;
    const alvo = ate, para = M.proLaborePara28(e, T, p, de, alvo), prim = melhor.primeiroIII, prov = melhor.provisorio;
    lugar.replaceChildren(h('div', { class: 'cartao' }, h('h2', null, eco > 0 ? `Pagar ${rs(pl)} por mês economiza ${rs(eco)} em ${p.meses} meses` : `Neste período, subir o pró-labore não compensa`),
      h('p', null, eco > 0 ? (melhor.mesesNoIII === p.meses ? 'Com esse valor a empresa fica no Anexo III o período todo. A economia já desconta o INSS e o IR do sócio.' : prim ? `Com esse valor a empresa entra no Anexo III em ${txt(prim)}. A economia já desconta o INSS e o IR do sócio.` : 'A economia já desconta o INSS e o IR do sócio.') : `O INSS e o IR do sócio custariam mais que a diferença no DAS. ${para != null && para > piso ? `Para chegar a 28% em ${txt(alvo)} seriam ${rs(para)} por mês. ` : ''}Teste um período maior: o pró-labore demora a encher a soma dos 12 meses.`),
      h('div', { class: 'rola' }, h('table', null, h('thead', null, h('tr', null, ['Opção', 'Pró-labore por mês', 'DAS', 'INSS do sócio', 'IR do sócio', 'Imposto total', 'Meses no Anexo III'].map((t) => h('th', null, t)))), h('tbody', null, casos.map(([n, k]) => h('tr', { class: k === melhor ? 'total' : null }, h('td', null, n), h('td', null, M.dinheiro(k.premissas.proLabore)), h('td', null, M.dinheiro(k.das)), h('td', null, M.dinheiro(k.inss)), h('td', null, M.dinheiro(k.irrf)), h('td', null, M.dinheiro(k.total)), h('td', null, `${k.mesesNoIII} de ${p.meses}`)))))),
      h('small', null, `De ${txt(de)} a ${txt(ate)}. O pró-labore é do sócio: ele não é custo, só o imposto sobre ele. ${prov ? 'O teto do INSS ou a tabela do IR deste período ainda são os de 2026, até sair a publicação oficial. ' : ''}O IR do ajuste anual, com outras rendas, não entra aqui.`)),
      h('div', { class: 'cartao rola' }, h('h2', null, `Mês a mês com ${rs(pl)}`), h('table', null, h('thead', null, h('tr', null, ['Mês', 'Fator R', 'Anexo', 'DAS', 'INSS', 'IR', 'Total'].map((t, i) => h('th', { class: i === 2 ? 'e' : null }, t)))), h('tbody', null, melhor.linhas.filter((l) => l.fator).map((l) => h('tr', null, h('td', null, txt(l.comp)), h('td', null, fatorTexto(l)), h('td', { class: 'e' }, selo(l)), h('td', null, M.dinheiro(l.das)), h('td', null, M.dinheiro(l.inss)), h('td', null, M.dinheiro(l.irrf)), h('td', null, M.dinheiro(l.total))))))),
      h('div', { class: 'cartao' }, h('h2', null, 'Antes de decidir'), h('ul', { style: 'margin:0;padding-left:20px;max-width:80ch' }, h('li', null, 'O pró-labore só conta se for pago e informado no eSocial no mês.'), h('li', null, de >= '2026-12' ? 'Pela regra de 2027, o que é pago num mês só entra na conta dois meses depois.' : 'O que é pago num mês entra na conta do mês seguinte.'), h('li', null, 'A parte do INSS patronal que vai dentro do DAS também conta como folha. Por isso o pró-labore necessário fica um pouco abaixo de 28% da receita.'), h('li', null, 'A comparação usa o mesmo valor todo mês. Depois de chegar ao Anexo III, veja de novo se dá para baixar.'), h('li', null, 'Pró-labore abaixo do salário mínimo não garante o mês para a Previdência.'))));
  }, 20);
  return [topo, lugar];
}

function abaRelatorio(e) {
  const a = M.criarApurador(e, T).apurar(comp), sem = semResultado(a);
  if (sem) return sem;
  return [h('div', { class: 'botoes nao-imprime', style: 'margin-bottom:14px' }, h('button', { class: 'b p', onclick: () => window.print() }, 'Imprimir ou salvar em PDF')),
    h('article', { class: 'papel' }, h('h1', null, `Memória de cálculo do Simples Nacional, ${txt(comp)}`), h('p', null, [e.nome, e.cnpj].filter(Boolean).join(' · ')),
      h('table', null, h('tbody', null, [['Fator R', `${fatorTexto(a)} (no PGDAS-D, ${(a.fator.centesimos / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 })})`], ['Anexo e faixa', `Anexo ${a.anexo}, ${a.faixa}ª faixa`], ['Receita do mês', rs(a.receita + a.exportacao)], ['Receita dos 12 meses (RBT12)', rs(a.rbt12)], ['Folha dos 12 meses (FS12)', rs(a.fs12)], ['Alíquota efetiva', pctA(a.efetiva, 4)], ['Alíquota do ISS', pctA(a.tributos.find((t) => t.nome === 'ISS').efetivo, 4)], ['DAS calculado', rs(a.das)]].map(([k, v]) => h('tr', null, h('td', null, k), h('td', null, v))))),
      a.avisos.some((v) => v.nivel !== 'info') && [h('h2', null, 'Pontos de atenção'), h('ul', null, a.avisos.filter((v) => v.nivel !== 'info').map((v) => h('li', null, v.texto)))],
      h('h2', null, 'Como a conta foi feita'), memoria(a), h('h2', null, 'DAS por tributo'), tabelaTributos(a), h('section', null, h('h2', null, 'Meses que entraram na soma'), tabelaJanela(a)),
      h('p', { style: 'margin-top:20px' }, h('small', null, `Feito em ${new Date().toLocaleDateString('pt-BR')} com tabelas de ${T.versao.split('-').reverse().join('/')}. É uma conferência: a apuração oficial é a do PGDAS-D.`)))];
}

function telaCadastro(e) {
  const novo = !e, v = e || {}, erro = h('p', { role: 'alert', style: 'color:var(--ruim)' });
  const nome = h('input', { value: v.nome || '', maxlength: 120 }), cnpj = h('input', { value: v.cnpj || '', maxlength: 20 }), inicio = h('input', { value: v.inicio ? txt(v.inicio) : '', placeholder: '03/2024' }), mei = h('input', { value: v.saidaMei ? txt(v.saidaMei) : '', placeholder: 'em branco se nunca foi MEI' });
  const socios = h('input', { type: 'number', min: 1, max: 50, value: v.socios || 1 }), dep = h('input', { type: 'number', min: 0, max: 20, value: v.dependentes || 0 }); let outra = v.outraBaseInss || 0;
  const guardar = () => {
    const i = M.lerComp(inicio.value), s = mei.value.trim() ? M.lerComp(mei.value) : null; erro.textContent = '';
    if (!nome.value.trim()) erro.textContent = 'Escreva o nome da empresa.'; else if (!i) erro.textContent = 'Escreva o mês de abertura do CNPJ assim: 03/2024.'; else if (mei.value.trim() && !s) erro.textContent = 'Escreva o mês da saída do MEI assim: 01/2027.'; else if (s && s <= i) erro.textContent = 'A saída do MEI precisa ser depois da abertura.';
    if (erro.textContent) return;
    const d = { nome: nome.value.trim(), cnpj: cnpj.value.trim(), inicio: i, saidaMei: s, socios: Math.max(1, Math.min(50, Number(socios.value) || 1)), dependentes: Math.max(0, Math.min(20, Number(dep.value) || 0)), outraBaseInss: outra };
    if (novo) { const n = { id: crypto.randomUUID(), ...d, lancamentos: {} }; doc.empresas.push(n); salvar(); ir({ nome: 'empresa', id: n.id, aba: 'lancamentos' }); }
    else { Object.assign(e, d); salvar(); desenhar(); recado('Cadastro salvo.'); }
  };
  return [novo && h('div', { class: 'topo' }, h('h1', null, 'Nova empresa')), h('div', { class: 'cartao' }, h('div', { class: 'campos' }, campo('Nome', nome), campo('CNPJ', cnpj, 'Opcional'), campo('Mês de abertura do CNPJ', inicio, 'Define a regra de empresa nova'), campo('Fora do MEI desde', mei, 'Primeiro mês como ME')),
    h('h2', { style: 'margin-top:8px' }, 'Para o simulador de pró-labore'), h('div', { class: 'campos' }, campo('Sócios com pró-labore', socios, 'O valor é dividido igualmente'), campo('Dependentes de cada sócio no IR', dep), campo('Base de INSS em outro vínculo', campoDinheiro(outra || null, (x) => { outra = x || 0; }), 'Salário em outra empresa, se houver')), erro,
    h('div', { class: 'botoes' }, h('button', { class: 'b p', onclick: guardar }, novo ? 'Cadastrar' : 'Salvar cadastro'), !novo && h('button', { class: 'b perigo', onclick: () => perguntar(`Excluir ${e.nome}?`, 'Os lançamentos dela saem do programa. Uma cópia dos dados de agora fica guardada em Cópias e arquivos, e dá para voltar.', 'Excluir', () => { doc.empresas = doc.empresas.filter((k) => k !== e); salvar(true); ir({ nome: 'painel' }); }, 'Cancelar', 'perigo') }, 'Excluir empresa'))),
    h('p', { class: 'leve' }, 'Este programa serve para serviços sujeitos ao Fator R, como software, consultoria, engenharia e saúde. Comércio, indústria e serviços do Anexo IV não entram.')];
}

function criarExemplo() {
  const l = {}; M.compFaixa('2025-12', '2026-12').forEach((c, i) => { l[c] = { receita: 250000 + (i % 4) * 60000, proLabore: 0 }; });
  Object.assign(l, { '2027-01': { receita: 900000, proLabore: 260000 }, '2027-02': { receita: 960000, proLabore: 260000 }, '2027-03': { receita: 1010000, proLabore: 260000 }, '2027-04': { receita: 980000, proLabore: 260000 } });
  const e = { id: crypto.randomUUID(), nome: 'Empresa de exemplo', cnpj: '', inicio: '2024-03', saidaMei: '2027-01', socios: 1, dependentes: 0, outraBaseInss: 0, lancamentos: l };
  doc.empresas.push(e); salvar(); comp = '2027-04'; ir({ nome: 'empresa', id: e.id, aba: 'resultado' });
}

function telaRegras() {
  const L = T.conferenciaLegenda, conf = (x) => h('span', { class: `conf ${x}` }, x === 'provisorio' ? '▲ Provisório' : x === 'oficial' ? '✓ Fonte oficial' : 'Lido em cópia'), per = (v) => `${txt(v.de)} ${v.ate ? `a ${txt(v.ate)}` : 'em diante'}`;
  const linhas = [...T.janelas.map((v) => ['Soma dos 12 meses', per(v), v.texto, v]), ...T.anexos.map((v) => ['Anexos III e V', per(v), v.tributos.join(', '), v]), ...T.salarioMinimo.map((v) => ['Salário mínimo', per(v), rs(v.valor), v]), ...T.inss.map((v) => ['INSS do sócio', per(v), `${pctA(Number(v.aliquota) / 100)} até ${rs(v.teto)}`, v]), ...T.irrf.map((v) => ['IR na fonte', per(v), `Zero até ${rs(v.reducao.isentoAte)}; redução até ${rs(v.reducao.ate)}`, v])];
  const arq = h('input', { type: 'file', accept: '.json', hidden: true });
  arq.addEventListener('change', async () => { try { const t = M.validarTabelas(JSON.parse(await arq.files[0].text())); if (t.versao < T.versao) throw new Error('Essa tabela é mais antiga que a que está em uso.'); await api('tabelas', { method: 'PUT', body: JSON.stringify(t) }); T = t; desenhar(); recado('Tabelas novas em uso.'); } catch (e) { recado(e instanceof SyntaxError ? 'Este arquivo não é uma tabela desta calculadora.' : e.message); } });
  return [h('div', { class: 'topo' }, h('div', null, h('h1', null, 'Tabelas e regras'), h('small', null, `Tabelas de ${T.versao.split('-').reverse().join('/')}${T === TEmbutida ? '' : ', carregadas de arquivo'}`)), h('div', { class: 'botoes' }, h('button', { class: 'b', onclick: () => baixar(`tabelas-fator-r-${T.versao}.json`, JSON.stringify(T, null, 2), 'application/json') }, 'Baixar as tabelas'), h('button', { class: 'b', onclick: () => arq.click() }, 'Carregar tabelas novas'), T !== TEmbutida && h('button', { class: 'b', onclick: async () => { await api('tabelas', { method: 'PUT', body: '' }); T = TEmbutida; desenhar(); } }, 'Voltar às do programa'), arq)),
    h('div', { class: 'cartao rola' }, h('table', null, h('thead', null, h('tr', null, ['Item', 'Vale de', 'Conteúdo', 'Fonte', 'Conferência'].map((t) => h('th', { class: 'e' }, t)))), h('tbody', null, linhas.map(([n, p, c, v]) => h('tr', null, h('td', null, n), h('td', { class: 'e' }, p), h('td', { class: 'e texto' }, c), h('td', { class: 'e texto' }, v.fonte), h('td', { class: 'e' }, conf(v.conferencia)))))), h('p', { style: 'margin-top:12px' }, h('small', null, Object.entries(L).map(([k, t]) => `${{ oficial: 'Fonte oficial', reproducao: 'Lido em cópia', provisorio: 'Provisório' }[k]}: ${t[0].toLowerCase()}${t.slice(1)}.`).join(' ')))),
    T.anexos.map((v) => h('details', { class: 'cartao' }, h('summary', null, `Anexos III e V, ${per(v)}`), ['III', 'V'].map((an) => h('div', { class: 'rola', style: 'margin-top:14px' }, h('h3', null, `Anexo ${an}`), h('table', null, h('thead', null, h('tr', null, h('th', null, 'Receita em 12 meses até'), h('th', null, 'Alíquota'), h('th', null, 'Deduzir'), v.tributos.map((t) => h('th', null, t)))), h('tbody', null, v[an].faixas.map((f) => h('tr', null, h('td', null, M.dinheiro(f.ate)), h('td', null, `${f.aliquota.replace('.', ',')}%`), h('td', null, M.dinheiro(f.deduzir)), f.partilha.map((x) => h('td', null, `${x.replace('.', ',')}%`)))))))))),
    h('div', { class: 'cartao' }, h('h2', null, 'Regras que o programa segue'), h('dl', { class: 'conta' }, T.regras.map((r) => h('div', null, h('dt', null, r.titulo), h('dd', null, r.texto, h('small', null, `${r.fonte}. `, conf(r.conferencia))))))),
    h('p', { class: 'leve' }, 'O jeito de somar o DAS tributo a tributo e quatro recibos usados nos testes vieram do FatorSimples, de Leandro Tavares de Melo (licença MIT). ', h('button', { class: 'b x', onclick: async () => { const c = await (await fetch('/creditos.txt')).text(); dialogo('Créditos e licenças', h('textarea', { readonly: true, 'aria-label': 'Créditos e licenças' }, c), [{ texto: 'Fechar', classe: 'p' }]); } }, 'Ver créditos e licenças'))];
}

function telaCopias() {
  const lista = h('div', null, h('p', null, 'Procurando cópias…')), arq = h('input', { type: 'file', accept: '.json', hidden: true });
  api('copias').then((cs) => lista.replaceChildren(cs.length ? h('table', null, h('tbody', null, cs.map((c) => h('tr', null, h('td', null, c.quando ? new Date(c.quando).toLocaleString('pt-BR', { dateStyle: 'long', timeStyle: 'short' }) : c.nome), h('td', { class: 'e' }, c.empresas < 0 ? 'estragada' : `${c.empresas} ${c.empresas === 1 ? 'empresa' : 'empresas'}`), h('td', null, c.empresas >= 0 && h('button', { class: 'b', onclick: () => perguntar('Voltar a esta cópia?', 'Os dados de agora são trocados pelos da cópia. Antes, eles também são guardados aqui.', 'Voltar a esta cópia', async () => { await restaurar(c.nome); }) }, 'Voltar a esta')))))) : h('p', null, 'Ainda não há cópias. A primeira é feita no próximo dia em que você alterar alguma coisa.'))).catch((e) => lista.replaceChildren(h('p', null, e.message)));
  arq.addEventListener('change', async () => {
    const f = arq.files[0]; arq.value = ''; if (!f) return;
    try {
      const n = M.validarDocumento(JSON.parse(await f.text()));
      dialogo('O que fazer com esta cópia?', h('p', null, `Ela tem ${n.empresas.length} ${n.empresas.length === 1 ? 'empresa' : 'empresas'}. Juntar mantém o que já está aqui e, no mesmo mês da mesma empresa, vale o do arquivo. Trocar tudo deixa só o que está no arquivo.`), [{ texto: 'Cancelar' }, { texto: 'Trocar tudo', acao: () => { doc = { ...n }; salvar(true); ir({ nome: 'painel' }); recado('Dados trocados pelos do arquivo.'); } }, { texto: 'Juntar', classe: 'p', acao: () => { const r = M.juntar(doc, n); doc = r.documento; salvar(true); ir({ nome: 'painel' }); recado(r.empresas || r.meses ? `Entraram ${r.empresas} empresas novas e ${r.meses} meses novos ou alterados.` : 'Tudo o que está no arquivo já estava aqui.'); } }]);
    } catch (e) { recado(e instanceof SyntaxError ? 'Este arquivo não é uma cópia desta calculadora.' : e.message); }
  });
  return [h('div', { class: 'topo' }, h('h1', null, 'Cópias e arquivos')), h('div', { class: 'cartao' }, h('h2', null, 'Levar para outro computador'), h('p', null, 'Baixe uma cópia com todas as empresas e abra no outro computador. Guarde também uma fora deste, para o caso de ele quebrar.'), h('div', { class: 'botoes' }, h('button', { class: 'b p', onclick: () => baixar(`calculadora-fator-r-${new Date().toLocaleDateString('sv')}.json`, JSON.stringify({ ...doc, revisao: undefined }, null, 1), 'application/json') }, 'Baixar uma cópia'), h('button', { class: 'b', onclick: () => arq.click() }, 'Abrir uma cópia'), arq)),
    h('div', { class: 'cartao rola' }, h('h2', null, 'Cópias automáticas'), h('p', null, 'O programa guarda uma por dia de uso e outra antes de importar, excluir ou restaurar. Ficam as 60 mais novas.'), lista),
    h('div', { class: 'cartao' }, h('h2', null, 'Onde os dados ficam'), h('p', { style: 'overflow-wrap:anywhere' }, info.pasta || ''), h('p', { class: 'leve' }, 'Só neste computador. O programa não envia nada pela internet.'), h('button', { class: 'b', onclick: () => api('abrir-pasta', { method: 'POST' }).catch((e) => recado(e.message)) }, 'Abrir a pasta'))];
}
async function restaurar(nome) {
  try { await api('restaurar', { method: 'POST', body: JSON.stringify({ nome }) }); await carregar(); ir({ nome: 'painel' }); recado('Cópia restaurada.'); } catch (e) { recado(e.message); }
}

// ---------- começo e fim ----------
async function sairDoPrograma() { while (salvando) await new Promise((r) => setTimeout(r, 50)); if (sujo) { salvar(); return; } parado = true; await api('sair', { method: 'POST' }).catch(() => {}); vivo?.close(); fim('O programa foi fechado', 'Pode fechar esta janela. Para usar de novo, abra a Calculadora de Fator R.'); window.close(); }
function fim(t, p) { document.body.replaceChildren(h('main', { id: 'tela' }, h('div', { class: 'vazio' }, h('h1', null, t), h('p', null, p)))); document.body.style.display = 'block'; }
async function carregar() { const d = await api('dados'); revisao = d.revisao || 0; doc = M.validarDocumento(d); }
async function comecar() {
  TEmbutida = M.validarTabelas(await (await fetch('/tabelas.json')).json()); T = TEmbutida; info = await api('info');
  try { const t = await api('tabelas'); if (t && M.validarTabelas(t).versao >= T.versao) T = t; } catch { recado('A tabela carregada antes não serve mais. Voltei às do programa.'); }
  vivo = new EventSource('/api/vivo'); let quedas = 0; vivo.onopen = () => { quedas = 0; }; vivo.onerror = () => { if (!parado && ++quedas >= 3) { parado = true; vivo.close(); fim('O programa parou', 'Feche esta janela e abra a Calculadora de Fator R de novo. O que aparecia como salvo está guardado.'); } };
  try { await carregar(); } catch (e) {
    if (e.message !== 'estragado' && e.codigo) { fim('Não consegui abrir os dados', e.message); return; }
    tela = { nome: 'copias' }; desenhar(); $('lateral').inert = true; document.querySelector('.cartao').remove();
    $('tela').prepend(h('div', { class: 'aviso erro' }, h('b', null, '!'), h('span', null, 'O arquivo de dados está estragado e não foi alterado. Escolha abaixo uma cópia para voltar.'))); return;
  }
  const ults = doc.empresas.map(M.ultimoLancamento).filter(Boolean).sort(); if (ults.length) comp = ults.at(-1);
  if (doc.empresas.length === 1) tela = { nome: 'empresa', id: doc.empresas[0].id };
  desenhar();
}
comecar().catch((e) => fim('Não consegui começar', e.message));
