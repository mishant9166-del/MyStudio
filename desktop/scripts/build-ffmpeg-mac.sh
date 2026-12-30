#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="${SCRIPT_DIR}/../resources/ffmpeg"
WORK_DIR="/tmp/ffmpeg-mac-build"
SRC_DIR="${WORK_DIR}/src"
DEPS_DIR="${WORK_DIR}/deps"
GNUPG_DIR="${WORK_DIR}/gnupg"
NCPU="$(sysctl -n hw.ncpu 2>/dev/null || echo 8)"

# Pinned official sources, versions, and checksums
FREETYPE_VER="2.14.3"
FREETYPE_URL="https://download.savannah.gnu.org/releases/freetype/freetype-${FREETYPE_VER}.tar.xz"
FREETYPE_SHA256="36bc4f1cc413335368ee656c42afca65c5a3987e8768cc28cf11ba775e785a5f"

FRIBIDI_VER="1.0.18"
FRIBIDI_URL="https://github.com/fribidi/fribidi/releases/download/v${FRIBIDI_VER}/fribidi-${FRIBIDI_VER}.tar.xz"
FRIBIDI_SHA256="1de5e8073d035388b71d0b2d452b1da1f8caeea8a7702997b401fe1b6250727f"

HARFBUZZ_VER="15.2.0"
HARFBUZZ_URL="https://github.com/harfbuzz/harfbuzz/releases/download/${HARFBUZZ_VER}/harfbuzz-${HARFBUZZ_VER}.tar.xz"
HARFBUZZ_SHA256="e2ec49090744383cdbe7df808c1cedaafba06a97be8dc4211fe546ba585f12cb"

LIBASS_VER="0.17.5"
LIBASS_URL="https://github.com/libass/libass/releases/download/${LIBASS_VER}/libass-${LIBASS_VER}.tar.xz"
LIBASS_SHA256="2dca25c0e0c837ddf00b52011b3f82cac1e4ddd3ad018227806b0c2288864acc"

LIBVPX_VER="1.17.0"
LIBVPX_URL="https://github.com/webmproject/libvpx/archive/refs/tags/v${LIBVPX_VER}.tar.gz"
LIBVPX_SHA256="1020f184046187baa2985dbde38e0691f49c44088bca7a1842b0236c6081dc0a"

OPUS_VER="1.6.1"
OPUS_URL="https://downloads.xiph.org/releases/opus/opus-${OPUS_VER}.tar.gz"
OPUS_SHA256="6ffcb593207be92584df15b32466ed64bbec99109f007c82205f0194572411a1"

FFMPEG_VER="8.1.4"
FFMPEG_URL="https://ffmpeg.org/releases/ffmpeg-${FFMPEG_VER}.tar.xz"
FFMPEG_ASC_URL="https://ffmpeg.org/releases/ffmpeg-${FFMPEG_VER}.tar.xz.asc"
FFMPEG_KEY_URL="https://ffmpeg.org/ffmpeg-devel.asc"
FFMPEG_SHA256="8155bdaf6640bfcec206d543a152832d1737a225eb64edf7d9e4f912f0f04bac"

rm -rf "${WORK_DIR}"
mkdir -p "${SRC_DIR}" "${DEPS_DIR}" "${OUT_DIR}/bin"
mkdir -p -m 700 "${GNUPG_DIR}"

download_and_verify() {
  local url="$1"
  local file="$2"
  local expected_sha="$3"
  echo "==> Downloading $(basename "${file}")"
  curl -fSL -o "${file}" "${url}"
  local actual_sha
  actual_sha="$(shasum -a 256 "${file}" | awk '{print $1}')"
  if [[ "${actual_sha}" != "${expected_sha}" ]]; then
    echo "SHA-256 mismatch for ${file}: expected ${expected_sha}, got ${actual_sha}" >&2
    exit 1
  fi
  echo "    SHA-256 OK: ${actual_sha}"
}

download_and_verify "${FREETYPE_URL}" "${SRC_DIR}/freetype-${FREETYPE_VER}.tar.xz" "${FREETYPE_SHA256}"
download_and_verify "${FRIBIDI_URL}" "${SRC_DIR}/fribidi-${FRIBIDI_VER}.tar.xz" "${FRIBIDI_SHA256}"
download_and_verify "${HARFBUZZ_URL}" "${SRC_DIR}/harfbuzz-${HARFBUZZ_VER}.tar.xz" "${HARFBUZZ_SHA256}"
download_and_verify "${LIBASS_URL}" "${SRC_DIR}/libass-${LIBASS_VER}.tar.xz" "${LIBASS_SHA256}"
download_and_verify "${LIBVPX_URL}" "${SRC_DIR}/libvpx-v${LIBVPX_VER}.tar.gz" "${LIBVPX_SHA256}"
download_and_verify "${OPUS_URL}" "${SRC_DIR}/opus-${OPUS_VER}.tar.gz" "${OPUS_SHA256}"
download_and_verify "${FFMPEG_URL}" "${SRC_DIR}/ffmpeg-${FFMPEG_VER}.tar.xz" "${FFMPEG_SHA256}"

curl -fSL -o "${SRC_DIR}/ffmpeg-${FFMPEG_VER}.tar.xz.asc" "${FFMPEG_ASC_URL}"
curl -fSL -o "${SRC_DIR}/ffmpeg-devel.asc" "${FFMPEG_KEY_URL}"
echo "==> Verifying FFmpeg ${FFMPEG_VER} PGP signature"
GNUPGHOME="${GNUPG_DIR}" gpg --batch --import "${SRC_DIR}/ffmpeg-devel.asc"
GNUPGHOME="${GNUPG_DIR}" gpg --batch --verify "${SRC_DIR}/ffmpeg-${FFMPEG_VER}.tar.xz.asc" "${SRC_DIR}/ffmpeg-${FFMPEG_VER}.tar.xz"

export PKG_CONFIG_PATH="${DEPS_DIR}/lib/pkgconfig"
export PKG_CONFIG_LIBDIR="${DEPS_DIR}/lib/pkgconfig"
export MACOSX_DEPLOYMENT_TARGET="12.0"
export CFLAGS="-arch arm64 -O2 -mmacosx-version-min=12.0"
export CXXFLAGS="-arch arm64 -O2 -mmacosx-version-min=12.0"
export LDFLAGS="-arch arm64 -mmacosx-version-min=12.0"

cd "${SRC_DIR}"

echo "==> Building freetype ${FREETYPE_VER} (static, FreeType License)"
tar -xf "freetype-${FREETYPE_VER}.tar.xz"
meson setup "freetype-${FREETYPE_VER}/build" "freetype-${FREETYPE_VER}" \
  --prefix="${DEPS_DIR}" --default-library=static --buildtype=release \
  -Dzlib=system -Dbzip2=disabled -Dpng=disabled -Dharfbuzz=disabled -Dbrotli=disabled
ninja -C "freetype-${FREETYPE_VER}/build" -j"${NCPU}"
ninja -C "freetype-${FREETYPE_VER}/build" install

echo "==> Building fribidi ${FRIBIDI_VER} (static, LGPL-2.1)"
tar -xf "fribidi-${FRIBIDI_VER}.tar.xz"
meson setup "fribidi-${FRIBIDI_VER}/build" "fribidi-${FRIBIDI_VER}" \
  --prefix="${DEPS_DIR}" --default-library=static --buildtype=release \
  -Ddocs=false -Dtests=false -Dbin=false
ninja -C "fribidi-${FRIBIDI_VER}/build" -j"${NCPU}"
ninja -C "fribidi-${FRIBIDI_VER}/build" install

echo "==> Building harfbuzz ${HARFBUZZ_VER} (static, Old MIT)"
tar -xf "harfbuzz-${HARFBUZZ_VER}.tar.xz"
meson setup "harfbuzz-${HARFBUZZ_VER}/build" "harfbuzz-${HARFBUZZ_VER}" \
  --prefix="${DEPS_DIR}" --default-library=static --buildtype=release \
  -Dfreetype=enabled -Dglib=disabled -Dgobject=disabled -Dcairo=disabled \
  -Dicu=disabled -Dgraphite2=disabled -Dtests=disabled -Ddocs=disabled -Dutilities=disabled
ninja -C "harfbuzz-${HARFBUZZ_VER}/build" -j"${NCPU}"
ninja -C "harfbuzz-${HARFBUZZ_VER}/build" install

echo "==> Building libass ${LIBASS_VER} (static, CoreText, ISC)"
tar -xf "libass-${LIBASS_VER}.tar.xz"
(
  cd "libass-${LIBASS_VER}"
  ./configure --prefix="${DEPS_DIR}" --enable-static --disable-shared \
    --enable-coretext --disable-fontconfig --disable-libunibreak
  make -j"${NCPU}"
  make install
)

echo "==> Building libvpx ${LIBVPX_VER} (static, BSD-3-Clause)"
tar -xf "libvpx-v${LIBVPX_VER}.tar.gz"
(
  cd "libvpx-${LIBVPX_VER}"
  ./configure --prefix="${DEPS_DIR}" --target=arm64-darwin20-gcc \
    --enable-static --disable-shared --disable-examples --disable-tools \
    --disable-docs --disable-unit-tests
  make -j"${NCPU}"
  make install
)

echo "==> Building opus ${OPUS_VER} (static, BSD-3-Clause)"
tar -xf "opus-${OPUS_VER}.tar.gz"
(
  cd "opus-${OPUS_VER}"
  ./configure --prefix="${DEPS_DIR}" --enable-static --disable-shared \
    --disable-doc --disable-extra-programs
  make -j"${NCPU}"
  make install
)

echo "==> Building FFmpeg ${FFMPEG_VER} (static arm64, LGPL, VideoToolbox + libass + libvpx + libopus)"
tar -xf "ffmpeg-${FFMPEG_VER}.tar.xz"
(
  cd "ffmpeg-${FFMPEG_VER}"
  ./configure \
    --prefix="${DEPS_DIR}" \
    --arch=arm64 \
    --enable-static \
    --disable-shared \
    --disable-autodetect \
    --pkg-config-flags="--static" \
    --extra-cflags="-I${DEPS_DIR}/include" \
    --extra-ldflags="-L${DEPS_DIR}/lib" \
    --enable-videotoolbox \
    --enable-audiotoolbox \
    --enable-zlib \
    --enable-libass \
    --enable-libvpx \
    --enable-libopus \
    --disable-doc \
    --disable-debug \
    --disable-ffplay
  make -j"${NCPU}"
  make install
)

echo "==> Verifying zero Homebrew or /usr/local dependencies"
for bin in "${DEPS_DIR}/bin/ffmpeg" "${DEPS_DIR}/bin/ffprobe"; do
  if otool -L "${bin}" | grep -E '/opt/homebrew|/usr/local'; then
    echo "ERROR: ${bin} links to Homebrew or /usr/local!" >&2
    exit 1
  fi
done

cp "${DEPS_DIR}/bin/ffmpeg" "${OUT_DIR}/bin/ffmpeg"
cp "${DEPS_DIR}/bin/ffprobe" "${OUT_DIR}/bin/ffprobe"
chmod +x "${OUT_DIR}/bin/ffmpeg" "${OUT_DIR}/bin/ffprobe"

{
  cat "${SRC_DIR}/ffmpeg-${FFMPEG_VER}/COPYING.LGPLv2.1"
  echo -e "\n\n================ COMPONENT LICENSES ================\n"
  echo "--- FreeType ${FREETYPE_VER} (FreeType License / FTL) ---"
  cat "${SRC_DIR}/freetype-${FREETYPE_VER}/LICENSE.TXT"
  echo -e "\n--- FriBidi ${FRIBIDI_VER} (LGPL-2.1) ---"
  cat "${SRC_DIR}/fribidi-${FRIBIDI_VER}/COPYING"
  echo -e "\n--- HarfBuzz ${HARFBUZZ_VER} (Old MIT) ---"
  cat "${SRC_DIR}/harfbuzz-${HARFBUZZ_VER}/COPYING"
  echo -e "\n--- libass ${LIBASS_VER} (ISC) ---"
  cat "${SRC_DIR}/libass-${LIBASS_VER}/COPYING"
  echo -e "\n--- libvpx ${LIBVPX_VER} (BSD-3-Clause) ---"
  cat "${SRC_DIR}/libvpx-${LIBVPX_VER}/LICENSE"
  echo -e "\n--- opus ${OPUS_VER} (BSD-3-Clause) ---"
  cat "${SRC_DIR}/opus-${OPUS_VER}/COPYING"
} > "${OUT_DIR}/LICENSE.txt"

cat > "${OUT_DIR}/BUILD_INFO.txt" <<INFO
MyStudio macOS arm64 FFmpeg Build Info
======================================
FFmpeg Version: ${FFMPEG_VER} (LGPL v2.1+, no --enable-gpl, no --enable-nonfree)
FFmpeg Source: ${FFMPEG_URL} (SHA-256: ${FFMPEG_SHA256}, PGP verified with key FCF986EA15E6E293A5644F10B4322F04D67658D8)
Target Architecture: darwin / arm64 (Apple Silicon, MACOSX_DEPLOYMENT_TARGET=12.0)

Bundled Static Libraries (official sources, SHA-256 verified):
- freetype ${FREETYPE_VER} (FreeType License) - ${FREETYPE_URL} (${FREETYPE_SHA256})
- fribidi ${FRIBIDI_VER} (LGPL-2.1) - ${FRIBIDI_URL} (${FRIBIDI_SHA256})
- harfbuzz ${HARFBUZZ_VER} (Old MIT) - ${HARFBUZZ_URL} (${HARFBUZZ_SHA256})
- libass ${LIBASS_VER} (ISC, CoreText enabled, fontconfig disabled) - ${LIBASS_URL} (${LIBASS_SHA256})
- libvpx ${LIBVPX_VER} (BSD-3-Clause) - ${LIBVPX_URL} (${LIBVPX_SHA256})
- opus ${OPUS_VER} (BSD-3-Clause) - ${OPUS_URL} (${OPUS_SHA256})

FFmpeg Configure Flags:
  --arch=arm64 --enable-static --disable-shared --disable-autodetect --pkg-config-flags="--static" --enable-videotoolbox --enable-audiotoolbox --enable-zlib --enable-libass --enable-libvpx --enable-libopus --disable-doc --disable-debug --disable-ffplay

otool -L (${OUT_DIR}/bin/ffmpeg):
$(otool -L "${OUT_DIR}/bin/ffmpeg")
INFO

echo "==> Done! Built and verified ${OUT_DIR}/bin/ffmpeg and ffprobe."
