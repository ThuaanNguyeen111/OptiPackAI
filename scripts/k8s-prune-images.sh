#!/usr/bin/env bash
# Dọn image optipackai cũ trên node k3s: giữ image của bản đang chạy + KEEP bản deploy
# trước đó của mỗi deployment (theo lịch sử ReplicaSet), để `kubectl rollout undo` về các
# bản đó khỏi tải lại từ ghcr. Image khác (redis, hệ thống k3s, ingress) không đụng tới.
#
#   bash scripts/k8s-prune-images.sh [KEEP=3]
#   DRY_RUN=1 bash scripts/k8s-prune-images.sh   # chỉ in ra, không xoá
set -euo pipefail
KEEP=${1:-3}
NS=${NS:-optipackai}
# Mặc định crictl chỉ chờ 2s, xoá nhiều image sẽ báo DeadlineExceeded.
cri() { k3s crictl -t 120s "$@"; }

# "<deployment> <revision> <image...>" → image của KEEP+1 revision mới nhất mỗi deployment.
keep_refs=$(kubectl -n "$NS" get rs -o jsonpath='{range .items[*]}{.metadata.ownerReferences[0].name}{" "}{.metadata.annotations.deployment\.kubernetes\.io/revision}{" "}{.spec.template.spec.containers[*].image}{"\n"}{end}' |
  sort -k1,1 -k2,2nr |
  awk -v n=$((KEEP + 1)) '++seen[$1] <= n { for (i = 3; i <= NF; i++) print $i }')

# Đổi tên → ID. Giữ cả ID mà container nào đó đang dùng, phòng tên image lệch cách viết.
images=$(cri images --no-trunc | awk 'NR > 1 { print $1 ":" $2, $3 }')
keep_ids=$( {
  awk 'NR == FNR { k[$1]; next } $1 in k { print $2 }' <(echo "$keep_refs") <(echo "$images")
  cri ps -a --no-trunc | awk 'NR > 1 { print $2 }'
} | sort -u)
[ -n "$keep_ids" ] || { echo "Không xác định được image đang dùng, không xoá gì" >&2; exit 1; }

# Xoá theo ID (mọi tag của ID đó) nên chỉ xoá ID không có tag nào cần giữ.
del_ids=$(echo "$images" | awk '$1 ~ /\/optipackai-/ { print $2 }' | sort -u | grep -vxF -f <(echo "$keep_ids") || true)
for id in $del_ids; do
  if [ -n "${DRY_RUN:-}" ]; then echo "sẽ xoá $id"; else cri rmi "$id" >/dev/null; fi
done
echo "Image cũ đã xoá: $(echo "$del_ids" | grep -c . || true); giữ bản đang chạy + $KEEP bản trước mỗi app"
