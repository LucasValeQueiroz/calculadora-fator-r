package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

// Armazem guarda tudo num arquivo só (dados.json), com cópias na pasta "copias".
// Cada gravação vai primeiro para um arquivo temporário e só depois troca de nome,
// então uma queda de energia no meio não estraga o arquivo bom.
type Armazem struct {
	mu    sync.Mutex
	pasta string
	agora func() time.Time
}

const (
	arquivoDados   = "dados.json"
	arquivoTabelas = "tabelas.json"
	pastaCopias    = "copias"
	maxCopias      = 60
)

var (
	errRevisao   = errors.New("os dados mudaram em outra janela")
	errEstragado = errors.New("o arquivo de dados não pôde ser lido")
)

func NovoArmazem(pasta string) (*Armazem, error) {
	if err := os.MkdirAll(filepath.Join(pasta, pastaCopias), 0o700); err != nil {
		return nil, err
	}
	return &Armazem{pasta: pasta, agora: time.Now}, nil
}

func (a *Armazem) caminho(n string) string { return filepath.Join(a.pasta, n) }

type cabecalho struct {
	Formato  string            `json:"formato"`
	Revisao  int64             `json:"revisao"`
	Empresas []json.RawMessage `json:"empresas"`
}

func lerCabecalho(b []byte) (cabecalho, error) {
	var c cabecalho
	if err := json.Unmarshal(b, &c); err != nil {
		return c, err
	}
	if c.Formato != "calculadora-fator-r" || c.Empresas == nil {
		return c, errors.New("formato desconhecido")
	}
	return c, nil
}

const vazio = `{"formato":"calculadora-fator-r","versao":1,"revisao":0,"empresas":[]}`

// Ler devolve o documento. Se o arquivo não existe, devolve um vazio.
func (a *Armazem) Ler() ([]byte, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.ler()
}

func (a *Armazem) ler() ([]byte, error) {
	b, err := os.ReadFile(a.caminho(arquivoDados))
	if errors.Is(err, os.ErrNotExist) {
		return []byte(vazio), nil
	}
	if err != nil {
		return nil, err
	}
	if _, err := lerCabecalho(b); err != nil {
		return nil, errEstragado
	}
	return b, nil
}

// Gravar troca o documento inteiro. A revisão tem de ser a última lida, para uma janela não apagar o que outra fez.
func (a *Armazem) Gravar(b []byte, revisao int64, forcarCopia bool) (int64, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if _, err := lerCabecalho(b); err != nil {
		return 0, err
	}
	atual, err := a.ler()
	if err != nil {
		return 0, err
	}
	c, _ := lerCabecalho(atual)
	if c.Revisao != revisao {
		return c.Revisao, errRevisao
	}
	if err := a.copiarAtual(forcarCopia); err != nil {
		return 0, fmt.Errorf("não consegui fazer a cópia de segurança: %w", err)
	}
	return a.escrever(b, c.Revisao+1)
}

func (a *Armazem) escrever(b []byte, revisao int64) (int64, error) {
	var doc map[string]json.RawMessage
	if err := json.Unmarshal(b, &doc); err != nil {
		return 0, err
	}
	doc["revisao"] = json.RawMessage(fmt.Sprint(revisao))
	doc["gravadoEm"], _ = json.Marshal(a.agora().Format(time.RFC3339))
	saida, err := json.MarshalIndent(doc, "", " ")
	if err != nil {
		return 0, err
	}
	return revisao, gravarSeguro(a.caminho(arquivoDados), saida)
}

func gravarSeguro(destino string, b []byte) error {
	tmp := destino + ".novo"
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}
	_, err = f.Write(b)
	if err == nil {
		err = f.Sync()
	}
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		return err
	}
	return os.Rename(tmp, destino)
}

// copiarAtual guarda o arquivo de agora: uma vez por dia, ou sempre que forçado (importar, restaurar, trocar tudo).
func (a *Armazem) copiarAtual(forcar bool) error {
	b, err := os.ReadFile(a.caminho(arquivoDados))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	hoje := a.agora().Format("2006-01-02")
	copias, err := a.copias()
	if err != nil {
		return err
	}
	if !forcar && len(copias) > 0 && strings.HasPrefix(copias[0].Nome, "dados-"+hoje) {
		return nil
	}
	nome := a.agora().Format("dados-2006-01-02-150405.000.json")
	if err := gravarSeguro(filepath.Join(a.pasta, pastaCopias, nome), b); err != nil {
		return err
	}
	copias, _ = a.copias()
	for i := maxCopias; i < len(copias); i++ {
		os.Remove(filepath.Join(a.pasta, pastaCopias, copias[i].Nome))
	}
	return nil
}

type Copia struct {
	Nome     string `json:"nome"`
	Quando   string `json:"quando"`
	Empresas int    `json:"empresas"`
}

func (a *Armazem) Copias() ([]Copia, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.copias()
}

func (a *Armazem) copias() ([]Copia, error) {
	itens, err := os.ReadDir(filepath.Join(a.pasta, pastaCopias))
	if err != nil {
		return nil, err
	}
	r := []Copia{}
	for _, it := range itens {
		n := it.Name()
		if it.IsDir() || !strings.HasPrefix(n, "dados-") || !strings.HasSuffix(n, ".json") {
			continue
		}
		c := Copia{Nome: n, Empresas: -1}
		if t, err := time.ParseInLocation("dados-2006-01-02-150405.000.json", n, time.Local); err == nil {
			c.Quando = t.Format(time.RFC3339)
		}
		if b, err := os.ReadFile(filepath.Join(a.pasta, pastaCopias, n)); err == nil {
			if cab, err := lerCabecalho(b); err == nil {
				c.Empresas = len(cab.Empresas)
			}
		}
		r = append(r, c)
	}
	sort.Slice(r, func(i, j int) bool { return r[i].Nome > r[j].Nome })
	return r, nil
}

// Restaurar volta uma cópia. O arquivo de agora, mesmo estragado, é guardado antes.
func (a *Armazem) Restaurar(nome string) error {
	a.mu.Lock()
	defer a.mu.Unlock()
	copias, err := a.copias()
	if err != nil {
		return err
	}
	achou := false
	for _, c := range copias {
		achou = achou || c.Nome == nome
	}
	if !achou {
		return errors.New("não achei essa cópia")
	}
	b, err := os.ReadFile(filepath.Join(a.pasta, pastaCopias, nome))
	if err != nil {
		return err
	}
	if _, err := lerCabecalho(b); err != nil {
		return errors.New("essa cópia também está estragada")
	}
	revisao := int64(0)
	atual, err := a.ler()
	switch {
	case errors.Is(err, errEstragado):
		ruim := a.caminho(a.agora().Format("dados-estragado-2006-01-02-150405.json"))
		if err := os.Rename(a.caminho(arquivoDados), ruim); err != nil {
			return err
		}
	case err != nil:
		return err
	default:
		c, _ := lerCabecalho(atual)
		revisao = c.Revisao
		if err := a.copiarAtual(true); err != nil {
			return err
		}
	}
	_, err = a.escrever(b, revisao+1)
	return err
}

// Tabelas trocadas pela pessoa ficam ao lado dos dados. O programa decide qual é a mais nova.
func (a *Armazem) Tabelas() ([]byte, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	b, err := os.ReadFile(a.caminho(arquivoTabelas))
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	return b, err
}

func (a *Armazem) GravarTabelas(r io.Reader) error {
	a.mu.Lock()
	defer a.mu.Unlock()
	b, err := io.ReadAll(r)
	if err != nil {
		return err
	}
	if len(b) == 0 {
		err := os.Remove(a.caminho(arquivoTabelas))
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return err
	}
	if !json.Valid(b) {
		return errors.New("arquivo inválido")
	}
	return gravarSeguro(a.caminho(arquivoTabelas), b)
}
