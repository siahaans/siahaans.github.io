#!/usr/bin/env bash
# Stop: sebelum Claude selesai, cek file JS/CSS yang berubah (dibanding origin/main) sudah dinaikkan versi cache-nya:
#  - impor berversi (nama.js?v=N / nama.css?v=N) di file HTML/JS mana pun, termasuk wo.js & wo.css di work-order.html
#  - modul yang dimuat lewat mod() memakai versi di objek MV (wo.js)
# Bila belum, Claude ditahan sekali dengan daftar yang harus dinaikkan (lihat "Versi cache" di CLAUDE.md).
input=$(cat)
printf '%s' "$input" | grep -q '"stop_hook_active"[[:space:]]*:[[:space:]]*true' && exit 0   # sudah diingatkan: jangan mengulang
cd "${CLAUDE_PROJECT_DIR:-.}" 2>/dev/null || exit 0
base=$(git merge-base HEAD origin/main 2>/dev/null) || exit 0
changed=$( { git diff --name-only "$base"; git ls-files --others --exclude-standard; } 2>/dev/null | sort -u)
[ -z "$changed" ] && exit 0
old() { git show "$base:$1" 2>/dev/null; }
has() { printf '%s\n' "$changed" | grep -qxF "$1"; }
warn=()
# 1) impor berversi
for f in $(printf '%s\n' "$changed" | grep -E '\.(js|css)$'); do
  b=${f##*/}
  while IFS= read -r hit; do                       # ./file.html:util.js?v=22
    file=${hit%%:*}; file=${file#./}; ref=${hit#*:}
    old "$file" | grep -qF "$ref" && warn+=("$b berubah, tapi $file masih memuat $ref")
  done < <(grep -rIoE --include='*.html' --include='*.js' "(^|[^a-zA-Z0-9_-])${b//./\\.}\?v=[0-9]+" . 2>/dev/null | sed -E 's/:[^a-zA-Z0-9_-]?/:/')
done
# 2) modul mod(): versi di MV
mv() { grep -o 'MV={[^}]*}' | head -1; }
ver() { printf '%s' "$1" | grep -oE "[{,]'?$2'?:[0-9]+" | grep -oE '[0-9]+$'; }
mvOld=$(old wo.js | mv); mvNew=$(mv < wo.js)
for k in $(printf '%s' "$mvNew" | grep -oE "[{,]'?[a-z-]+'?:" | tr -d "{,':"); do
  has "$k.js" && [ "$(ver "$mvOld" "$k")" = "$(ver "$mvNew" "$k")" ] && warn+=("$k.js berubah, tapi MV.$k di wo.js masih $(ver "$mvNew" "$k")")
done
[ ${#warn[@]} -eq 0 ] && exit 0
reason="Versi cache belum dinaikkan (dibanding origin/main):"
while IFS= read -r w; do reason+="\\n- ${w//[\"\\\\]/}"; done < <(printf '%s\n' "${warn[@]}" | sort -u)
reason+="\\nNaikkan angkanya (lihat bagian Versi cache di CLAUDE.md) supaya pengguna tidak tetap memakai file lama dari cache browser."
printf '{"decision":"block","reason":"%s"}\n' "$reason"
