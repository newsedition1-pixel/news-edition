#!/bin/bash
# Preview branch only. This repository is public and the sample is for the owner alone, so the files go encrypted with the preview
# session's public key (pub.txt), to one branch with no history. Only out/pv goes: no secrets.
set -e
cd out/pv; ls -la; tar cf /tmp/pv.tar .; K=$(openssl rand -hex 32)
openssl enc -aes-256-cbc -pbkdf2 -pass "pass:$K" -in /tmp/pv.tar -out /tmp/pv.enc
echo -n "$K" | openssl pkeyutl -encrypt -pubin -inkey ../../preview/pub.txt -pkeyopt rsa_padding_mode:oaep -out /tmp/pv.key
rm -rf /tmp/b && mkdir -p /tmp/b && cd /tmp/b && git init -q -b "$1" && cp /tmp/pv.key . && split -b 40m /tmp/pv.enc pv.enc.
git config user.name preview; git config user.email preview@users.noreply.github.com
git add -A; git commit -qm "Preview files for the owner's review (encrypted, not published)"
git push -qf "https://x-access-token:$GH_TOKEN@github.com/$GITHUB_REPOSITORY" "HEAD:$1"
