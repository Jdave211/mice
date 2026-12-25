#!/usr/bin/env bash
# Install Mice under the user's home directory without npm global permissions.
# Usage: curl -fsSL https://theharnesscompany.ca/install.sh | bash
set -euo pipefail

NODE_VERSION="24.22.3"
MICE_REGISTRY="${MICE_REGISTRY_URL:-https://registry.npmjs.org}"
MICE_REGISTRY="${MICE_REGISTRY%/}"

fail() {
  printf 'mice: %s\n' "$*" >&2
  exit 1
}

info() {
  printf 'mice: %s\n' "$*"
}

if [ "$(id -u)" -eq 0 ] && [ -n "${SUDO_USER:-}" ] && [ "${SUDO_USER}" != "root" ] && [ "${MICE_INSTALL_ALLOW_SUDO:-0}" != "1" ]; then
  fail "do not run this installer with sudo. It installs under your home directory and needs no root access. Re-run without sudo."
fi

command -v curl >/dev/null 2>&1 || fail "curl is required to download Mice."
command -v tar >/dev/null 2>&1 || fail "tar is required to extract Mice."

OS_NAME="$(uname -s)"
case "$OS_NAME" in
  Darwin) OS="darwin" ;;
  Linux) OS="linux" ;;
  *) fail "unsupported operating system: $OS_NAME. On Windows, run the PowerShell installer instead." ;;
esac

ARCH_NAME="$(uname -m)"
case "$ARCH_NAME" in
  x86_64|amd64) ARCH="x64" ;;
  arm64|aarch64) ARCH="arm64" ;;
  *) fail "unsupported architecture: $ARCH_NAME" ;;
esac

# A shell running under Rosetta should still install the native Apple silicon build.
if [ "$OS" = "darwin" ] && [ "$ARCH" = "x64" ] && [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || true)" = "1" ]; then
  ARCH="arm64"
fi

if [ "$OS" = "linux" ]; then
  if [ -f /etc/alpine-release ] || { command -v ldd >/dev/null 2>&1 && { ldd --version 2>&1 || true; } | grep -qi musl; } || { command -v ldd >/dev/null 2>&1 && { ldd /bin/ls 2>&1 || true; } | grep -qi musl; }; then
    fail "the Linux runtime requires glibc; Alpine and other musl systems are not currently supported."
  fi
fi

PLATFORM="${OS}-${ARCH}"
case "$PLATFORM" in
  darwin-arm64|darwin-x64|linux-arm64|linux-x64) ;;
  *) fail "no Mice runtime is available for ${PLATFORM}." ;;
esac

[ -n "${HOME:-}" ] || fail "HOME is not set."
INSTALL_ROOT="${MICE_INSTALL_DIR:-$HOME/.local/share/mice}"
BIN_DIR="${MICE_BIN_DIR:-$HOME/.local/bin}"
INSTALL_ROOT="${INSTALL_ROOT%/}"
BIN_DIR="${BIN_DIR%/}"
[ -n "$INSTALL_ROOT" ] || fail "MICE_INSTALL_DIR must not be empty."
[ -n "$BIN_DIR" ] || fail "MICE_BIN_DIR must not be empty."

VERSIONS_DIR="$INSTALL_ROOT/versions"
NODE_DIR="$INSTALL_ROOT/node/v${NODE_VERSION}-${PLATFORM}"
NODE_BIN="$NODE_DIR/bin/node"

mkdir -p "$VERSIONS_DIR" "$BIN_DIR" || fail "could not create installation directories under $INSTALL_ROOT and $BIN_DIR."

TMP_DIR=""
cleanup() {
  if [ -n "${TMP_DIR:-}" ] && [ -d "$TMP_DIR" ]; then
    rm -rf "$TMP_DIR"
  fi
}
trap cleanup EXIT HUP INT TERM
TMP_DIR="$(mktemp -d "$INSTALL_ROOT/.mice-install.XXXXXX")" || fail "could not create a temporary directory under $INSTALL_ROOT."

case "$PLATFORM" in
  darwin-arm64)
    NODE_ARCHIVE="node-v${NODE_VERSION}-darwin-arm64.tar.gz"
    NODE_SHA256="ff6e17d4874b76d272212b908cc020d6e815fba5a6c7eaaa06add725840307fd"
    ;;
  darwin-x64)
    NODE_ARCHIVE="node-v${NODE_VERSION}-darwin-x64.tar.gz"
    NODE_SHA256="977614af0504c81045e7fd85596dbca0e5f951b96681516dadafedcca8c447f7"
    ;;
  linux-arm64)
    NODE_ARCHIVE="node-v${NODE_VERSION}-linux-arm64.tar.gz"
    NODE_SHA256="261af2af250dfd7e9f25cf151d1b2713a0adf8f10a9ad116c4947f68627affe8"
    ;;
  linux-x64)
    NODE_ARCHIVE="node-v${NODE_VERSION}-linux-x64.tar.gz"
    NODE_SHA256="061ec3e3062115705b56b51fa9cc330ab50d34b6969387d4e4b1a50c6809acc2"
    ;;
esac

sha256_of() {
  local file="$1"
  if command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$file" | awk '{print $1}'
  elif command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$file" | awk '{print $1}'
  else
    openssl dgst -sha256 "$file" | awk '{print $NF}'
  fi
}

node_ready=0
if [ -x "$NODE_BIN" ]; then
  existing_node="$("$NODE_BIN" -p 'process.versions.node' 2>/dev/null || true)"
  if [ "$existing_node" = "$NODE_VERSION" ]; then
    node_ready=1
  fi
fi

if [ "$node_ready" -eq 0 ]; then
  NODE_URL="https://nodejs.org/dist/v${NODE_VERSION}/${NODE_ARCHIVE}"
  info "downloading Node.js $NODE_VERSION for $PLATFORM"
  curl -fsSL --retry 3 --retry-delay 1 "$NODE_URL" -o "$TMP_DIR/$NODE_ARCHIVE" || fail "could not download Node.js from $NODE_URL"

  actual_sha256="$(sha256_of "$TMP_DIR/$NODE_ARCHIVE")" || fail "could not checksum the Node.js archive."
  if [ "$actual_sha256" != "$NODE_SHA256" ]; then
    fail "Node.js archive checksum mismatch; refusing to extract it."
  fi

  mkdir -p "$TMP_DIR/node-extract"
  tar -xzf "$TMP_DIR/$NODE_ARCHIVE" -C "$TMP_DIR/node-extract" || fail "could not extract Node.js."
  mkdir -p "$(dirname "$NODE_DIR")"
  rm -rf "$NODE_DIR"
  mv "$TMP_DIR/node-extract/node-v${NODE_VERSION}-${PLATFORM}" "$NODE_DIR" || fail "could not install Node.js under $NODE_DIR."
fi

[ -x "$NODE_BIN" ] || fail "Node.js binary is missing at $NODE_BIN."
actual_node_version="$("$NODE_BIN" -p 'process.versions.node')" || fail "could not run the installed Node.js binary."
[ "$actual_node_version" = "$NODE_VERSION" ] || fail "unexpected Node.js version: v$actual_node_version (expected v$NODE_VERSION)."

CHANNEL="${MICE_VERSION:-latest}"
case "$CHANNEL" in
  ''|*[!A-Za-z0-9._+-]*) fail "MICE_VERSION must be a version or npm dist-tag such as latest or 0.2.3-alpha.18." ;;
esac

info "resolving Mice $CHANNEL"
curl -fsSL --retry 3 --retry-delay 1 "$MICE_REGISTRY/@mice-ai/mice/$CHANNEL" -o "$TMP_DIR/mice-package.json" || fail "could not fetch Mice release metadata from $MICE_REGISTRY."

RELEASE_VERSION="$("$NODE_BIN" -e '
const fs = require("node:fs")
const manifest = JSON.parse(fs.readFileSync(process.argv[1], "utf8"))
if (typeof manifest.version !== "string" || manifest.version.length === 0) process.exit(1)
process.stdout.write(manifest.version)
' "$TMP_DIR/mice-package.json")" || fail "Mice release metadata did not contain a version."

RUNTIME_VERSION="$("$NODE_BIN" -e '
const fs = require("node:fs")
const manifest = JSON.parse(fs.readFileSync(process.argv[1], "utf8"))
const version = typeof manifest.miceRuntimeVersion === "string" && manifest.miceRuntimeVersion.length > 0 ? manifest.miceRuntimeVersion : manifest.version
if (typeof version !== "string" || version.length === 0) process.exit(1)
process.stdout.write(version)
' "$TMP_DIR/mice-package.json")" || fail "Mice release metadata did not contain a runtime version."

for value in "$RELEASE_VERSION" "$RUNTIME_VERSION"; do
  case "$value" in
    ''|*[!A-Za-z0-9._+-]*) fail "release metadata contained an invalid version: $value" ;;
  esac
done

RUNTIME_NAME="mice-runtime-${PLATFORM}"
info "resolving Mice runtime $RUNTIME_VERSION for $PLATFORM"
curl -fsSL --retry 3 --retry-delay 1 "$MICE_REGISTRY/@mice-ai/${RUNTIME_NAME}/${RUNTIME_VERSION}" -o "$TMP_DIR/runtime-package.json" || fail "no Mice runtime is published for $PLATFORM at version $RUNTIME_VERSION."

TARBALL_URL="$("$NODE_BIN" -e '
const fs = require("node:fs")
const manifest = JSON.parse(fs.readFileSync(process.argv[1], "utf8"))
if (manifest.name !== process.argv[2] || manifest.version !== process.argv[3]) process.exit(1)
if (!manifest.dist || typeof manifest.dist.tarball !== "string" || !/^https?:\/\//u.test(manifest.dist.tarball)) process.exit(1)
process.stdout.write(manifest.dist.tarball)
' "$TMP_DIR/runtime-package.json" "@mice-ai/${RUNTIME_NAME}" "$RUNTIME_VERSION")" || fail "Mice runtime metadata did not identify the expected package and tarball."

INTEGRITY="$("$NODE_BIN" -e '
const fs = require("node:fs")
const manifest = JSON.parse(fs.readFileSync(process.argv[1], "utf8"))
const value = manifest.dist && manifest.dist.integrity
if (typeof value !== "string" || value.length === 0) process.exit(1)
process.stdout.write(value)
' "$TMP_DIR/runtime-package.json")" || fail "Mice runtime metadata did not include an integrity checksum."

TARGET="$VERSIONS_DIR/${RUNTIME_VERSION}-${PLATFORM}"
runtime_ready=0
if [ "${MICE_FORCE:-0}" != "1" ] && [ -f "$TARGET/package.json" ] && [ -f "$TARGET/lib/mice.js" ]; then
  if "$NODE_BIN" -e '
const fs = require("node:fs")
const manifest = JSON.parse(fs.readFileSync(process.argv[1], "utf8"))
process.exit(manifest.name === process.argv[2] && manifest.version === process.argv[3] ? 0 : 1)
' "$TARGET/package.json" "@mice-ai/${RUNTIME_NAME}" "$RUNTIME_VERSION"; then
    runtime_ready=1
  fi
fi

if [ "$runtime_ready" -eq 1 ]; then
  info "using existing runtime $RUNTIME_VERSION ($PLATFORM)"
else
  info "downloading Mice $RELEASE_VERSION runtime ($PLATFORM)"
  curl -fsSL --retry 3 --retry-delay 1 "$TARBALL_URL" -o "$TMP_DIR/runtime.tgz" || fail "could not download the Mice runtime from $TARBALL_URL."

  "$NODE_BIN" -e '
const fs = require("node:fs")
const crypto = require("node:crypto")
const file = process.argv[1]
const integrity = process.argv[2]
let matched = false
for (const token of integrity.trim().split(/\s+/u)) {
  const dash = token.indexOf("-")
  if (dash <= 0) continue
  const algorithm = token.slice(0, dash).toLowerCase()
  const expected = token.slice(dash + 1)
  if (!/^[a-z0-9]+$/u.test(algorithm)) continue
  let actual
  try {
    actual = crypto.createHash(algorithm).update(fs.readFileSync(file)).digest("base64")
  } catch {
    continue
  }
  if (actual === expected) {
    matched = true
    break
  }
}
if (!matched) process.exit(1)
' "$TMP_DIR/runtime.tgz" "$INTEGRITY" || fail "Mice runtime integrity check failed; refusing to extract it."

  mkdir -p "$TMP_DIR/runtime-extract"
  tar -xzf "$TMP_DIR/runtime.tgz" -C "$TMP_DIR/runtime-extract" || fail "could not extract the Mice runtime."
  [ -f "$TMP_DIR/runtime-extract/package/lib/mice.js" ] || fail "Mice runtime archive is missing lib/mice.js."
  "$NODE_BIN" -e '
const fs = require("node:fs")
const manifest = JSON.parse(fs.readFileSync(process.argv[1], "utf8"))
process.exit(manifest.name === process.argv[2] && manifest.version === process.argv[3] ? 0 : 1)
' "$TMP_DIR/runtime-extract/package/package.json" "@mice-ai/${RUNTIME_NAME}" "$RUNTIME_VERSION" || fail "extracted Mice runtime metadata does not match $RELEASE_VERSION."

  rm -rf "$TARGET"
  mv "$TMP_DIR/runtime-extract/package" "$TARGET" || fail "could not install the Mice runtime under $TARGET."
  chmod +x "$TARGET/lib/mice.js"
fi

LAUNCHER="$BIN_DIR/mice"
LAUNCHER_TMP="$(mktemp "$BIN_DIR/.mice.XXXXXX")" || fail "could not create a temporary launcher in $BIN_DIR."
"$NODE_BIN" -e '
const fs = require("node:fs")
const file = process.argv[1]
const nodeBin = process.argv[2]
const entry = process.argv[3]
const quote = value => "\x27" + value.replaceAll("\x27", "\x27\\\x27\x27") + "\x27"
const lines = [
  "#!/bin/sh",
  "if [ -n \"${MICE_NODE_BIN:-}\" ]; then",
  "  exec \"$MICE_NODE_BIN\" " + quote(entry) + " \"$@\"",
  "fi",
  "exec " + quote(nodeBin) + " " + quote(entry) + " \"$@\"",
  "",
]
fs.writeFileSync(file, lines.join("\n"), { mode: 0o755 })
' "$LAUNCHER_TMP" "$NODE_BIN" "$TARGET/lib/mice.js" || fail "could not write the Mice launcher."
chmod 755 "$LAUNCHER_TMP"
mv "$LAUNCHER_TMP" "$LAUNCHER" || fail "could not install the Mice launcher at $LAUNCHER."

INSTALLED_VERSION="$("$LAUNCHER" --version 2>/dev/null | tail -n 1 || true)"
[ "$INSTALLED_VERSION" = "$RELEASE_VERSION" ] || fail "installed launcher did not report $RELEASE_VERSION (got: ${INSTALLED_VERSION:-no output})."

PATH_PROFILE=""
if [[ ":${PATH:-}:" != *":$BIN_DIR:"* ]]; then
  if [ "${MICE_NO_MODIFY_PATH:-0}" != "1" ] && [ "$BIN_DIR" = "$HOME/.local/bin" ]; then
    case "$(basename "${SHELL:-sh}")" in
      zsh) profile="$HOME/.zshrc" ;;
      bash)
        if [ -f "$HOME/.bash_profile" ]; then
          profile="$HOME/.bash_profile"
        elif [ -f "$HOME/.profile" ]; then
          profile="$HOME/.profile"
        else
          profile="$HOME/.bash_profile"
        fi
        ;;
      *) profile="" ;;
    esac
    if [ -n "$profile" ]; then
      path_line='export PATH="$HOME/.local/bin:$PATH"'
      if grep -Fqx "$path_line" "$profile" 2>/dev/null; then
        PATH_PROFILE="$profile"
      elif printf '\n# Added by Mice installer\n%s\n' "$path_line" >> "$profile" 2>/dev/null; then
        PATH_PROFILE="$profile"
      fi
    fi
  fi
fi

printf 'mice: installed Mice %s (%s)\n' "$RELEASE_VERSION" "$PLATFORM"
printf 'mice: runtime %s\n' "$TARGET"
printf 'mice: launcher %s\n' "$LAUNCHER"

if [[ ":${PATH:-}:" != *":$BIN_DIR:"* ]]; then
  if [ -n "$PATH_PROFILE" ]; then
    printf 'mice: PATH setup is present in %s; open a new terminal, or run this in the current one:\n' "$PATH_PROFILE"
  else
    printf 'mice: add %s to PATH in your shell profile, or run this in the current terminal:\n' "$BIN_DIR"
  fi
  printf '  export PATH="%s:$PATH"\n' "$BIN_DIR"
fi
