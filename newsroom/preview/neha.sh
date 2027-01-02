set -e
node preview/neha.mjs
bash preview/deliver.sh claude/tv-package-files
echo "check done"
