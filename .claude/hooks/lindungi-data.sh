#!/usr/bin/env bash
# PreToolUse (Edit/Write): file data di root repo (*.csv, nomor-wo.json, overhead.json) diubah admin lewat
# halaman web (Master / Setting) dan bisa berubah kapan saja, jadi Claude harus minta konfirmasi pemilik dulu.
input=$(cat)
f=$(printf '%s' "$input" | grep -o '"file_path"[[:space:]]*:[[:space:]]*"[^"]*"' | head -1 | sed 's/.*:[[:space:]]*"//; s/"$//')
f=${f//\\\\//}                                   # path Windows (C:\\a\\b) -> C:/a/b
root=${CLAUDE_PROJECT_DIR//\\//}
name=${f##*/}
case "$name" in *.csv|nomor-wo.json|overhead.json) ;; *) exit 0 ;; esac
[ -n "$root" ] && [ "${f%/*}" != "${root%/}" ] && exit 0   # hanya file data di root repo
msg="$name diubah admin lewat halaman web (Master / Setting) dan bisa berubah kapan saja. Lanjutkan hanya kalau pemilik memang meminta perubahan file ini, dan pastikan memakai versi terbaru (git pull, cek git log file itu)."
printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"ask","permissionDecisionReason":"%s"}}\n' "$msg"
