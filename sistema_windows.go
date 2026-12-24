package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"unsafe"
)

// abrirJanela usa o Edge, que já vem no Windows, em janela própria. Sem ele, usa o navegador padrão.
func abrirJanela(url string) error {
	for _, v := range []string{"ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"} {
		p := filepath.Join(os.Getenv(v), "Microsoft", "Edge", "Application", "msedge.exe")
		if _, err := os.Stat(p); err == nil && filepath.IsAbs(p) {
			if exec.Command(p, "--app="+url, "--window-size=1280,860").Start() == nil {
				return nil
			}
		}
	}
	return exec.Command(filepath.Join(os.Getenv("SystemRoot"), "System32", "rundll32.exe"), "url.dll,FileProtocolHandler", url).Start()
}

func abrirPasta(p string) error {
	return exec.Command(filepath.Join(os.Getenv("SystemRoot"), "explorer.exe"), p).Start()
}

func mostrarErro(msg string) {
	t, _ := syscall.UTF16PtrFromString(msg)
	c, _ := syscall.UTF16PtrFromString("Calculadora de Fator R")
	syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(t)), uintptr(unsafe.Pointer(c)), 0x10)
}
