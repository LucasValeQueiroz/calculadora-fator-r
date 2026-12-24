# Calculadora de Fator R

Programa para Windows que calcula todo mês o Fator R e o DAS de empresas de serviço do Simples Nacional. Mostra se a empresa fica no Anexo III ou no V e quanto de pró-labore compensa pagar.

Atende várias empresas, não precisa instalar e não usa internet. Os dados ficam só no seu computador.

[Baixar para Windows](https://github.com/LucasValeQueiroz/calculadora-fator-r/raw/main/download/Calculadora-Fator-R.zip)

## O que faz

- Fator R, anexo, alíquota efetiva e DAS por tributo, com a conta passo a passo
- Regra de 2027: a soma dos 12 meses pula o mês anterior, e CBS e IBS entram no lugar de PIS e Cofins
- Previsão dos próximos meses
- Comparação de pró-labore somando DAS, INSS e IR do sócio
- Quem saiu do MEI, empresa nova, ISS retido e exportação de serviço
- Lançamentos digitados, colados do Excel ou importados de CSV
- Relatório para imprimir e cópia de segurança automática

## Como usar

1. Baixe o zip, tire a pasta de dentro e abra `Calculadora Fator R.exe`.
2. Se o Windows mostrar "O Windows protegeu o computador", clique em "Mais informações" e em "Executar assim mesmo". Aparece porque o programa não tem assinatura digital paga.
3. Cadastre a empresa e lance a receita e a folha de cada mês. Para só conhecer, use "Ver com uma empresa de exemplo".

O guia completo está no [LEIA-ME.txt](LEIA-ME.txt).

## Antes de confiar no resultado

- É uma conferência. A apuração oficial é a do PGDAS-D, e o programa não substitui o contador.
- Foi testado num simulador de Windows (Wine), ainda não num Windows de verdade.
- O teto do INSS e a tabela do IR de 2027 são provisórios: repetem os de 2026 até sair a publicação oficial. Só mudam a parte do pró-labore.
- Parte das tabelas dos anexos foi lida em cópia do Diário Oficial. A tela "Tabelas e regras" mostra a fonte de cada uma.
- Só faz serviços sujeitos ao Fator R. Anexos I, II e IV ficam de fora.
- Acima de R$ 3,6 milhões em 12 meses a conta é só um apoio.

Compare primeiro um mês já declarado com o extrato do PGDAS-D. Se der diferença, abra uma issue com o mês, a receita, a folha e o valor do extrato. Não coloque nome, CNPJ nem CPF.

## Rodar e montar

Precisa de Go 1.23 ou mais novo. Os testes das contas e das telas usam Node 22.

```sh
go run .                            # abre no navegador (Linux e macOS também)
./construir.sh                      # monta o .exe e o zip na pasta pronto

npm install
npm test                            # contas
go test ./...                       # gravação, cópias e acesso
go build -o /tmp/calculadora . && npm run telas -- /tmp/calculadora
```

| Arquivo | O que tem |
|---|---|
| `web/motor.js` | As contas, sem tela e sem rede. Dá para usar em outro projeto |
| `web/tabelas.json` | Alíquotas, regras e a fonte de cada uma |
| `web/app.js` | As telas |
| `armazem.go` | Gravação e cópias de segurança |
| `servidor.go` | Servidor local, só em 127.0.0.1 e com chave por execução |

Quando sair tabela nova, basta trocar o `tabelas.json`. No programa pronto, use "Carregar tabelas novas".

## Créditos

A forma de arredondar o DAS tributo por tributo e quatro recibos usados nos testes vieram do [FatorSimples](https://github.com/leandrotsampa/FatorSimples), de Leandro Tavares de Melo, licença MIT. O aviso de licença dele está em [web/creditos.txt](web/creditos.txt).

## Licença

[MIT](LICENSE). Pode usar, mudar e distribuir, mantendo o aviso de licença.
