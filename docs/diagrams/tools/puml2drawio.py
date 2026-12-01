"""Convert the project's PlantUML diagrams into native draw.io files (editable shapes, not pictures).

Usage:
  python puml2drawio.py seq   <file.puml> <out.drawio>
  python puml2drawio.py svg   <file.puml> <file.svg> <out.drawio>   # state / architecture: layout taken from PlantUML's SVG

Sequence diagrams are laid out here from the .puml text (only the PlantUML subset used in docs/diagrams/sequence).
State and architecture diagrams reuse PlantUML/Graphviz positions read from the rendered SVG, then become
draw.io vertices and connected edges.
"""
import html
import math
import re
import sys
import xml.etree.ElementTree as ET
from xml.sax.saxutils import quoteattr

FONT = 'fontFamily=Arial;fontSize=11;'
CHAR_W = 5.6          # average Arial 11 px glyph width
LINE_H = 14


def unescape_puml(s):
    s = re.sub(r'<U\+([0-9A-Fa-f]{4})>', lambda m: chr(int(m.group(1), 16)), s)
    return s.replace('\\n', '\n')


def text_w(s):
    return max(len(line) for line in s.split('\n')) * CHAR_W if s else 0


def html_label(s):
    return '<br>'.join(html.escape(line, quote=False) for line in s.split('\n'))


class Doc:
    def __init__(self):
        self.cells = []
        self.n = 2

    def nid(self):
        self.n += 1
        return 'c%d' % self.n

    def vertex(self, x, y, w, h, value, style, parent='1'):
        cid = self.nid()
        self.cells.append('<mxCell id="%s" value=%s style=%s vertex="1" parent="%s"><mxGeometry x="%.1f" y="%.1f" width="%.1f" height="%.1f" as="geometry"/></mxCell>'
                          % (cid, quoteattr(value), quoteattr(style), parent, x, y, w, h))
        return cid

    def edge(self, value, style, src=None, tgt=None, sp=None, tp=None, points=(), offset=None, lx=None):
        cid = self.nid()
        attrs = ''
        if src:
            attrs += ' source="%s"' % src
        if tgt:
            attrs += ' target="%s"' % tgt
        geo = '<mxGeometry%s relative="1" as="geometry">' % ('' if lx is None else ' x="%.1f"' % lx)
        if sp:
            geo += '<mxPoint x="%.1f" y="%.1f" as="sourcePoint"/>' % sp
        if tp:
            geo += '<mxPoint x="%.1f" y="%.1f" as="targetPoint"/>' % tp
        if points:
            geo += '<Array as="points">' + ''.join('<mxPoint x="%.1f" y="%.1f"/>' % p for p in points) + '</Array>'
        if offset:
            geo += '<mxPoint x="%.1f" y="%.1f" as="offset"/>' % offset
        geo += '</mxGeometry>'
        self.cells.append('<mxCell id="%s" value=%s style=%s edge="1" parent="1"%s>%s</mxCell>'
                          % (cid, quoteattr(value), quoteattr(style), attrs, geo))
        return cid

    def text(self, x, y, value, extra='', w=None):
        lines = value.count('<br>') + 1
        w = w if w is not None else text_w(html.unescape(value.replace('<br>', '\n'))) + 8
        return self.vertex(x, y, w, LINE_H * lines + 4, value,
                           'text;html=1;align=left;verticalAlign=top;spacing=2;whiteSpace=nowrap;' + FONT + extra)

    def save(self, path, name):
        body = ''.join(self.cells)
        xml = ('<mxfile host="puml2drawio"><diagram name=%s id="d1"><mxGraphModel grid="0" page="0" math="0" shadow="0">'
               '<root><mxCell id="0"/><mxCell id="1" parent="0"/>%s</root></mxGraphModel></diagram></mxfile>') % (quoteattr(name), body)
        with open(path, 'w', encoding='utf-8') as f:
            f.write(xml)


# ----------------------------------------------------------------------------------------------- sequence

MSG_RE = re.compile(r'^(\[)?\s*([A-Za-z_][\w]*)?\s*(<--|<-|-->>|->>|-->|->)\s*(\])?\s*([A-Za-z_][\w]*)?\s*(?::\s*(.*))?$')


def parse_seq(src):
    title, parts, events = '', [], []
    for raw in src.splitlines():
        line = raw.strip()
        if not line or line.startswith("'") or line.startswith('@') or line.startswith('skinparam') \
                or line.startswith('autonumber') or line.startswith('hide'):
            continue
        m = re.match(r'^title\s+(.*)$', line)
        if m:
            title = unescape_puml(m.group(1))
            continue
        m = re.match(r'^(actor|participant)\s+"([^"]+)"\s+as\s+(\w+)$', line)
        if m:
            parts.append({'kind': m.group(1), 'label': unescape_puml(m.group(2)), 'alias': m.group(3)})
            continue
        m = re.match(r'^(activate|deactivate)\s+(\w+)$', line)
        if m:
            events.append((m.group(1), m.group(2)))
            continue
        m = re.match(r'^(alt|opt|loop|par)\b\s*(.*)$', line)
        if m:
            events.append(('frame', m.group(1), unescape_puml(m.group(2))))
            continue
        m = re.match(r'^else\b\s*(.*)$', line)
        if m:
            events.append(('else', unescape_puml(m.group(1))))
            continue
        if line == 'end':
            events.append(('end',))
            continue
        m = re.match(r'^ref over (\w+)\s*:\s*(.*)$', line)
        if m:
            events.append(('ref', m.group(1), unescape_puml(m.group(2))))
            continue
        m = re.match(r'^note (right|left|over)(?: of)?\s*(\w+)?\s*:\s*(.*)$', line)
        if m:
            events.append(('note', m.group(1), m.group(2), unescape_puml(m.group(3))))
            continue
        m = MSG_RE.match(line)
        if m:
            lb, a, arrow, rb, b, label = m.groups()
            label = unescape_puml(label or '')
            if lb:                      # [-> A   or   [<-- A
                if arrow.startswith('<'):
                    events.append(('msg', a or b, 'LEFT', arrow, label))
                else:
                    events.append(('msg', 'LEFT', a or b, arrow, label))
            elif rb:                    # A ->]
                events.append(('msg', a, 'RIGHT', arrow, label))
            else:
                events.append(('msg', a, b, arrow, label))
            continue
        raise ValueError('unsupported line: %r' % line)
    return title, parts, events


def convert_seq(src, out):
    title, parts, events = parse_seq(src)
    idx = {p['alias']: i for i, p in enumerate(parts)}
    n = len(parts)
    for p in parts:
        p['w'] = max(120, text_w(p['label']) + 24) if p['kind'] == 'participant' else max(50, text_w(p['label']) + 10)

    # numbering
    num = 0
    for k, e in enumerate(events):
        if e[0] == 'msg':
            num += 1
            events[k] = e + ('%d: %s' % (num, e[4]),)

    # horizontal constraints
    # actor drawn at the left border without a lifeline, so it is not counted as a column
    edge_actor = re.search(r"^'\s*drawio-edge-actor:\s*(.+?)\s*$", src, re.M)
    left_x = 30 if edge_actor else 4
    left_margin = 70 if edge_actor else 30
    xs = [0.0] * n
    xs[0] = left_margin + parts[0]['w'] / 2
    for i in range(1, n):
        xs[i] = xs[i - 1] + parts[i - 1]['w'] / 2 + 20 + parts[i]['w'] / 2
    cons = []
    last_msg_target = None
    for e in events:
        if e[0] == 'msg':
            a, b = e[1], e[2]
            w = text_w(e[5])
            if a not in ('LEFT', 'RIGHT') and b not in ('LEFT', 'RIGHT'):
                i, j = sorted((idx[a], idx[b]))
                if i == j:
                    if i + 1 < n:
                        cons.append((i, i + 1, w + 50))
                else:
                    cons.append((i, j, w + 36))
                last_msg_target = b
            else:
                last_msg_target = a if b in ('LEFT', 'RIGHT') else b
        elif e[0] == 'note' and e[1] == 'right':
            who = e[2] or last_msg_target
            i = idx[who]
            if i + 1 < n:
                cons.append((i, i + 1, text_w(e[3]) + 36))
        elif e[0] == 'frame':
            pass
    for _ in range(3):
        for i, j, need in sorted(cons, key=lambda c: c[1] - c[0]):
            gap = xs[j] - xs[i]
            if gap < need:
                d = need - gap
                for k in range(j, n):
                    xs[k] += d
    # arrows from the left border: the label must fit between the border and the target lifeline
    for e in events:
        if e[0] == 'msg' and 'LEFT' in (e[1], e[2]):
            short = text_w(e[5]) + 24 + left_x - xs[idx[e[2] if e[1] == 'LEFT' else e[1]]]
            if short > 0:
                xs = [v + short for v in xs]
    right_edge = xs[-1] + parts[-1]['w'] / 2 + 40
    for e in events:
        if e[0] == 'msg' and e[2] == 'RIGHT':
            right_edge = max(right_edge, xs[idx[e[1]]] + text_w(e[5]) + 60)
        if e[0] == 'note' and e[1] == 'right':
            pass

    d = Doc()
    top = 10
    head_h = 40
    y = top + head_h + 24
    msg_cells = []
    frames = []           # stack
    done_frames = []
    act = {p['alias']: [] for p in parts}   # stack of start y
    bars = []
    last_line_y = None
    last_target = None

    def active_x(alias, toward_x):
        i = idx[alias]
        depth = len(act[alias])
        if depth == 0:
            return xs[i]
        off = 5 + (depth - 1) * 5
        return xs[i] + (off if toward_x > xs[i] else -off + (depth - 1) * 10 * 0)

    def note_range(x0, x1):
        for f in frames:
            f['lo'] = min(f['lo'], x0)
            f['hi'] = max(f['hi'], x1)

    for e in events:
        kind = e[0]
        if kind == 'msg':
            _, a, b, arrow, _, label = e
            lines = label.count('\n') + 1
            dashed = arrow.startswith('--') or arrow.startswith('<--')
            open_head = dashed or arrow.endswith('>>')
            style = 'html=1;verticalAlign=bottom;labelBackgroundColor=#ffffff;rounded=0;' + FONT + \
                    ('dashed=1;' if dashed else '') + ('endArrow=open;endFill=0;' if open_head else 'endArrow=block;endFill=1;')
            if a == b:
                x = xs[idx[a]]
                y0 = y + 14
                x0 = x + 5 * max(1, len(act[a]))
                lh = LINE_H * lines + 4
                d.text(x0 + 36, y0 + 10 - lh / 2, html_label(label))
                d.edge('', style.replace('verticalAlign=bottom;', ''), sp=(x0, y0), tp=(x0, y0 + 20), points=[(x0 + 30, y0), (x0 + 30, y0 + 20)])
                note_range(x - 50, x0 + 46 + text_w(label))
                last_line_y = y0 + 20
                y = y0 + 20 + max(16, lh / 2)
            else:
                y0 = y + LINE_H * lines + 8
                ax = left_x if a == 'LEFT' else (right_edge if a == 'RIGHT' else None)
                bx = left_x if b == 'LEFT' else (right_edge if b == 'RIGHT' else None)
                if ax is None:
                    ax = active_x(a, bx if bx is not None else xs[idx[b]])
                if bx is None:
                    bx = active_x(b, ax)
                d.edge(html_label(label), style + 'align=left;', sp=(ax, y0), tp=(bx, y0),
                       lx=-1 if ax < bx else 1, offset=(14, 0))   # align=left anchors the label's left edge
                # frames reach past the lifeline so frame/else labels clear the activation bars
                lo = min(ax, bx) if 'LEFT' in (a, b) else min(xs[idx[a]] if a != 'RIGHT' else 1e9, xs[idx[b]] if b != 'RIGHT' else 1e9) - 50
                hi = max(ax, bx) if 'RIGHT' in (a, b) else max(xs[idx[a]] if a != 'LEFT' else -1e9, xs[idx[b]] if b != 'LEFT' else -1e9) + 20
                note_range(lo, hi)
                last_line_y = y0
                y = y0 + 14
            last_target = b if b not in ('LEFT', 'RIGHT') else a
        elif kind == 'activate':
            act[e[1]].append(last_line_y if last_line_y is not None else y)
        elif kind == 'deactivate':
            if act[e[1]]:
                y_start = act[e[1]].pop()
                depth = len(act[e[1]])
                bars.append((e[1], depth, y_start, max(y - 6, y_start + 10)))
        elif kind == 'frame':
            frames.append({'kind': e[1], 'cond': e[2], 'top': y, 'elses': [], 'lo': 1e9, 'hi': -1e9, 'depth': len(frames)})
            y += 26
        elif kind == 'else':
            f = frames[-1]
            f['elses'].append((y + 2, e[1]))
            y += 26
        elif kind == 'end':
            f = frames.pop()
            f['bottom'] = y + 2
            pad = 12
            f['lo'] -= pad
            f['hi'] += pad
            need = text_w('[' + f['cond'] + ']') + 70
            for _, c in f['elses']:
                need = max(need, text_w('[' + c + ']') + 20)
            if f['hi'] - f['lo'] < need:
                f['hi'] = f['lo'] + need
            if frames:
                frames[-1]['lo'] = min(frames[-1]['lo'], f['lo'])
                frames[-1]['hi'] = max(frames[-1]['hi'], f['hi'])
            done_frames.append(f)
            y += 14
        elif kind == 'ref':
            i = idx[e[1]]
            w = max(parts[i]['w'] + 30, text_w(e[2]) + 30)
            x0 = xs[i] - w / 2
            fid = d.vertex(x0, y, w, 44, 'ref', 'shape=umlFrame;whiteSpace=wrap;html=1;pointerEvents=0;width=36;height=18;fillColor=#ffffff;fontStyle=1;' + FONT)
            d.vertex(x0 + 4, y + 20, w - 8, 20, html_label(e[2]), 'text;html=1;align=center;verticalAlign=middle;fillColor=#ffffff;' + FONT)
            note_range(x0, x0 + w)
            y += 52
        elif kind == 'note':
            side, who, txt = e[1], e[2] or last_target, e[3]
            i = idx[who]
            lines = txt.count('\n') + 1
            w = text_w(txt) + 20
            h = LINE_H * lines + 12
            if side == 'right':
                x0 = xs[i] + 14
            elif side == 'left':
                x0 = xs[i] - 14 - w
            else:
                x0 = xs[i] - w / 2
            d.vertex(x0, y, w, h, html_label(txt), 'shape=note;whiteSpace=wrap;html=1;size=10;align=left;spacingLeft=4;' + FONT)
            note_range(x0, x0 + w)
            y += h + 8

    bottom = y + 20
    # frames first so they sit behind messages: insert at front of the cell list
    frame_cells = []
    dd = Doc()
    dd.n = 100000
    for f in sorted(done_frames, key=lambda f: f['depth']):
        w = f['hi'] - f['lo']
        h = f['bottom'] - f['top']
        dd.vertex(f['lo'], f['top'], w, h, f['kind'],
                  'shape=umlFrame;whiteSpace=wrap;html=1;pointerEvents=0;width=44;height=18;fillColor=none;' + FONT)
        if f['cond']:
            t = '[' + f['cond'] + ']'
            cx = max((f['lo'] + f['hi']) / 2, f['lo'] + 52 + text_w(t) / 2)
            dd.text(cx - text_w(t) / 2 - 4, f['top'] + 2, html_label(t), 'align=center;fillColor=#ffffff;')
        for ey, c in f['elses']:
            dd.edge('', 'endArrow=none;dashed=1;dashPattern=1 3;html=1;rounded=0;', sp=(f['lo'], ey), tp=(f['hi'], ey))
            t = '[' + (c or 'else') + ']'
            dd.text((f['lo'] + f['hi']) / 2 - text_w(t) / 2 - 4, ey + 2, html_label(t), 'align=center;fillColor=#ffffff;')
    frame_cells = dd.cells

    life = Doc()
    life.n = 200000
    for i, p in enumerate(parts):
        w = p['w']
        if p['kind'] == 'actor':
            style = ('shape=umlLifeline;participant=umlActor;perimeter=lifelinePerimeter;whiteSpace=nowrap;html=1;container=0;collapsible=0;'
                     'recursiveResize=0;verticalAlign=top;spacingTop=36;labelBackgroundColor=#ffffff;outlineConnect=0;size=40;' + FONT)
            life.vertex(xs[i] - 10, top, 20, bottom - top, html_label(p['label']), style)
        else:
            style = ('shape=umlLifeline;perimeter=lifelinePerimeter;whiteSpace=wrap;html=1;container=0;collapsible=0;recursiveResize=0;'
                     'outlineConnect=0;size=%d;' % head_h + FONT)
            life.vertex(xs[i] - w / 2, top, w, bottom - top, html_label(p['label']), style)
    for alias, depth, y0, y1 in bars:
        x = xs[idx[alias]] - 5 + depth * 5
        life.vertex(x, y0, 10, y1 - y0, '', 'html=1;points=[];perimeter=orthogonalPerimeter;rounded=0;fillColor=#ffffff;')
    if edge_actor:
        life.vertex(left_x - 10, top, 20, 40, html.escape(edge_actor.group(1)),
                    'shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top;html=1;outlineConnect=0;' + FONT)

    d.cells = life.cells + frame_cells + d.cells
    d.save(out, title or 'sequence')


# ----------------------------------------------------------------------------------------------- svg-based

SVG_NS = '{http://www.w3.org/2000/svg}'
XLINK = '{http://www.w3.org/1999/xlink}href'


def path_points(dstr):
    nums = [float(v) for v in re.findall(r'-?\d+(?:\.\d+)?', dstr)]
    cmds = re.findall(r'[MLCQ]', dstr)
    pts = list(zip(nums[0::2], nums[1::2]))
    # keep on-curve points only: M point, then for C every 3rd point, for L every point
    out = [pts[0]]
    k = 1
    for c in cmds[1:]:
        if c == 'C':
            out.append(pts[k + 2]); k += 3
        elif c == 'Q':
            out.append(pts[k + 1]); k += 2
        else:
            out.append(pts[k]); k += 1
    return out


def convert_svg(puml_src, svg_path, out):
    m = re.search(r'skinparam dpi (\d+)', puml_src)
    f = (int(m.group(1)) / 96.0) if m else 1.0
    is_state = '@startuml state' in puml_src or 'data-diagram-type="STATE"' in open(svg_path, encoding='utf-8').read()
    tree = ET.parse(svg_path)
    root = tree.getroot()
    d = Doc()
    boxes = []     # (x, y, w, h, cell_id, area)

    def S(v):
        return float(v) / f

    def texts_of(g):
        res = []
        for t in g.iter(SVG_NS + 'text'):
            s = ''.join(t.itertext())
            if not s.strip() or t.get('fill', '').upper() in ('#FFF', '#FFFFFF', 'WHITE'):
                continue
            res.append({'s': s, 'x': S(t.get('x')), 'y': S(t.get('y')), 'size': S(t.get('font-size', '13')),
                        'bold': t.get('font-weight') == '700', 'len': S(t.get('textLength', '0') or 0)})
        return res

    title_cell = None
    top_g = root.find(SVG_NS + 'g')
    children = list(top_g)
    i = 0
    clusters, entities = [], []
    while i < len(children):
        el = children[i]
        tag = el.tag.replace(SVG_NS, '')
        cls = el.get('class', '')
        if tag == 'g' and cls == 'title':
            t = texts_of(el)[0]
            title_cell = (t['s'], t['x'], t['y'], t['len'])
        elif tag == 'g' and cls == 'cluster':
            clusters.append(el)
        elif tag == 'g' and cls in ('entity',):
            entities.append(el)
        elif tag == 'g' and cls in ('start_entity', 'end_entity'):
            e = el.findall(SVG_NS + 'ellipse')
            cx, cy, r = S(e[0].get('cx')), S(e[0].get('cy')), S(e[0].get('rx'))
            if cls == 'start_entity':
                cid = d.vertex(cx - r, cy - r, 2 * r, 2 * r, '', 'ellipse;html=1;shape=startState;fillColor=#222222;strokeColor=#222222;')
            else:
                cid = d.vertex(cx - r, cy - r, 2 * r, 2 * r, '', 'ellipse;html=1;shape=endState;fillColor=#222222;strokeColor=#222222;')
            boxes.append((cx - r, cy - r, 2 * r, 2 * r, cid))
        elif tag == 'rect' and is_state:
            # loose state box followed by its text
            x, y, w, h = S(el.get('x')), S(el.get('y')), S(el.get('width')), S(el.get('height'))
            label = ''
            if i + 1 < len(children) and children[i + 1].tag == SVG_NS + 'text':
                label = ''.join(children[i + 1].itertext())
                i += 1
            cid = d.vertex(x, y, w, h, html.escape(label),
                           'rounded=1;arcSize=20;whiteSpace=wrap;html=1;fillColor=#ffffff;strokeColor=#000000;' + FONT)
            boxes.append((x, y, w, h, cid))
        elif tag == 'g' and cls == 'note':
            pass
        i += 1

    # notes in state diagrams are drawn as loose path + text: handle <g class="note"> if present
    for g in top_g.iter(SVG_NS + 'g'):
        if g.get('class') == 'note' or (g.get('class') == 'entity' and g.find(SVG_NS + 'path') is not None and is_state):
            pass

    for g in clusters:
        r = g.find(SVG_NS + 'rect')
        x, y, w, h = S(r.get('x')), S(r.get('y')), S(r.get('width')), S(r.get('height'))
        t = texts_of(g)
        d.cells.insert(0, '')   # placeholder to keep clusters behind; replaced below
        d.cells.pop(0)
        cid = d.vertex(x, y, w, h, '<b>%s</b>' % html.escape(t[0]['s']) if t else '',
                       'rounded=1;arcSize=2;whiteSpace=wrap;html=1;verticalAlign=top;fillColor=#ffffff;strokeColor=#444444;fontColor=#222222;fontFamily=Arial;fontSize=13;')
        # move cluster cell to the front so it renders behind
        d.cells.insert(0, d.cells.pop())

    for g in entities:
        if g.get('data-qualified-name', '').startswith('GMN'):
            continue   # state-diagram note: drawn by the note loop below
        shape = g.find(SVG_NS + 'rect')
        path = g.find(SVG_NS + 'path')
        if shape is not None:
            x, y, w, h = S(shape.get('x')), S(shape.get('y')), S(shape.get('width')), S(shape.get('height'))
            base = 'rounded=1;arcSize=6;whiteSpace=wrap;html=1;fillColor=#ffffff;strokeColor=#444444;fontColor=#222222;'
        else:
            pts = path_points(path.get('d'))
            xs_ = [p[0] for p in pts]; ys_ = [p[1] for p in pts]
            x, y = S(min(xs_)), S(min(ys_))
            w, h = S(max(xs_)) - x, S(max(ys_)) - y
            base = 'shape=cylinder3;boundedLbl=1;backgroundOutline=1;size=8;whiteSpace=wrap;html=1;fillColor=#ffffff;strokeColor=#444444;fontColor=#222222;'
        ts = texts_of(g)
        if ts:
            h = max(h, max(t['y'] for t in ts) + 6 - y)   # cylinder bbox from the path can stop above the caption
            first_top = min(t['y'] - t['size'] for t in ts)
            lab = '<br>'.join(('<b>%s</b>' if t['bold'] else '<span style="font-size:%dpx">%s</span>' % (round(t['size']), '%s')) % html.escape(t['s'])
                              if t['bold'] else '<span style="font-size:%dpx">%s</span>' % (round(t['size']), html.escape(t['s'])) for t in ts)
            style = base + 'verticalAlign=top;spacingTop=%.1f;fontFamily=Arial;fontSize=13;' % max(0.0, first_top - y - 2)
        else:
            lab, style = '', base
        cid = d.vertex(x, y, w, h, lab, style)
        boxes.append((x, y, w, h, cid))
        for im in g.findall(SVG_NS + 'image'):
            href = im.get(XLINK) or im.get('href') or ''
            mm = re.match(r'data:image/(\w+);base64,(.*)', href, re.S)
            if mm:
                d.vertex(S(im.get('x')), S(im.get('y')), S(im.get('width')), S(im.get('height')), '',
                         'shape=image;verticalLabelPosition=bottom;aspect=fixed;imageAspect=0;image=data:image/%s,%s;' % (mm.group(1), mm.group(2)))

    # state-diagram notes: <path> + text pairs not in groups are rare here; handled as note groups by PlantUML
    for g in top_g.iter(SVG_NS + 'g'):
        if g.get('class') == 'note' or (g.get('data-qualified-name', '').startswith('GMN')):
            ts = texts_of(g)
            p = g.find(SVG_NS + 'path')
            if p is None or not ts:
                continue
            # the note path also holds its pointer tail, so size the box from the text instead
            x = min(t['x'] for t in ts) - 8
            y = min(t['y'] - t['size'] for t in ts) - 6
            w = max(t['len'] for t in ts) + 24
            h = LINE_H * len(ts) + 14
            nid = d.vertex(x, y, w, h, '<br>'.join(html.escape(t['s']) for t in ts),
                           'shape=note;whiteSpace=wrap;html=1;size=10;align=left;spacingLeft=6;fillColor=#FEFFDD;strokeColor=#181818;' + FONT)
            cx, cy = x + w / 2, y + h / 2
            near = min(boxes, key=lambda b: math.hypot(b[0] + b[2] / 2 - cx, b[1] + b[3] / 2 - cy))
            d.edge('', 'endArrow=none;dashed=1;html=1;rounded=0;', src=nid, tgt=near[4])

    def box_for(pt):
        best = None
        for (x, y, w, h, cid) in boxes:
            dx = max(x - pt[0], 0, pt[0] - (x + w))
            dy = max(y - pt[1], 0, pt[1] - (y + h))
            dist = math.hypot(dx, dy)
            if best is None or dist < best[0] or (dist == best[0] and w * h < best[2]):
                best = (dist, (x, y, w, h, cid), w * h)
        return best[1]

    pending = []
    for g in top_g.iter(SVG_NS + 'g'):
        if g.get('class') != 'link':
            continue
        p = g.find(SVG_NS + 'path')
        if p is None:
            continue
        pts = [(S(a), S(b)) for a, b in path_points(p.get('d'))]
        heads = g.findall(SVG_NS + 'polygon')
        dashed = 'dasharray' in (p.get('style') or '')
        head_at_start = False
        if heads:
            hp = [float(v) for v in re.findall(r'-?\d+(?:\.\d+)?', heads[0].get('points'))]
            hx = sum(hp[0::2]) / len(hp[0::2]) / f
            hy = sum(hp[1::2]) / len(hp[1::2]) / f
            head_at_start = math.hypot(hx - pts[0][0], hy - pts[0][1]) < math.hypot(hx - pts[-1][0], hy - pts[-1][1])
        if head_at_start:
            pts = pts[::-1]
        sb, tb = box_for(pts[0]), box_for(pts[-1])

        def rel(b, pt):
            x, y, w, h, _ = b
            return (min(1, max(0, (pt[0] - x) / w)), min(1, max(0, (pt[1] - y) / h)))
        ex, ey = rel(sb, pts[0])
        nx, ny = rel(tb, pts[-1])
        ts = texts_of(g)
        label = '<br>'.join(html.escape(t['s']) for t in ts)
        style = ('html=1;rounded=0;endArrow=%s;endFill=%d;strokeColor=#000000;labelBackgroundColor=#ffffff;' % (('open', 0) if dashed or not is_state else ('open', 0))
                 + ('dashed=1;' if dashed else '') + ('curved=1;' if is_state else 'edgeStyle=none;')
                 + 'exitX=%.3f;exitY=%.3f;exitDx=0;exitDy=0;entryX=%.3f;entryY=%.3f;entryDx=0;entryDy=0;' % (ex, ey, nx, ny)
                 + ('fontFamily=Arial;fontSize=11;' if is_state else 'fontFamily=Arial;fontSize=11;fontColor=#222222;'))
        if not heads:
            style = style.replace('endArrow=open', 'endArrow=none')
        if not is_state:
            style = style.replace('strokeColor=#000000', 'strokeColor=#444444')
        offset = None
        if ts:
            lx = sum(t['x'] + t['len'] / 2 for t in ts) / len(ts)
            ly = sum(t['y'] - t['size'] * 0.35 for t in ts) / len(ts)
            # midpoint of the polyline as draw.io places edge labels at the route middle
            seg = [math.dist(pts[k], pts[k + 1]) for k in range(len(pts) - 1)]
            half, acc, mx, my = sum(seg) / 2, 0.0, pts[0][0], pts[0][1]
            for k, sl in enumerate(seg):
                if acc + sl >= half and sl > 0:
                    t_ = (half - acc) / sl
                    mx = pts[k][0] + (pts[k + 1][0] - pts[k][0]) * t_
                    my = pts[k][1] + (pts[k + 1][1] - pts[k][1]) * t_
                    break
                acc += sl
            offset = (lx - mx, ly - my)
            lw = max(t['len'] for t in ts)
            lh = sum(t['size'] * 1.25 for t in ts)
            pending.append([label, style, sb[4], tb[4], pts[1:-1], offset, (mx, my), (lx, ly), lw, lh])
            continue
        d.edge(label, style, src=sb[4], tgt=tb[4], points=pts[1:-1], offset=offset)

    # State edges are curved, so Graphviz's label spot can sit far from draw.io's route: prefer the mid-edge
    # label, but keep Graphviz's spot (collision-free by construction) when the mid-edge one would hit another label.
    def hit(a, b):
        return abs(a[0] - b[0]) * 2 < a[2] + b[2] and abs(a[1] - b[1]) * 2 < a[3] + b[3]
    chosen = [None] * len(pending)
    for k, e in enumerate(pending):
        far = math.hypot(*e[5]) > 40
        if not (is_state and far):
            chosen[k] = (e[7][0], e[7][1], e[8], e[9])
    for k, e in enumerate(pending):
        if chosen[k]:
            continue
        mid = (e[6][0], e[6][1], e[8], e[9])
        others = [chosen[j] or (pending[j][7][0], pending[j][7][1], pending[j][8], pending[j][9])
                  for j in range(len(pending)) if j != k]
        if any(hit(mid, o) for o in others):
            chosen[k] = (e[7][0], e[7][1], e[8], e[9])
        else:
            chosen[k] = mid
            e[5] = None
    for e in pending:
        d.edge(e[0], e[1], src=e[2], tgt=e[3], points=e[4], offset=e[5])

    if title_cell:
        s, x, y, ln = title_cell
        d.vertex(x - 10, y - 26 / f * f * 0 - 22, ln + 20, 24, '<b>%s</b>' % html.escape(s),
                 'text;html=1;align=center;verticalAlign=middle;fontFamily=Arial;fontSize=%d;' % (14 if is_state else 13))
    d.save(out, title_cell[0] if title_cell else 'diagram')


if __name__ == '__main__':
    mode = sys.argv[1]
    src = open(sys.argv[2], encoding='utf-8').read()
    if mode == 'seq':
        convert_seq(src, sys.argv[3])
    else:
        convert_svg(src, sys.argv[3], sys.argv[4])
    print('wrote', sys.argv[-1])
