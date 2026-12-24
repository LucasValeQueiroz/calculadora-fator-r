// Calculadora de Fator R e Simples Nacional: um programa só, sem instalar e sem internet.
package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"time"
)

const versao = "1.0.0"

type aberto struct {
	Host  string `json:"host"`
	Chave string `json:"chave"`
}

func pastaPadrao() (string, error) {
	base := os.Getenv("LOCALAPPDATA")
	if base == "" {
		var err error
		if base, err = os.UserConfigDir(); err != nil {
			return "", err
		}
	}
	return filepath.Join(base, "Calculadora Fator R"), nil
}

// jaAberto procura uma janela do programa em uso com a mesma pasta, para não abrir dois ao mesmo tempo.
func jaAberto(arq string) (aberto, bool) {
	var a aberto
	b, err := os.ReadFile(arq)
	if err != nil || json.Unmarshal(b, &a) != nil {
		return a, false
	}
	if h, _, err := net.SplitHostPort(a.Host); err != nil || h != "127.0.0.1" {
		return a, false
	}
	req, err := http.NewRequest("GET", "http://"+a.Host+"/api/estou-aqui", nil)
	if err != nil {
		return a, false
	}
	req.Header.Set("X-Chave", a.Chave)
	c := http.Client{Timeout: 2 * time.Second, Transport: &http.Transport{Proxy: nil}}
	r, err := c.Do(req)
	if err != nil {
		return a, false
	}
	defer r.Body.Close()
	return a, r.StatusCode == 200
}

func rodar() error {
	padrao, errPadrao := pastaPadrao()
	pasta := flag.String("dados", padrao, "pasta dos dados")
	semJanela := flag.Bool("sem-janela", false, "não abre a janela; mostra o endereço (para testes)")
	flag.Parse()
	if *pasta == "" {
		return errPadrao
	}
	arm, err := NovoArmazem(*pasta)
	if err != nil {
		return fmt.Errorf("não consegui criar a pasta dos dados: %w", err)
	}
	arqAberto := filepath.Join(*pasta, "aberto.json")
	if a, ok := jaAberto(arqAberto); ok {
		if *semJanela {
			fmt.Println("http://" + a.Host + "/entrar?c=" + a.Chave)
			return nil
		}
		return abrirJanela("http://" + a.Host + "/entrar?c=" + a.Chave)
	}
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return fmt.Errorf("não consegui iniciar: %w", err)
	}
	s := NovoServidor(arm, l.Addr().String())
	s.abrirPasta = abrirPasta
	b, _ := json.Marshal(aberto{Host: s.host, Chave: s.chave})
	if err := gravarSeguro(arqAberto, b); err != nil {
		return err
	}
	defer os.Remove(arqAberto)
	srv := &http.Server{Handler: s.Rotas(), ReadHeaderTimeout: 10 * time.Second}
	erros := make(chan error, 1)
	go func() { erros <- srv.Serve(l) }()
	url := "http://" + s.host + "/entrar?c=" + s.chave
	if *semJanela {
		fmt.Println(url)
	} else if err := abrirJanela(url); err != nil {
		return fmt.Errorf("não consegui abrir o navegador: %w", err)
	}
	go s.Vigiar(15*time.Second, 5*time.Minute)
	select {
	case <-s.sair:
	case err := <-erros:
		return err
	}
	ctx, fim := context.WithTimeout(context.Background(), 3*time.Second)
	defer fim()
	srv.Shutdown(ctx)
	return nil
}

func main() {
	if err := rodar(); err != nil {
		mostrarErro(err.Error())
		os.Exit(1)
	}
}
