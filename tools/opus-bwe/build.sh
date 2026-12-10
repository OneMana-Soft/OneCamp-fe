#!/bin/bash
# Builds studio sound's WebAssembly: Opus's bandwidth extension (osce_bwe and
# its bbwenet weights, libopus 1.6.1) behind shim.c, with and without SIMD,
# from Xiph's release tarball, in emscripten's Docker image, offline.
#
#   tools/opus-bwe/build.sh [--check] <opus-1.6.1.tar.gz>
#
# The tarball is https://downloads.xiph.org/releases/opus/opus-1.6.1.tar.gz;
# it must have the sha256 below. Without --check, writes into
# vendor/opus-bwe@1.6.1/ (kept in git; scripts/vendor-assets.mjs copies it to
# public/ before every build): bwe-simd-<sha8>.wasm, bwe-<sha8>.wasm and
# Xiph's COPYING, removing older builds there; then update vendored.json's
# opus-bwe entry (calls-assets.test.ts checks it). With --check, builds into
# a temporary folder and exits 1 unless every file is byte for byte the one
# in git: the build is reproducible.
set -euo pipefail
TARBALL_SHA256=6ffcb593207be92584df15b32466ed64bbec99109f007c82205f0194572411a1
IMG=emscripten/emsdk:7.0.0@sha256:6bd7aef93408b10bf7b36642cb7c91119b302f720b9ec2d20439f73cf07fe894
HERE=$(cd "$(dirname "$0")" && pwd)
DEST=$(cd "$HERE/../.." && pwd)/vendor/opus-bwe@1.6.1

CHECK=0
if [ "${1:-}" = --check ]; then CHECK=1; shift; fi
TARBALL=${1:?usage: build.sh [--check] <opus-1.6.1.tar.gz>}
got=$(sha256sum "$TARBALL" | cut -d' ' -f1)
[ "$got" = "$TARBALL_SHA256" ] || { echo "build.sh: $TARBALL has sha256 $got, expected $TARBALL_SHA256" >&2; exit 1; }

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/out"
tar -xzf "$TARBALL" -C "$WORK"
SRC=$WORK/opus-1.6.1

cat > "$WORK/out/inner.sh" <<'INNER'
set -eu
cd /out
DEFS="-DOPUS_BUILD -DUSE_ALLOCA -DHAVE_LRINTF -DHAVE_LRINT -DENABLE_OSCE -DENABLE_OSCE_BWE -DDISABLE_LACE -DDISABLE_NOLACE -DDISABLE_DEBUG_FLOAT"
INC="-I/src/include -I/src/celt -I/src/silk -I/src/silk/float -I/src/dnn -I/src/src -I/src"
SRCS="dnn/osce.c dnn/osce_features.c dnn/nndsp.c dnn/bbwenet_data.c dnn/nnet.c dnn/nnet_default.c
      dnn/parse_lpcnet_weights.c dnn/freq.c dnn/burg.c dnn/lpcnet_tables.c celt/kiss_fft.c celt/mathops.c
      celt/entcode.c celt/pitch.c celt/celt_lpc.c"
EXPORTS=_studio_create,_studio_in,_studio_out,_studio_process,_studio_reset,_studio_destroy
for v in simd plain; do
  case $v in simd) F="-msimd128 -msse4.1" ;; plain) F="" ;; esac
  OBJS=""
  for f in $SRCS /shim/shim.c; do
    o="$v-$(basename "$f" .c).o"
    case $f in /*) p=$f ;; *) p=/src/$f ;; esac
    emcc -O2 $F $DEFS $INC -c "$p" -o "$o"
    OBJS="$OBJS $o"
  done
  emcc -O2 $F -o "bwe-$v.wasm" $OBJS --no-entry -sSTANDALONE_WASM=1 -sALLOW_MEMORY_GROWTH=1 -sSTACK_SIZE=1048576 \
    -sEXPORTED_FUNCTIONS=$EXPORTS
done
INNER
docker run --rm --pull=never --cpus=12 --network=none -u "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$SRC:/src:ro" -v "$HERE:/shim:ro" -v "$WORK/out:/out" "$IMG" bash /out/inner.sh

# Named by their sha256, since the server tells browsers to keep them for good.
name() { local h; h=$(sha256sum "$1" | cut -c1-8); echo "$2-$h.wasm"; }
cp "$SRC/COPYING" "$WORK/COPYING"
SIMD=$(name "$WORK/out/bwe-simd.wasm" bwe-simd)
PLAIN=$(name "$WORK/out/bwe-plain.wasm" bwe)
mv "$WORK/out/bwe-simd.wasm" "$WORK/$SIMD"
mv "$WORK/out/bwe-plain.wasm" "$WORK/$PLAIN"

if [ $CHECK = 1 ]; then
  rc=0
  for f in "$SIMD" "$PLAIN" COPYING; do
    if [ -f "$DEST/$f" ] && cmp -s "$WORK/$f" "$DEST/$f"; then echo "SAME $f"; else echo "DIFFERS $f (built $(sha256sum "$WORK/$f" | cut -c1-64))"; rc=1; fi
  done
  exit $rc
fi
mkdir -p "$DEST"
rm -f "$DEST"/bwe-*.wasm
install -m 644 "$WORK/$SIMD" "$WORK/$PLAIN" "$WORK/COPYING" "$DEST/"
for f in "$SIMD" "$PLAIN" COPYING; do
  echo "$f $(sha256sum "$DEST/$f" | cut -c1-64) raw=$(stat -c %s "$DEST/$f") gz9=$(gzip -9 -c "$DEST/$f" | wc -c)"
done
