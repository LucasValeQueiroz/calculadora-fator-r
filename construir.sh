#!/bin/sh
# Monta o programa para Windows e o zip para baixar. Precisa de Go e zip.
# O mingw só é usado para refazer o ícone; sem ele vale o que já está no repositório.
set -e
cd "$(dirname "$0")"
if command -v x86_64-w64-mingw32-windres >/dev/null; then (cd recursos && x86_64-w64-mingw32-windres --preprocessor=cpp --preprocessor-arg=-DRC_INVOKED -c 65001 programa.rc -O coff -o ../programa_windows_amd64.syso); fi
P="pronto/Calculadora Fator R"
mkdir -p "$P"
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -buildvcs=false -ldflags "-s -w -H windowsgui" -o "$P/Calculadora Fator R.exe" .
cp LEIA-ME.txt "$P/"
cp web/creditos.txt "$P/CREDITOS.txt"
cp LICENSE "$P/LICENCA.txt"
cd pronto
rm -f Calculadora-Fator-R.zip
zip -q -X Calculadora-Fator-R.zip "Calculadora Fator R/Calculadora Fator R.exe" "Calculadora Fator R/LEIA-ME.txt" "Calculadora Fator R/CREDITOS.txt" "Calculadora Fator R/LICENCA.txt"
