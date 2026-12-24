//go:build !windows

package main

import (
	"fmt"
	"os"
	"os/exec"
	"runtime"
)

func comando() string {
	if runtime.GOOS == "darwin" {
		return "open"
	}
	return "xdg-open"
}
func abrirJanela(url string) error { return exec.Command(comando(), url).Start() }
func abrirPasta(p string) error    { return exec.Command(comando(), p).Start() }
func mostrarErro(msg string)       { fmt.Fprintln(os.Stderr, msg) }
