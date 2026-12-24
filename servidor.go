package main

import (
	"crypto/rand"
	"crypto/subtle"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"net/http"
	"strconv"
	"sync/atomic"
	"time"
)

//go:embed web
var webEmbutida embed.FS

const maxCorpo = 64 << 20

// Servidor atende só este computador (127.0.0.1) e só quem tem a chave desta execução.
type Servidor struct {
	arm        *Armazem
	chave      string
	host       string
	abrirPasta func(string) error
	sair       chan struct{}
	saindo     atomic.Bool
	janelas    atomic.Int64
	ultima     atomic.Int64 // momento em que a última janela fechou
	vista      atomic.Bool  // alguma janela já abriu
}

func NovoServidor(arm *Armazem, host string) *Servidor {
	b := make([]byte, 24)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return &Servidor{arm: arm, chave: hex.EncodeToString(b), host: host, sair: make(chan struct{})}
}

func (s *Servidor) confere(v string) bool {
	return subtle.ConstantTimeCompare([]byte(v), []byte(s.chave)) == 1
}

func responder(w http.ResponseWriter, codigo int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(codigo)
	json.NewEncoder(w).Encode(v)
}

func falhar(w http.ResponseWriter, codigo int, msg string) {
	responder(w, codigo, map[string]string{"erro": msg})
}

func (s *Servidor) Rotas() http.Handler {
	web, _ := fs.Sub(webEmbutida, "web")
	arquivos := http.FileServer(http.FS(web))
	api := http.NewServeMux()

	api.HandleFunc("GET /api/dados", func(w http.ResponseWriter, r *http.Request) {
		b, err := s.arm.Ler()
		if errors.Is(err, errEstragado) {
			falhar(w, http.StatusUnprocessableEntity, "estragado")
			return
		}
		if err != nil {
			falhar(w, 500, err.Error())
			return
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Write(b)
	})
	api.HandleFunc("PUT /api/dados", func(w http.ResponseWriter, r *http.Request) {
		rev, err := strconv.ParseInt(r.Header.Get("X-Revisao"), 10, 64)
		if err != nil {
			falhar(w, 400, "falta a revisão")
			return
		}
		b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxCorpo))
		if err != nil {
			falhar(w, 413, "arquivo grande demais")
			return
		}
		nova, err := s.arm.Gravar(b, rev, r.Header.Get("X-Copia") == "sim")
		if errors.Is(err, errRevisao) {
			responder(w, http.StatusConflict, map[string]any{"erro": err.Error(), "revisao": nova})
			return
		}
		if err != nil {
			falhar(w, 500, err.Error())
			return
		}
		responder(w, 200, map[string]any{"revisao": nova})
	})
	api.HandleFunc("GET /api/copias", func(w http.ResponseWriter, r *http.Request) {
		c, err := s.arm.Copias()
		if err != nil {
			falhar(w, 500, err.Error())
			return
		}
		responder(w, 200, c)
	})
	api.HandleFunc("POST /api/restaurar", func(w http.ResponseWriter, r *http.Request) {
		var p struct{ Nome string }
		if json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&p) != nil {
			falhar(w, 400, "pedido inválido")
			return
		}
		if err := s.arm.Restaurar(p.Nome); err != nil {
			falhar(w, 400, err.Error())
			return
		}
		responder(w, 200, map[string]bool{"ok": true})
	})
	api.HandleFunc("GET /api/tabelas", func(w http.ResponseWriter, r *http.Request) {
		b, err := s.arm.Tabelas()
		if err != nil {
			falhar(w, 500, err.Error())
			return
		}
		if b == nil {
			b = []byte("null")
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Write(b)
	})
	api.HandleFunc("PUT /api/tabelas", func(w http.ResponseWriter, r *http.Request) {
		if err := s.arm.GravarTabelas(http.MaxBytesReader(w, r.Body, 4<<20)); err != nil {
			falhar(w, 400, err.Error())
			return
		}
		responder(w, 200, map[string]bool{"ok": true})
	})
	api.HandleFunc("GET /api/info", func(w http.ResponseWriter, r *http.Request) {
		responder(w, 200, map[string]string{"pasta": s.arm.pasta, "versao": versao})
	})
	api.HandleFunc("POST /api/abrir-pasta", func(w http.ResponseWriter, r *http.Request) {
		if s.abrirPasta == nil || s.abrirPasta(s.arm.pasta) != nil {
			falhar(w, 500, "não consegui abrir a pasta")
			return
		}
		responder(w, 200, map[string]bool{"ok": true})
	})
	api.HandleFunc("POST /api/sair", func(w http.ResponseWriter, r *http.Request) {
		responder(w, 200, map[string]bool{"ok": true})
		s.encerrar()
	})
	// Fica aberta enquanto a janela existir. Sem nenhuma janela, o programa se fecha sozinho.
	api.HandleFunc("GET /api/vivo", func(w http.ResponseWriter, r *http.Request) {
		f, ok := w.(http.Flusher)
		if !ok {
			falhar(w, 500, "sem suporte")
			return
		}
		s.janelas.Add(1)
		s.vista.Store(true)
		defer func() { s.ultima.Store(time.Now().UnixNano()); s.janelas.Add(-1) }()
		w.Header().Set("Content-Type", "text/event-stream")
		t := time.NewTicker(20 * time.Second)
		defer t.Stop()
		io.WriteString(w, "data: ok\n\n")
		f.Flush()
		for {
			select {
			case <-r.Context().Done():
				return
			case <-s.sair:
				return
			case <-t.C:
				if _, err := io.WriteString(w, ": .\n\n"); err != nil {
					return
				}
				f.Flush()
			}
		}
	})

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Cache-Control", "no-store")
		if r.Host != s.host { // impede que um site de fora use este endereço
			falhar(w, 403, "endereço não permitido")
			return
		}
		if r.URL.Path == "/entrar" {
			if !s.confere(r.URL.Query().Get("c")) {
				falhar(w, 403, "abra pelo programa")
				return
			}
			http.SetCookie(w, &http.Cookie{Name: "fatorr", Value: s.chave, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode})
			// página própria em vez de redirecionar, para o cookie Strict valer já na primeira carga
			h.Set("Content-Type", "text/html; charset=utf-8")
			io.WriteString(w, `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=/"><title>Calculadora de Fator R</title>`)
			return
		}
		if r.URL.Path == "/api/estou-aqui" { // usado só para saber se o programa já está aberto
			if !s.confere(r.Header.Get("X-Chave")) {
				falhar(w, 403, "não")
				return
			}
			responder(w, 200, map[string]bool{"ok": true})
			return
		}
		ck, err := r.Cookie("fatorr")
		if err != nil || !s.confere(ck.Value) {
			falhar(w, 403, "abra pelo programa")
			return
		}
		if r.Method != http.MethodGet && r.Header.Get("X-Pedido") != "calculadora" {
			falhar(w, 403, "pedido não permitido")
			return
		}
		if len(r.URL.Path) >= 5 && r.URL.Path[:5] == "/api/" {
			api.ServeHTTP(w, r)
			return
		}
		arquivos.ServeHTTP(w, r)
	})
}

func (s *Servidor) encerrar() {
	if s.saindo.CompareAndSwap(false, true) {
		close(s.sair)
	}
}

// Vigiar fecha o programa quando a última janela some por "folga", ou se nenhuma abrir em "inicio".
func (s *Servidor) Vigiar(folga, inicio time.Duration) {
	comeco := time.Now()
	for !s.saindo.Load() {
		time.Sleep(500 * time.Millisecond)
		if s.janelas.Load() > 0 {
			continue
		}
		if s.vista.Load() {
			if time.Since(time.Unix(0, s.ultima.Load())) > folga {
				s.encerrar()
			}
		} else if time.Since(comeco) > inicio {
			s.encerrar()
		}
	}
}
