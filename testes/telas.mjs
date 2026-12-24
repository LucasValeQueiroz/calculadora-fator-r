// Abre o programa de verdade e usa as telas: cadastra, lança, fecha, reabre, exporta e restaura. Só dados fictícios.
// As telas rodam no jsdom, que não desenha a página: aparência e impressão se conferem no navegador.
// Uso: npm run telas -- "<programa>" [pasta dos dados] [a mesma pasta, como o programa a enxerga]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';

const programa = process.argv[2];
if (!programa) { console.error('Diga qual programa testar.'); process.exit(2); }
const pasta = process.argv[3] || fs.mkdtempSync(path.join(os.tmpdir(), 'fator-r-'));
const pastaPrograma = process.argv[4] || pasta;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let ok = 0;
const passo = (t) => { ok++; console.log(`ok ${ok} ${t}`); };
const ate = async (f, oque, ms = 8000) => { const fim = Date.now() + ms; for (;;) { let v; try { v = await f(); } catch { v = null; } if (v) return v; if (Date.now() > fim) throw new Error(`não aconteceu: ${oque}`); await espera(40); } };

let processo, dom, w, d, baixados, erros = [];

async function abrir() {
  const [cmd, ...args] = programa.split('|');
  processo = spawn(cmd, [...args, '-dados', pastaPrograma, '-sem-janela'], { stdio: 'ignore' });
  processo.acabou = new Promise((r) => processo.on('exit', r));
  const a = await ate(async () => { const x = JSON.parse(fs.readFileSync(path.join(pasta, 'aberto.json'))); await fetch(`http://${x.host}/`); return x; }, 'o programa abrir', 40000);
  const base = `http://${a.host}`, entrada = await fetch(`${base}/entrar?c=${a.chave}`, { redirect: 'manual' });
  const cookie = entrada.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  assert.ok(cookie, 'faltou a chave de entrada');
  const pega = (u, op = {}) => fetch(new URL(u, base), { ...op, headers: { ...(op.headers || {}), cookie } });

  baixados = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => { if (e.type !== 'not-implemented') erros.push(String(e.detail || e)); });
  vc.on('error', (...e) => erros.push(e.join(' ')));
  dom = new JSDOM(await (await pega('/')).text(), { url: `${base}/`, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  w = dom.window; d = w.document;
  w.addEventListener('unhandledrejection', (e) => erros.push(String(e.reason)));

  // O que o jsdom não tem
  w.fetch = pega; w.scrollTo = () => {}; w.structuredClone = structuredClone; w.TextDecoder = TextDecoder; w.close = () => {};
  w.Blob = Blob; w.URL.createObjectURL = (b) => { baixados.push(b); return 'blob:teste'; }; w.URL.revokeObjectURL = () => {};
  w.HTMLAnchorElement.prototype.click = function () { if (!this.download) this.dispatchEvent(new w.MouseEvent('click', { bubbles: true })); };
  w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new w.Event('close')); };
  const corta = new AbortController();
  w.EventSource = class { constructor(u) { pega(u, { signal: corta.signal }).then(async (r) => { this.onopen?.(); for await (const _ of r.body); }).catch(() => {}); } close() { corta.abort(); } };
  dom.cortar = () => corta.abort();

  // app.js importa motor.js; aqui os dois viram um script só
  const motor = await (await pega('/motor.js')).text(), app = await (await pega('/app.js')).text();
  const nomes = [...motor.matchAll(/^export (?:const|function) (\w+)/gm)].map((x) => x[1]);
  const importa = "import * as M from './motor.js';";
  assert.ok(app.startsWith(importa));
  w.eval(`{ const M = (() => { ${motor.replace(/^export /gm, '')}\nreturn { ${nomes.join(', ')} }; })();\n${app.slice(importa.length)}\n}`);
  await ate(() => d.querySelector('#lateral button') && d.querySelector('#tela').children.length, 'a tela aparecer');
}
const disco = () => JSON.parse(fs.readFileSync(path.join(pasta, 'dados.json')));
const dados = () => JSON.stringify(disco().empresas);
const texto = () => d.querySelector('#tela').textContent;
const botao = (t, onde = d) => { const b = [...onde.querySelectorAll('button')].reverse().find((x) => x.textContent === t && !x.disabled); assert.ok(b, `sem o botão "${t}"`); b.click(); return espera(60); };
const lateral = (t) => botao(t, d.querySelector('#lateral'));
const campo = (r) => [...d.querySelectorAll('label')].find((l) => l.firstChild.textContent === r).querySelector('input');
const cel = (i, j) => d.querySelector(`[data-cel="${i}-${j}"]`);
const digita = (e, v) => { e.focus(); e.value = v; e.dispatchEvent(new w.Event('change', { bubbles: true })); return espera(60); };
const arquivo = (e, conteudo) => { const b = new TextEncoder().encode(conteudo); Object.defineProperty(e, 'files', { configurable: true, value: [{ text: async () => conteudo, arrayBuffer: async () => b.buffer }] }); e.dispatchEvent(new w.Event('change')); return espera(150); };
const salvo = (f, oque) => ate(() => f(disco()), oque);
const acabou = () => Promise.race([processo.acabou, espera(12000).then(() => { throw new Error('o programa não fechou'); })]);
const NOME = 'Padaria <b>Fictícia</b> & Filhos';

try {
  await abrir(); assert.match(texto(), /Saiba todo mês/); passo('abre vazio');
  await botao('Cadastrar a primeira empresa'); await botao('Cadastrar'); assert.match(texto(), /Escreva o nome/); passo('cadastro sem nome é recusado');
  campo('Nome').value = NOME; campo('Mês de abertura do CNPJ').value = '03/2024'; await botao('Cadastrar');
  assert.equal(d.querySelector('h1').textContent, NOME); assert.equal(d.querySelector('#tela b'), null); passo('nome com sinais aparece como texto');
  assert.equal(d.querySelectorAll('.grade tbody tr').length, 15);
  for (let i = 0; i < 3; i++) { await digita(cel(i, 0), '10.000,00'); await digita(cel(i, 1), '2800'); }
  await salvo((x) => Object.keys(x.empresas[0].lancamentos).length === 3 && Object.values(x.empresas[0].lancamentos).every((l) => l.receita === 1000000 && l.proLabore === 280000), 'gravar os três meses'); passo('cada valor digitado vai para o disco na hora');
  const invalida = cel(3, 0); await digita(invalida, 'abc'); assert.equal(invalida.getAttribute('aria-invalid'), 'true'); assert.equal(Object.keys(disco().empresas[0].lancamentos).length, 3); passo('valor inválido é apontado e não entra');
  const cola = new w.Event('paste', { bubbles: true, cancelable: true }); cola.clipboardData = { getData: () => Array(12).fill('10.000,00\t2.800,00').join('\r\n') }; cel(3, 0).dispatchEvent(cola);
  await salvo((x) => Object.keys(x.empresas[0].lancamentos).length === 15, 'colar'); passo('bloco colado do Excel preenche 12 meses');
  await botao('Resultado do mês'); await digita(d.querySelector('#mes'), '12/2026');
  const fator = d.querySelector('.grande').textContent; assert.match(texto(), /Fator R de 12\/2026/); assert.match(fator, /^\d+,\d\d%$/); assert.match(texto(), /Anexo III/); passo(`resultado do mês calcula (${fator})`);
  const antes = dados();
  await lateral('Fechar o programa'); await acabou(); assert.ok(!fs.existsSync(path.join(pasta, 'aberto.json'))); passo('fecha pelo botão');
  await abrir(); assert.equal(dados(), antes); await botao('Resultado do mês'); await digita(d.querySelector('#mes'), '12/2026'); assert.equal(d.querySelector('.grande').textContent, fator); passo('reabre com tudo e o mesmo resultado');
  await lateral('Cópias e arquivos'); await botao('Baixar uma cópia'); const copia = await baixados.at(-1).text(); assert.equal(JSON.stringify(JSON.parse(copia).empresas), antes); passo('cópia baixada tem os mesmos dados');
  for (let i = 0; i < 2; i++) { const r = disco().revisao; await lateral('Cópias e arquivos'); await arquivo(d.querySelector('#tela input[type=file]'), copia); await botao('Juntar'); await salvo((x) => x.revisao > r, 'gravar a junção'); assert.equal(dados(), antes); } passo('juntar a mesma cópia duas vezes não duplica nada');
  await lateral(NOME); await botao('Cadastro'); await botao('Excluir empresa'); await botao('Excluir'); await salvo((x) => x.empresas.length === 0, 'excluir'); passo('exclui a empresa');
  await lateral('Cópias e arquivos'); const linha = await ate(() => [...d.querySelectorAll('tr')].find((r) => /1 empresa/.test(r.textContent)), 'listar as cópias'); await botao('Voltar a esta', linha); await botao('Voltar a esta cópia'); await salvo((x) => x.empresas.length === 1, 'restaurar'); assert.equal(dados(), antes); passo('volta a cópia automática e a empresa reaparece igual');
  await espera(200); await lateral('Cópias e arquivos'); await arquivo(d.querySelector('#tela input[type=file]'), '{"a":1}'); assert.match(d.querySelector('#recado').textContent, /não é uma cópia/); assert.equal(dados(), antes); passo('arquivo errado é recusado');
  await lateral(NOME); await botao('Lançamentos'); await botao('Exportar para Excel'); const csv = await baixados.at(-1).text(), rev = disco().revisao;
  await botao('Importar de planilha'); await arquivo(d.querySelector('dialog input[type=file]'), csv); await botao('Conferir'); await botao('Importar'); await salvo((x) => x.revisao > rev, 'importar'); assert.equal(dados(), antes); passo('CSV exportado e importado de volta deixa tudo igual');
  processo.kill('SIGKILL'); await processo.acabou; dom.cortar(); w.close(); await espera(500); await abrir(); assert.equal(dados(), antes); passo('programa morto à força reabre com tudo');
  await lateral('Todas as empresas'); assert.match(texto(), /Padaria/); await lateral(NOME);
  for (const [aba, tem] of [['Resultado do mês', /DAS por tributo/], ['Lançamentos', /Pró-labore/], ['Previsão', /Fator R mês a mês/], ['Pró-labore', /Imposto total/], ['Relatório', /Memória de cálculo/], ['Cadastro', /Sócios com pró-labore/]]) { await botao(aba); await ate(() => tem.test(texto()), `abrir ${aba}`); } passo('todas as abas abrem');
  await lateral('Tabelas e regras'); await botao('Ver créditos e licenças'); await ate(() => /MIT License/.test(d.querySelector('dialog textarea')?.value), 'abrir os créditos'); assert.match(d.querySelector('dialog textarea').value, /Leandro Tavares de Melo/); await botao('Fechar'); passo('créditos e licenças abrem');
  assert.deepEqual(erros, []); passo('nenhum erro nas telas');
  await lateral('Fechar o programa'); await acabou();
  console.log(`${ok} passos, 0 falhas. Não conferidos aqui: aparência, janela estreita e impressão em PDF.`);
  process.exit(0);
} catch (e) {
  console.error(`FALHOU depois de ${ok} passos:`, e, erros); processo?.kill('SIGKILL'); process.exit(1);
}
