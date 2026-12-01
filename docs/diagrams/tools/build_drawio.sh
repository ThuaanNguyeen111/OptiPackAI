#!/usr/bin/env bash
# Rebuild Thi's draw.io diagrams from the .puml sources, then export PNG with draw.io desktop.
# Needs: python, Java + plantuml.jar (state/architecture layout), draw.io desktop.
#   JAVA=... PLANTUML=... DRAWIO=... bash docs/diagrams/tools/build_drawio.sh
set -euo pipefail
cd "$(dirname "$0")/.."
JAVA=${JAVA:-java}
PLANTUML=${PLANTUML:-plantuml.jar}
DRAWIO=${DRAWIO:-"$LOCALAPPDATA/Programs/draw.io/draw.io.exe"}
TMP=$(mktemp -d)

SEQ="write_status_back_aurelle place_order_aurelle view_history_export_csv receive_aurelle_webhook assign_sku_to_bin
     connect_marketplace_shop push_stock_aurelle cancel_order_aurelle request_return_aurelle send_notification"
STATE="state_diagram state_order_group state_shipment state_return"

mkdir -p sequence/drawio state/drawio architecture/drawio
for n in $SEQ; do
  python tools/puml2drawio.py seq "sequence/$n.puml" "sequence/drawio/$n.drawio"
done
"$JAVA" -jar "$PLANTUML" -charset UTF-8 -tsvg -o "$TMP" state/*.puml architecture/general_architecture_diagram.puml
for n in $STATE; do
  python tools/puml2drawio.py svg "state/$n.puml" "$TMP/$n.svg" "state/drawio/$n.drawio"
done
python tools/puml2drawio.py svg architecture/general_architecture_diagram.puml "$TMP/general_architecture_diagram.svg" \
  architecture/drawio/general_architecture_diagram.drawio

for f in sequence/drawio/*.drawio state/drawio/*.drawio architecture/drawio/general_architecture_diagram.drawio; do
  "$DRAWIO" -x -f png -s 2 -b 10 -o "${f%.drawio}.png" "$f"
done
rm -rf "$TMP"
