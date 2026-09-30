#!/usr/bin/env bash
#
# gen-signing-key.sh — create the ONE Android signing key that Evalue's APKs are
# signed with, forever.
# =============================================================================
# Why this exists
# ---------------
# Every Android APK is signed. The phone stores the signature of the installed
# app and refuses to install a new APK over it unless it carries the SAME
# signature. Until now Evalue was built with Gradle's throwaway debug key, which
# is regenerated from scratch on every CI runner — so every CI build had a
# different signature and installing a new APK meant:
#
#     uninstall  →  which deletes the app's private storage  →  your data gone
#
# (The whole dataset lives inside the app: an encrypted localStorage blob in the
# WebView's data directory, so uninstalling is the same as wiping.)
#
# Running this once fixes that. From then on every build is signed with this key
# and installs straight over the previous one, keeping all data.
#
# What it writes
# --------------
#   <keys>/evalue-release.p12       the keystore  — BACK THIS UP, keep it private
#   <keys>/github-secrets.txt       the values to paste into GitHub repo secrets
#   android/keystore.properties      local builds use the same key (gitignored)
#   android/app/expected-signer.sha256   public fingerprint, safe to COMMIT
#
# The keystore and the secrets file are written OUTSIDE the repo on purpose, so
# they cannot be committed by accident. Only the fingerprint is meant to be
# committed: it lets CI prove an APK was signed with the right key, and it is
# public information anyway (it ships inside every APK).
#
# Usage
# -----
#   bash scripts/gen-signing-key.sh                 # pick a random password
#   EVALUE_KEYSTORE_PASSWORD='...' bash scripts/gen-signing-key.sh   # your own
#   KEYS_DIR=/some/safe/place bash scripts/gen-signing-key.sh
#
# Refuses to overwrite an existing key unless --force is passed: replacing the
# key means you can never upgrade the installed app in place again.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
KEYS_DIR="${KEYS_DIR:-$HOME/.evalue-signing}"
KEYSTORE="$KEYS_DIR/evalue-release.p12"
SECRETS_FILE="$KEYS_DIR/github-secrets.txt"
ALIAS="${EVALUE_KEY_ALIAS:-evalue}"

# Gradle is a JVM process, and on Windows/MSYS it cannot resolve an MSYS path
# like /c/Users/me/.evalue-signing/evalue-release.p12 — the JVM reads it as
# C:\c\Users\me\... and the file "does not exist", which would silently drop the
# build back to the throwaway debug key. keytool (a native binary) takes the
# MSYS path fine, so only the value written into keystore.properties is
# converted, via cygpath -m (C:/Users/me/... — forward slashes, which Java
# accepts on every platform).
KEYSTORE_FOR_PROPS="$KEYSTORE"
if command -v cygpath >/dev/null 2>&1; then
  KEYSTORE_FOR_PROPS="$(cygpath -m "$KEYSTORE")"
fi
KEY_PASS="${EVALUE_KEYSTORE_PASSWORD:-}"
PROPS="$REPO_ROOT/android/keystore.properties"
FINGERPRINT_FILE="$REPO_ROOT/android/app/expected-signer.sha256"

FORCE=0
for arg in "$@"; do [ "$arg" = "--force" ] && FORCE=1; done

# keytool ships with the JDK (Android Studio bundles one at jbr/bin/keytool).
KEYTOOL="${KEYTOOL:-keytool}"
if ! command -v "$KEYTOOL" >/dev/null 2>&1; then
  echo "ERROR: keytool not found on PATH." >&2
  echo "Install a JDK (or use Android Studio's bundled one):" >&2
  echo "  export KEYTOOL=\"/c/Program Files/Android/Android Studio/jbr/bin/keytool\"" >&2
  exit 1
fi

if [ -f "$KEYSTORE" ] && [ "$FORCE" -ne 1 ]; then
  echo "ERROR: $KEYSTORE already exists." >&2
  echo >&2
  echo "  Keeping it is important: it is the key the installed app was signed" >&2
  echo "  with, so replacing it means future APKs can only be installed by" >&2
  echo "  uninstalling first (which wipes the phone's data)." >&2
  echo >&2
  echo "  Re-run with --force only if you really intend to start a new signing" >&2
  echo "  identity (every install after that needs a fresh uninstall)." >&2
  exit 1
fi

mkdir -p "$KEYS_DIR"

# A long random password by default: this file is the only place it lives.
if [ -z "$KEY_PASS" ]; then
  if command -v openssl >/dev/null 2>&1; then
    KEY_PASS="$(openssl rand -base64 32 | tr -d '\n=+/' | cut -c1-32)"
  else
    KEY_PASS="$(head -c 48 /dev/urandom | base64 | tr -d '\n=+/' | cut -c1-32)"
  fi
fi

echo "Generating a 2048-bit RSA signing key (valid ~27 years)…"
rm -f "$KEYSTORE"
"$KEYTOOL" -genkeypair \
  -keystore "$KEYSTORE" \
  -storetype PKCS12 \
  -alias "$ALIAS" \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -storepass "$KEY_PASS" -keypass "$KEY_PASS" \
  -dname "CN=Evalue, O=Evaluers, C=IN"

# The certificate's SHA-256 fingerprint, lowercase hex with no separators — the
# same value the build prints and CI asserts (see android/app/build.gradle).
# Strict: the line must START with "SHA256: " so "SHA256withRSA" (the signature
# algorithm line) can never be mistaken for the fingerprint.
FINGERPRINT="$("$KEYTOOL" -list -v -keystore "$KEYSTORE" -storepass "$KEY_PASS" -alias "$ALIAS" \
  | sed -n 's/^[[:space:]]*SHA256: //p' | head -1 | tr -d ':' | tr 'A-Z' 'a-z')"
case "$FINGERPRINT" in
  [0-9a-f][0-9a-f][0-9a-f][0-9a-f]*) : ;;
  *) echo "ERROR: could not read the certificate fingerprint (got: '$FINGERPRINT')." >&2; exit 1 ;;
esac
[ -n "$FINGERPRINT" ] || { echo "ERROR: could not read the certificate fingerprint." >&2; exit 1; }

# ---------------------------------------------------------------- local builds
# Absolute path so Gradle finds it from android/app. Gitignored.
cat > "$PROPS" <<EOF
# Generated by scripts/gen-signing-key.sh — local Android builds only.
# Gitignored: this file points at the private signing key.
storeFile=$KEYSTORE_FOR_PROPS
storePassword=$KEY_PASS
keyAlias=$ALIAS
keyPassword=$KEY_PASS
EOF

# ------------------------------------------------------- committed fingerprint
{
  echo "# SHA-256 of the certificate that signs Evalue's APKs."
  echo "# Public information (it ships inside every APK); the key itself never is."
  echo "# Regenerate with: bash scripts/gen-signing-key.sh --force"
  echo "$FINGERPRINT"
} > "$FINGERPRINT_FILE"

# ------------------------------------------------------------------- secrets
# Outside the repo. Deliberately NOT echoed below, so nothing sensitive lands in
# a terminal log, chat transcript or CI output.
# Values are UNINDENTED on purpose: line N is exactly the value, so
# `sed -n 'Np' | gh secret set NAME` copies it without stray whitespace.
{
  echo "EVALUE_KEYSTORE_BASE64"
  base64 -w0 "$KEYSTORE" 2>/dev/null || base64 "$KEYSTORE" | tr -d '\n'
  echo
  echo
  echo "EVALUE_KEYSTORE_PASSWORD"
  echo "$KEY_PASS"
  echo
  echo "EVALUE_KEY_ALIAS (optional — the build defaults to '$ALIAS')"
  echo "$ALIAS"
  echo
  echo "Setup: GitHub → repo → Settings → Secrets and variables → Actions"
  echo "         then add each name above with the value on the following line."
  echo "keystore: $KEYSTORE"
  echo "fingerprint: $FINGERPRINT"
} > "$SECRETS_FILE"

# Line numbers above: 2 = base64, 5 = password, 8 = alias.

chmod 600 "$KEYSTORE" "$SECRETS_FILE" 2>/dev/null || true

cat <<EOF

✅ Signing key created.

  keystore     : $KEYSTORE
  fingerprint  : $FINGERPRINT

Next, two one-time steps:

  1. Put the key in CI secrets — the values are in:
       $SECRETS_FILE

     Either paste them at Settings → Secrets and variables → Actions, or, with
     the GitHub CLI (if installed) — it reads the value from stdin:

       sed -n '2p' "$SECRETS_FILE" | gh secret set EVALUE_KEYSTORE_BASE64
       sed -n '5p' "$SECRETS_FILE" | gh secret set EVALUE_KEYSTORE_PASSWORD

  2. Commit this fingerprint (it is public — the key itself stays out of git):

       android/app/expected-signer.sha256

⚠️  Back up $KEYS_DIR somewhere you trust (password manager, private drive).
    Lose it and you can never upgrade the installed app in place again.

⚠️  One last uninstall will still be needed: the APK currently on the phone was
    signed with a throwaway key. Export a backup from the app first
    (Data → Export), then uninstall → install the next build → Import.
    Every upgrade after that is in place, with data kept.
EOF
