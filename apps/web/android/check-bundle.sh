#!/usr/bin/env bash
# Is this bundle whole, and signed with the key we expect? Usage: check-bundle.sh <aab> <SHA-256>
set -euo pipefail
aab=$1
expected=$(tr -d ': \n' <<<"$2" | tr a-f A-F)
[[ $expected =~ ^[0-9A-F]{64}$ ]] || { echo "The expected fingerprint isn't a SHA-256." >&2; exit 1; }
# jarsigner answers 0 for an unsigned file too, so its words count.
jarsigner -verify "$aab" | grep -q '^jar verified' || { echo "The bundle isn't signed." >&2; exit 1; }
actual=$(keytool -printcert -jarfile "$aab" | sed -n 's/.*SHA256: //p' | head -1 | tr -d ': ')
[[ $actual == "$expected" ]] || { echo "Signed with another key: $actual" >&2; exit 1; }
echo "Signed with the expected key."
