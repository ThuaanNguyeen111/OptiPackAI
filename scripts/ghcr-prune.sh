#!/usr/bin/env bash
# Dọn image cũ trên ghcr. Mỗi package giữ: KEEP bản có tag mới nhất + mọi bản có tag
# latest hoặc phiên bản phát hành (x.y.z), CÙNG các manifest con của chúng; xoá phần còn lại.
#
# Vì sao phải giữ manifest con: buildx đẩy mỗi image thành 1 index có tag + 2 bản không
# tag (manifest amd64 và attestation). Xoá kiểu "mọi bản không tag" sẽ làm hỏng image.
#
#   OWNER=ThuaanNguyeen111 KEEP=10 DRY_RUN=1 bash scripts/ghcr-prune.sh be fe storefront packer
# Cần: gh (GH_TOKEN có quyền packages), docker buildx, jq.
set -euo pipefail
: "${OWNER:?Thiếu OWNER (chủ package trên ghcr)}"
KEEP=${KEEP:-10}

for app in "$@"; do
  pkg="optipackai-$app"
  api="/users/$OWNER/packages/container/$pkg/versions"
  img="ghcr.io/${OWNER,,}/$pkg"

  # id <TAB> digest <TAB> created_at <TAB> tag1,tag2
  versions=$(gh api "$api?per_page=100" --paginate \
    --jq '.[] | [.id, .name, .created_at, (.metadata.container.tags | join(","))] | @tsv')

  keep=$(echo "$versions" | awk -F'\t' '$4 != ""' | sort -t$'\t' -k3,3r |
    awk -F'\t' -v n="$KEEP" 'NR <= n || $4 ~ /(^|,)(latest|[0-9]+\.[0-9]+[^,]*)(,|$)/ { print $2 }')
  if [ -z "$keep" ]; then echo "$pkg: không có bản có tag nào, bỏ qua"; continue; fi

  # Manifest con của bản được giữ. Đọc lỗi thì dừng hẳn: thà không xoá còn hơn xoá nhầm con.
  children=""
  for d in $keep; do
    raw=$(docker buildx imagetools inspect --raw "$img@$d")
    children+=$(jq -r '.manifests[]?.digest' <<< "$raw")$'\n'
  done

  del=$(awk -F'\t' 'NR == FNR { k[$1]; next } !($2 in k) { print $1 }' \
    <(printf '%s\n' $keep $children) <(echo "$versions"))
  echo "$pkg: $(echo "$versions" | grep -c .) bản, giữ $(printf '%s\n' $keep $children | grep -c .), xoá $(echo "$del" | grep -c . || true)"

  for id in $del; do
    if [ -n "${DRY_RUN:-}" ]; then continue; fi
    gh api -X DELETE "$api/$id" --silent
  done
done
