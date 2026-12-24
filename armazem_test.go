package main

import (
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func doc(nome string) []byte {
	return []byte(fmt.Sprintf(`{"formato":"calculadora-fator-r","versao":1,"empresas":[{"id":"a","nome":%q,"inicio":"2020-01","lancamentos":{"2026-01":{"receita":123}}}]}`, nome))
}
func exige(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func TestDadosContinuamDepoisDeReabrir(t *testing.T) {
	p := t.TempDir()
	a, err := NovoArmazem(p)
	exige(t, err)
	rev, err := a.Gravar(doc("Alfa"), 0, false)
	exige(t, err)
	b, err := NovoArmazem(p) // outra execução
	exige(t, err)
	lido, err := b.Ler()
	exige(t, err)
	if rev != 1 || !strings.Contains(string(lido), "Alfa") || !strings.Contains(string(lido), "123") {
		t.Fatalf("rev %d: %s", rev, lido)
	}
}

func TestQuedaNoMeioNaoEstragaOArquivo(t *testing.T) {
	p := t.TempDir()
	a, _ := NovoArmazem(p)
	_, err := a.Gravar(doc("Alfa"), 0, false)
	exige(t, err)
	exige(t, os.WriteFile(filepath.Join(p, "dados.json.novo"), []byte(`{"formato":"calc`), 0o600)) // sobrou pela metade
	lido, err := a.Ler()
	exige(t, err)
	if !strings.Contains(string(lido), "Alfa") {
		t.Fatal("perdeu os dados")
	}
	_, err = a.Gravar(doc("Beta"), 1, false)
	exige(t, err)
}

func TestDuasJanelasNaoSeApagam(t *testing.T) {
	a, _ := NovoArmazem(t.TempDir())
	_, err := a.Gravar(doc("Alfa"), 0, false)
	exige(t, err)
	if _, err := a.Gravar(doc("Beta"), 0, false); !errors.Is(err, errRevisao) {
		t.Fatalf("deveria recusar: %v", err)
	}
	lido, _ := a.Ler()
	if !strings.Contains(string(lido), "Alfa") {
		t.Fatal("a segunda janela apagou a primeira")
	}
}

func TestCopiaERestauracao(t *testing.T) {
	a, _ := NovoArmazem(t.TempDir())
	agora := time.Date(2027, 1, 5, 10, 0, 0, 0, time.Local)
	a.agora = func() time.Time { agora = agora.Add(time.Second); return agora }
	_, err := a.Gravar(doc("Alfa"), 0, false)
	exige(t, err)
	_, err = a.Gravar(doc("Beta"), 1, true)
	exige(t, err)
	c, err := a.Copias()
	exige(t, err)
	if len(c) != 1 || c[0].Empresas != 1 {
		t.Fatalf("cópias: %+v", c)
	}
	exige(t, a.Restaurar(c[0].Nome))
	lido, _ := a.Ler()
	if !strings.Contains(string(lido), "Alfa") {
		t.Fatal("não restaurou")
	}
	if c, _ := a.Copias(); len(c) != 2 { // o que estava antes de restaurar também ficou guardado
		t.Fatalf("esperava 2 cópias, há %d", len(c))
	}
	if a.Restaurar("../dados.json") == nil {
		t.Fatal("aceitou caminho de fora")
	}
}

func TestUmaCopiaPorDiaELimite(t *testing.T) {
	a, _ := NovoArmazem(t.TempDir())
	dia := time.Date(2027, 1, 1, 10, 0, 0, 0, time.Local)
	a.agora = func() time.Time { return dia }
	rev := int64(0)
	for i := 0; i < maxCopias+10; i++ {
		for k := 0; k < 3; k++ {
			dia = dia.Add(time.Minute)
			var err error
			rev, err = a.Gravar(doc(fmt.Sprint(i)), rev, false)
			exige(t, err)
		}
		if i == 4 {
			if c, _ := a.Copias(); len(c) != 5 {
				t.Fatalf("esperava 5 cópias, há %d", len(c))
			}
		}
		dia = dia.Add(24 * time.Hour)
	}
	if c, _ := a.Copias(); len(c) != maxCopias {
		t.Fatalf("esperava %d cópias, há %d", maxCopias, len(c))
	}
}

func TestArquivoEstragadoNaoEApagado(t *testing.T) {
	p := t.TempDir()
	a, _ := NovoArmazem(p)
	_, err := a.Gravar(doc("Alfa"), 0, false)
	exige(t, err)
	_, err = a.Gravar(doc("Beta"), 1, true)
	exige(t, err)
	exige(t, os.WriteFile(filepath.Join(p, "dados.json"), []byte("lixo"), 0o600))
	if _, err := a.Ler(); !errors.Is(err, errEstragado) {
		t.Fatal(err)
	}
	if _, err := a.Gravar(doc("Vazio"), 0, false); err == nil {
		t.Fatal("gravou por cima do arquivo estragado")
	}
	c, _ := a.Copias()
	exige(t, a.Restaurar(c[0].Nome))
	lido, err := a.Ler()
	exige(t, err)
	if !strings.Contains(string(lido), "Alfa") {
		t.Fatal("não restaurou")
	}
	if g, _ := filepath.Glob(filepath.Join(p, "dados-estragado-*")); len(g) != 1 {
		t.Fatal("o arquivo estragado não foi guardado")
	}
}

func TestSoEsteComputadorComAChave(t *testing.T) {
	a, _ := NovoArmazem(t.TempDir())
	s := NovoServidor(a, "127.0.0.1:9")
	h := s.Rotas()
	pede := func(metodo, host, caminho string, muda func(*http.Request)) int {
		r := httptest.NewRequest(metodo, "http://"+host+caminho, strings.NewReader(string(doc("X"))))
		if muda != nil {
			muda(r)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w.Code
	}
	ck := func(r *http.Request) {
		r.AddCookie(&http.Cookie{Name: "fatorr", Value: s.chave})
		r.Header.Set("X-Revisao", "0")
	}
	casos := []struct {
		nome string
		tem  int
		quer int
	}{
		{"sem chave", pede("GET", "127.0.0.1:9", "/api/dados", nil), 403},
		{"site de fora", pede("GET", "maldoso.example:9", "/api/dados", ck), 403},
		{"entrar com chave errada", pede("GET", "127.0.0.1:9", "/entrar?c=x", nil), 403},
		{"entrar", pede("GET", "127.0.0.1:9", "/entrar?c="+s.chave, nil), 200},
		{"ler", pede("GET", "127.0.0.1:9", "/api/dados", ck), 200},
		{"página", pede("GET", "127.0.0.1:9", "/", ck), 200},
		{"gravar sem o cabeçalho próprio", pede("PUT", "127.0.0.1:9", "/api/dados", ck), 403},
		{"gravar", pede("PUT", "127.0.0.1:9", "/api/dados", func(r *http.Request) { ck(r); r.Header.Set("X-Pedido", "calculadora") }), 200},
	}
	for _, c := range casos {
		if c.tem != c.quer {
			t.Errorf("%s: %d, esperado %d", c.nome, c.tem, c.quer)
		}
	}
}
