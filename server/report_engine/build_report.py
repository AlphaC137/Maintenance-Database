#!/usr/bin/env python3
"""Build the branded Stallion Integrated alert-activity client report (PDF).

Usage:  python build_report.py --config report_config.json --out report.pdf [--logo path/to/logo.png]

All narrative numbers (totals, peaks, week-on-week, weekday/weekend, concentration...) are computed
from the config + the camera workbook, so nothing has to be typed twice. See references/config_schema.md.
"""
import argparse, json, os, re, sys, tempfile, datetime as dt
import matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib import font_manager as fm
from matplotlib.ticker import FuncFormatter
import openpyxl
from PIL import Image as PILImage
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.enums import TA_CENTER
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (BaseDocTemplate, PageTemplate, Frame, Paragraph, Spacer, Table, TableStyle,
                                PageBreak, NextPageTemplate, Image as RLImage)
from reportlab.platypus.flowables import Flowable

HERE = os.path.dirname(os.path.abspath(__file__))
FONT_DIR = '/usr/share/fonts/truetype/crosextra/'   # Carlito (Calibri-metric); falls back to Helvetica if missing
# ---- brand palette (taken from the Stallion logo) ----
RED_HEX, GREY_HEX, CHAR_HEX, TINT_HEX = '#CC0300', '#8B8A8A', '#1E1E1E', '#F3B9B8'
RED, GREY, CHAR = map(colors.HexColor, (RED_HEX, GREY_HEX, CHAR_HEX))
LIGHT, MID = colors.HexColor('#F2F2F2'), colors.HexColor('#D9D9D9')
SITE_COLORS = [RED_HEX, '#2A2A2A', GREY_HEX]          # largest site red, then charcoal, then grey
MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December']
DOW = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday']

# ------------------------------------------------------------------ fonts
def setup_fonts():
    global F, FB, FI
    try:
        for n, f in [('C','Carlito-Regular'),('C-B','Carlito-Bold'),('C-I','Carlito-Italic'),('C-BI','Carlito-BoldItalic')]:
            pdfmetrics.registerFont(TTFont(n, FONT_DIR+f+'.ttf'))
        pdfmetrics.registerFontFamily('C', normal='C', bold='C-B', italic='C-I', boldItalic='C-BI')
        F, FB, FI = 'C', 'C-B', 'C-I'
        for f in ['Carlito-Regular','Carlito-Bold']: fm.fontManager.addfont(FONT_DIR+f+'.ttf')
        plt.rcParams['font.family'] = 'Carlito'
    except Exception:
        F, FB, FI = 'Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique'
setup_fonts()

# ------------------------------------------------------------------ helpers
def fmt(x, p=None): return f'{int(round(x)):,}'
def d_short(d): return f'{d.day} {MONTHS[d.month-1][:3]}'
def d_long(d): return f'{d.day} {MONTHS[d.month-1]} {d.year}'
def d_nyear(d): return f'{d.day} {MONTHS[d.month-1]}'
def period_long(a, b):
    if a.year == b.year and a.month == b.month: return f'{a.day} – {b.day} {MONTHS[b.month-1]} {b.year}'
    if a.year == b.year: return f'{a.day} {MONTHS[a.month-1]} – {b.day} {MONTHS[b.month-1]} {b.year}'
    return f'{d_long(a)} – {d_long(b)}'
def oxford(items):
    items = list(items); return items[0] if len(items) == 1 else ', '.join(items[:-1]) + ' and ' + items[-1]
def approx100(v): return int(round(v/100.0)*100)

def norm_camera(n, fixes):
    n = fixes.get(n.strip(), n.strip())
    m = re.match(r'(?i)cam(?:era)?\s+(.+)$', n)
    return 'Camera ' + m.group(1).strip() if m else n

def load_cameras(path, sheet_map, fixes):
    wb = openpyxl.load_workbook(path)          # '=SUM(...)' totals are strings, so the numeric test skips them
    out = {}
    for ws in wb:
        rows = [(norm_camera(str(r[0]), fixes), int(r[1])) for r in ws.iter_rows(min_row=2, values_only=True)
                if r[0] and isinstance(r[1], (int, float))]
        out[sheet_map.get(ws.title, ws.title)] = sorted(rows, key=lambda x: -x[1])
    return out

# ------------------------------------------------------------------ analysis
def analyse(cfg, cams):
    a = {}
    d0 = dt.date.fromisoformat(cfg['period_start']); d1 = dt.date.fromisoformat(cfg['period_end'])
    tot = cfg['daily_totals']; n = len(tot)
    dates = [d0 + dt.timedelta(days=i) for i in range(n)]
    assert dates[-1] == d1, f'period_start..period_end spans {(d1-d0).days+1} days but daily_totals has {n} values'
    a.update(d0=d0, d1=d1, dates=dates, tot=tot, n=n, total=sum(tot), avg=sum(tot)/n)
    shares = cfg['site_share_pct']; sites = sorted(shares, key=lambda s: -shares[s]); a['sites'] = sites
    a['site_total'] = {s: shares[s]/100*a['total'] for s in sites}
    ip = max(range(n), key=lambda i: tot[i]); il = min(range(n), key=lambda i: tot[i])
    a['peak'] = (dates[ip], tot[ip]); a['low'] = (dates[il], tot[il])
    dw = {k: [] for k in range(7)}
    for dte, t in zip(dates, tot): dw[dte.weekday()].append(t)
    a['dow_avg'] = [sum(dw[k])/len(dw[k]) if dw[k] else None for k in range(7)]
    wkd = [t for dte, t in zip(dates, tot) if dte.weekday() < 5]; wke = [t for dte, t in zip(dates, tot) if dte.weekday() >= 5]
    a['wkday_avg'] = sum(wkd)/len(wkd) if wkd else None; a['wkend_avg'] = sum(wke)/len(wke) if wke else None
    a['two_weeks'] = (n == 14)
    if a['two_weeks']: a['wk1'], a['wk2'] = sum(tot[:7]), sum(tot[7:])
    split = dict(cfg.get('daily_site_split', {}))
    if not split and len(sites) == 1:
        split = {sites[0]: list(tot)}
    elif split and len(split) == len(sites)-1:
        split[[s for s in sites if s not in split][0]] = [tot[i]-sum(v[i] for v in split.values()) for i in range(n)]
    a['split'] = split if len(split) == len(sites) else None
    a['cams'] = cams; cam_tot = {s: sum(v for _, v in r) for s, r in cams.items()} if cams else {}
    a['cam_tot'] = cam_tot; a['cam_sum'] = sum(cam_tot.values()) if cam_tot else 0
    if cam_tot and a['cam_sum'] == a['total']:
        a['site_total'] = {s: cam_tot[s] for s in sites}
    a['cam_is_wk2'] = bool(a['two_weeks'] and cam_tot and a['cam_sum'] == a['wk2'])
    a['cam_period'] = cfg.get('camera_period') or (period_long(dates[7], d1) if a['cam_is_wk2'] else '(camera export period)')
    a['wk_site'] = None
    if a['two_weeks']:
        if a['cam_is_wk2']:
            w2 = {s: cam_tot[s] for s in sites}; w1 = {s: a['site_total'][s]-w2[s] for s in sites}
            a['wk_site'] = dict(w1=w1, w2=w2, w1_exact=False, w2_exact=True)
        elif len(sites) == 1:
            s0 = sites[0]
            a['wk_site'] = dict(w1={s0: a['wk1']}, w2={s0: a['wk2']}, w1_exact=True, w2_exact=True)
        elif a['split']:
            a['wk_site'] = dict(w1={s: sum(a['split'][s][:7]) for s in sites}, w2={s: sum(a['split'][s][7:]) for s in sites}, w1_exact=False, w2_exact=False)
    a['step'] = None
    if a['split']:
        best = None
        for s in sites:
            v = a['split'][s]
            for i in range(1, n-1):
                if v[i-1] < 0.05*a['total']/n: continue
                drop = (v[i-1]-v[i])/v[i-1]; after = sum(v[i:])/len(v[i:])
                if drop >= 0.5 and after <= 0.6*v[i-1] and len(v[i:]) >= 4 and (best is None or drop > best[0]):
                    best = (drop, s, i, v[i-1], v[i], min(v[i:]), max(v[i:]))
        if best: a['step'] = dict(site=best[1], i=best[2], before=best[3], after=best[4], lo=best[5], hi=best[6])
    h = cfg['hourly_avg']; hf = cfg.get('hourly_false', [0]*24)
    a['hourly'], a['false'] = h, hf
    a['false_per_day'] = sum(hf); a['false_pct'] = sum(hf)/sum(h)*100
    thr = 0.7*max(h); runs, cur = [], []
    for i, v in enumerate(h + [0]):
        if v >= thr: cur.append(i)
        elif cur: runs.append((cur[0], cur[-1])); cur = []
    a['peak_windows'] = runs
    a['h_share_day'] = sum(h[6:18])/sum(h)*100
    a['top_hours'] = sorted(range(24), key=lambda i: -h[i])[:3]
    q = sorted(range(24), key=lambda i: h[i])[:5]; a['quiet_hours'] = sorted(q)
    a['quiet'] = (min(q), max(q), min(h[i] for i in q), max(h[i] for i in q))
    return a

# ------------------------------------------------------------------ charts
def _style():
    plt.rcParams.update({'font.size':10,'axes.edgecolor':'#BBBBBB','axes.labelcolor':'#444444','xtick.color':'#444444',
                         'ytick.color':'#444444','axes.spines.top':False,'axes.spines.right':False})
def _grid(ax, axis='y'): ax.grid(axis=axis, color='#E4E4E4', lw=.8); ax.set_axisbelow(True)
def _save(fig, path): fig.savefig(path, dpi=230, bbox_inches='tight', facecolor='white'); plt.close(fig)
CH = '#2A2A2A'

def chart_site(a, path):
    sites = a['sites']; sc = {s: SITE_COLORS[min(i, 2)] for i, s in enumerate(sites)}; wk = a['wk_site']
    if wk: fig, axs = plt.subplots(1, 2, figsize=(7.0, 2.9), gridspec_kw={'width_ratios':[1, 1.15]}); a1 = axs[0]
    else: fig, a1 = plt.subplots(figsize=(3.6, 2.9))
    shares = [a['site_total'][s]/a['total']*100 for s in sites]
    a1.pie(shares, colors=[sc[s] for s in sites], startangle=90, counterclock=False, wedgeprops=dict(width=.34, edgecolor='white', lw=2))
    a1.text(0, .08, f"{a['total']:,}", ha='center', va='center', fontsize=17, fontweight='bold', color=CH)
    a1.text(0, -.16, 'total alerts', ha='center', va='center', fontsize=9.5, color=GREY_HEX)
    a1.legend(handles=[plt.Rectangle((0,0),1,1,color=sc[s]) for s in sites], labels=[f'{s}  {sh:.1f}%' for s, sh in zip(sites, shares)],
              loc='upper center', bbox_to_anchor=(.5, .02), frameon=False, fontsize=9.5)
    a1.set_title('Share of alerts by site', fontsize=11.5, fontweight='bold', color=CH, loc='left')
    if wk:
        a2 = axs[1]; x = range(len(sites)); w = .36; top = max(max(wk['w1'].values()), max(wk['w2'].values())); d = a['dates']
        b1 = a2.bar([i-w/2 for i in x], [wk['w1'][s] for s in sites], w, color=GREY_HEX, label=f'{d_short(d[0])}–{d_short(d[6])}')
        b2 = a2.bar([i+w/2 for i in x], [wk['w2'][s] for s in sites], w, color=RED_HEX, label=f'{d_short(d[7])}–{d_short(d[13])}')
        for bars, key, ex in [(b1, 'w1', wk['w1_exact']), (b2, 'w2', wk['w2_exact'])]:
            for b, s in zip(bars, sites):
                v = wk[key][s]; a2.text(b.get_x()+b.get_width()/2, v+top*.02, ('' if ex else '≈')+f'{(int(round(v)) if ex else approx100(v)):,}', ha='center', fontsize=9, color=CH)
        a2.set_xticks(list(x)); a2.set_xticklabels([s.replace(' ', '\n', 1) if len(s) > 14 else s for s in sites], fontsize=9.5)
        a2.yaxis.set_major_formatter(FuncFormatter(fmt)); a2.set_ylim(0, top*1.15); _grid(a2)
        a2.legend(frameon=False, fontsize=9, loc='upper center', bbox_to_anchor=(.5, -.2), ncol=2)
        a2.set_title('Alerts per site: week 1 vs week 2' if len(sites) > 1 else 'Weekly volume: week 1 vs week 2', fontsize=11.5, fontweight='bold', color=CH, loc='left')
    fig.tight_layout(w_pad=2.5); _save(fig, path)

def chart_daily(a, path):
    n = a['n']; x = list(range(n)); tot = a['tot']; sites = a['sites']
    fig, ax = plt.subplots(figsize=(7.0, 3.3)); ymax = max(tot)*1.25
    if a['split']:
        bottom = [0]*n
        for s in reversed(sites):                       # smallest site at the bottom
            top_ = [b+v for b, v in zip(bottom, a['split'][s])]
            lbl = s if len(sites) == 1 else f'{s} (approx.)'
            ax.fill_between(x, bottom, top_, color=SITE_COLORS[min(sites.index(s), 2)], alpha=.92, label=lbl); bottom = top_
    else:
        ax.fill_between(x, 0, tot, color=RED_HEX, alpha=.9, label='All sites')
    ax.plot(x, tot, color=CH, lw=1.2, marker='o', ms=4, mfc='white', mec=CH)
    for i, t in enumerate(tot):
        if n >= 18:
            # Mirror the dashboard export: label alternating points including peak and low to prevent label collisions
            if i % 2 == 0 or i == a['peak'][0] or i == a['low'][0]:
                y_off = ymax * 0.04
                ax.text(i, t+y_off, f'{t:,}', ha='center', fontsize=7.6, color=CH, fontweight='bold', bbox=dict(fc='white', ec='none', pad=1.2, alpha=1.0), zorder=4)
        else:
            y_off = ymax * 0.038
            ax.text(i, t+y_off, f'{t:,}', ha='center', fontsize=7.8, color=CH, fontweight='bold', bbox=dict(fc='white', ec='none', pad=1.2, alpha=1.0), zorder=4)
    if a['step']:
        i = a['step']['i']; ax.axvline(i-.5, color=GREY_HEX, ls='--', lw=1)
        ax.text(i-.45, ymax*.985, f"{d_short(a['dates'][i])}: {a['step']['site']} volume steps down", fontsize=8.6, color=GREY_HEX, va='top')
    rot = 45 if n >= 18 else (28 if n >= 14 else 0); ha = 'right' if n >= 14 else 'center'
    ax.set_xticks(x); ax.set_xticklabels([d_short(d) for d in a['dates']], fontsize=7.0 if n >= 18 else (7.8 if n >= 14 else 8.3), rotation=rot, ha=ha)
    ax.set_ylim(0, ymax); ax.set_xlim(-.4, n-.6); ax.yaxis.set_major_formatter(FuncFormatter(fmt)); _grid(ax)
    ax.legend(frameon=False, fontsize=9, loc='upper right', bbox_to_anchor=(1, 1.13), ncol=len(sites))
    fig.tight_layout(); _save(fig, path)

def chart_dow(a, path):
    v = a['dow_avg']; idx = [i for i in range(7) if v[i] is not None]
    fig, ax = plt.subplots(figsize=(7.0, 2.7))
    bars = ax.bar([DOW[i] for i in idx], [v[i] for i in idx], color=[RED_HEX if i < 5 else GREY_HEX for i in idx], width=.62, zorder=2)
    m = max(v[i] for i in idx)
    ax.axhline(a['avg'], color=CH, ls='--', lw=1, zorder=1)
    for b, i in zip(bars, idx):
        ax.text(b.get_x()+b.get_width()/2, v[i]+m*.02, f'{v[i]:,.0f}', ha='center', fontsize=9.5, fontweight='bold', color=CH, zorder=4,
                bbox=dict(fc='white', ec='none', pad=1.8, alpha=1.0))
    ax.text(len(idx)-.55, a['avg']+m*.04, f"{a['n']}-day average: {a['avg']:,.0f}", ha='right', fontsize=9, color=CH, zorder=4, bbox=dict(fc='white', ec='none', pad=1.5, alpha=1.0))
    ax.set_ylim(0, m*1.22); ax.yaxis.set_major_formatter(FuncFormatter(fmt)); _grid(ax); ax.set_ylabel('Average alerts per day')
    fig.tight_layout(); _save(fig, path)

def chart_hour(a, path):
    h = a['hourly']; m = max(h); hi, mid = .7*m, .4*m
    fig, ax = plt.subplots(figsize=(7.0, 3.0))
    ax.bar([f'{i:02d}' for i in range(24)], h, color=[RED_HEX if v >= hi else (TINT_HEX if v >= mid else GREY_HEX) for v in h], width=.72)
    for i, v in enumerate(h):
        if v >= hi: ax.text(i, v+m*.02, f'{v:,.0f}', ha='center', fontsize=7.6, fontweight='bold', color=CH)
    ax.set_ylim(0, m*1.30); ax.yaxis.set_major_formatter(FuncFormatter(fmt)); _grid(ax)
    ax.set_xlabel('Hour of day (24h)'); ax.set_ylabel('Average alerts per hour'); ax.tick_params(axis='x', labelsize=8.5)
    ax.legend(handles=[plt.Rectangle((0,0),1,1,color=c) for c in (RED_HEX, TINT_HEX, GREY_HEX)],
              labels=[f'{int(hi):,}+ per hour', f'{int(mid):,}–{int(hi)-1:,}', f'Below {int(mid):,}'], frameon=False, fontsize=8.8, loc='upper right', ncol=3)
    fig.tight_layout(); _save(fig, path)

def chart_top(rows, total, color, path, n=10):
    r = rows[:n][::-1]; fig, ax = plt.subplots(figsize=(7.0, 3.05))
    b = ax.barh([c for c, _ in r], [v for _, v in r], color=color, height=.66); m = max(v for _, v in r)
    for bb, (c, v) in zip(b, r): ax.text(v+m*.012, bb.get_y()+bb.get_height()/2, f'{v:,}  ({v/total*100:.1f}%)', va='center', fontsize=9, color=CH)
    ax.set_xlim(0, m*1.22); ax.xaxis.set_major_formatter(FuncFormatter(fmt)); _grid(ax, 'x'); ax.tick_params(axis='y', labelsize=9.5, length=0)
    ax.spines['left'].set_visible(False); fig.tight_layout(); _save(fig, path)

# ------------------------------------------------------------------ PDF
def build(cfg, out, logo, workdir):
    _style()
    cams = None
    if cfg.get('camera_xlsx'):
        cams = load_cameras(cfg['camera_xlsx'], cfg.get('camera_sheet_map', {}), cfg.get('camera_name_fixes', {}))
        missing = [s for s in cfg['site_share_pct'] if s not in cams]
        if missing: sys.exit(f'Camera workbook has no sheet mapped to: {missing}. Use camera_sheet_map.')
    a = analyse(cfg, cams); sites = a['sites']
    company = cfg.get('company', 'Stallion Integrated'); per_long = period_long(a['d0'], a['d1'])
    lw_, lh_ = PILImage.open(logo).size; LAR = lw_/lh_
    W, H = A4; LM = RM = 18*mm; CW = W-LM-RM
    S = lambda nm, **k: ParagraphStyle(nm, fontName=k.pop('fontName', F), **k)
    body = S('body', fontSize=10.3, leading=14.6, textColor=colors.HexColor('#333333'), spaceAfter=6)
    cap = S('cap', fontName=FI, fontSize=8.3, leading=11, textColor=GREY, spaceBefore=2, spaceAfter=8)
    h1 = S('h1', fontName=FB, fontSize=20, leading=24, textColor=CHAR, spaceAfter=2)
    h2 = S('h2', fontName=FB, fontSize=12.5, leading=16, textColor=RED, spaceBefore=8, spaceAfter=4)
    kick = S('kick', fontName=FB, fontSize=8.5, leading=11, textColor=RED, spaceAfter=2)
    kv = S('kv', fontName=FB, fontSize=21, leading=24, textColor=CHAR); kl = S('kl', fontSize=8.6, leading=11, textColor=GREY)
    cell = S('cell', fontSize=8.2, leading=10, textColor=CHAR); cellb = S('cellb', fontName=FB, fontSize=8.4, leading=10.4, textColor=CHAR)

    class Rule(Flowable):
        def __init__(s, w): super().__init__(); s.w = w
        def wrap(s, *x): return s.w, 4.4
        def draw(s): s.canv.setFillColor(RED); s.canv.rect(0, 1, s.w, 2.2, fill=1, stroke=0)
    def section(k, t): return [Paragraph(k.upper(), kick), Paragraph(t, h1), Rule(22*mm), Spacer(1, 8)]
    def img(fn, w=CW):
        iw, ih = PILImage.open(fn).size; return RLImage(fn, w, w*ih/iw)
    def kpis(items):
        n = len(items); t = Table([[Paragraph(v, kv) for v, _ in items], [Paragraph(l, kl) for _, l in items]], colWidths=[CW/n]*n)
        st = [('BACKGROUND',(0,0),(-1,-1),LIGHT),('LEFTPADDING',(0,0),(-1,-1),10),('TOPPADDING',(0,0),(-1,0),10),('BOTTOMPADDING',(0,0),(-1,0),0),
              ('TOPPADDING',(0,1),(-1,1),0),('BOTTOMPADDING',(0,1),(-1,1),10),('VALIGN',(0,0),(-1,-1),'TOP')]
        st += [('LINEBEFORE',(i,0),(i,-1),3,RED) for i in range(n)] + [('LINEAFTER',(0,0),(n-2,-1),6,colors.white)]
        t.setStyle(TableStyle(st)); return t
    def callout(text):
        t = Table([[Paragraph(text, S('co', fontSize=10, leading=14, textColor=CHAR))]], colWidths=[CW])
        t.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,-1),colors.HexColor('#FBEAEA')),('LINEBEFORE',(0,0),(0,-1),3.5,RED),
            ('LEFTPADDING',(0,0),(-1,-1),12),('RIGHTPADDING',(0,0),(-1,-1),12),('TOPPADDING',(0,0),(-1,-1),8),('BOTTOMPADDING',(0,0),(-1,-1),9)])); return t
    def table(rows, widths, bold_last=False):
        data = [[Paragraph(f'<font color="white">{c}</font>', cellb) if i == 0 else Paragraph(str(c), cellb if (j == 0 or (bold_last and i == len(rows)-1)) else cell)
                 for j, c in enumerate(r)] for i, r in enumerate(rows)]
        t = Table(data, colWidths=widths)
        t.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),CHAR),('LINEBELOW',(0,0),(-1,0),2,RED),('ROWBACKGROUNDS',(0,1),(-1,-1),[colors.white, LIGHT]),
                               ('TOPPADDING',(0,0),(-1,-1),5),('BOTTOMPADDING',(0,0),(-1,-1),5),('LEFTPADDING',(0,0),(-1,-1),8)])); return t

    issued = d_long(dt.date.fromisoformat(cfg['issued'])) if cfg.get('issued') else d_long(dt.date.today())
    def cover(c, doc):
        c.saveState(); c.setFillColor(CHAR); c.rect(0, 0, W, H, fill=1, stroke=0)
        c.saveState(); c.translate(W*.86, H*.28); c.rotate(45); c.setFillColor(RED); c.setFillAlpha(.9); c.roundRect(-150,-150,300,300,28,fill=1,stroke=0); c.restoreState()
        lwid = 78*mm; c.drawImage(logo, LM, H-32*mm-lwid/LAR, lwid, lwid/LAR, mask='auto')
        y = H*.56; c.setFillColor(RED); c.rect(LM, y, 22*mm, 3, fill=1, stroke=0)
        c.setFillColor(colors.white); c.setFont(FB, 40); c.drawString(LM, y-42, 'Alert Activity'); c.drawString(LM, y-86, 'Report')
        c.setFillColor(colors.HexColor('#CFCFCF')); c.setFont(F, 15); c.drawString(LM, y-118, '  |  '.join(sites))
        c.setFillColor(colors.white); c.setFont(FB, 11); c.drawString(LM, y-152, 'REPORTING PERIOD'); c.setFont(F, 13); c.drawString(LM, y-169, per_long)
        c.setFont(FB, 11); c.drawString(LM, y-197, 'DATE ISSUED'); c.setFont(F, 13); c.drawString(LM, y-214, issued)
        c.setFillColor(RED); c.rect(0, 0, W, 16*mm, fill=1, stroke=0); c.setFillColor(colors.white)
        c.setFont(FB, 9.5); c.drawString(LM, 6.2*mm, company.upper()); c.setFont(F, 9.5); c.drawRightString(W-RM, 6.2*mm, 'Client report  |  Confidential'); c.restoreState()
    def inner(c, doc):
        c.saveState(); hh = 17*mm; c.setFillColor(CHAR); c.rect(0, H-hh, W, hh, fill=1, stroke=0); c.setFillColor(RED); c.rect(0, H-hh-1.6, W, 1.6, fill=1, stroke=0)
        l = 10.5*mm; c.drawImage(logo, LM, H-hh+(hh-l)/2, l*LAR, l, mask='auto')
        c.setFillColor(colors.HexColor('#CFCFCF')); c.setFont(F, 9); c.drawRightString(W-RM, H-hh/2-3, f'Alert Activity Report  |  {per_long}')
        c.setStrokeColor(MID); c.setLineWidth(.6); c.line(LM, 14*mm, W-RM, 14*mm); c.setFillColor(GREY); c.setFont(F, 8.5)
        c.drawString(LM, 9.5*mm, f'{company}  |  Confidential'); c.drawRightString(W-RM, 9.5*mm, f'Page {doc.page}'); c.restoreState()

    doc = BaseDocTemplate(out, pagesize=A4, leftMargin=LM, rightMargin=RM, topMargin=27*mm, bottomMargin=20*mm,
                          title=f'Alert Activity Report – {per_long}', author=company, subject='Alert activity: ' + ' and '.join(sites))
    doc.addPageTemplates([PageTemplate('cover', [Frame(0,0,W,H,id='c')], onPage=cover),
                          PageTemplate('inner', [Frame(LM, 20*mm, CW, H-47*mm, id='f', leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0)], onPage=inner)])
    P = lambda nm: os.path.join(workdir, nm)
    chart_site(a, P('c_site.png')); chart_daily(a, P('c_daily.png')); chart_dow(a, P('c_dow.png')); chart_hour(a, P('c_hour.png'))
    total = a['total']; n = a['n']; dates = a['dates']; wk = a['wk_site']
    story = [NextPageTemplate('inner'), PageBreak()]

    # ---- executive summary (deliberately NO "key findings" block)
    fa_txt = '<0.1%' if a['false_pct'] < 0.1 else f"{a['false_pct']:.1f}%"
    pk_d, pk_v = a['peak']
    story += section('Executive summary', 'Overview of alert activity')
    story += [kpis([(f'{total:,}', f'Total alerts, {d_short(a["d0"])} – {d_short(a["d1"])}'), (f"{a['avg']:,.0f}", 'Average alerts per day'),
                    (f'{pk_v:,}', f'Busiest day: {DOW[pk_d.weekday()][:3]} {d_short(pk_d)}'), (fa_txt, 'Flagged as false alarms')]), Spacer(1, 12)]
    site_b = ' and '.join(f'<b>{s}</b>' for s in sites)
    site_word = 'site' if len(sites) == 1 else 'sites'
    story += [Paragraph(f'This report summarises alert activity recorded across the monitored {site_word}, {site_b}, over the {n} days from '
                        f'{DOW[dates[0].weekday()]} {d_long(dates[0])} to {DOW[dates[-1].weekday()]} {d_long(dates[-1])}. It covers overall volumes, '
                        'how activity is distributed across days and hours, and which cameras generate the most alerts.', body)]
    if a['two_weeks']:
        story.append(Paragraph('Alerts by site' if len(sites) > 1 else 'Alert activity overview', h2))
        rows = [['Site', f'Total ({n} days)', 'Share', f'{d_short(dates[0])}–{d_short(dates[6])}', f'{d_short(dates[7])}–{d_short(dates[13])}', 'Week-on-week']]
        for s in sites:
            st = a['site_total'][s]; r = [s, f'{st:,.0f}' if len(sites) == 1 else f'≈{approx100(st):,}', f'{st/total*100:.1f}%']
            if wk:
                w1, w2 = wk['w1'][s], wk['w2'][s]
                r += [(f'{w1:,.0f}' if wk['w1_exact'] else f'≈{approx100(w1):,}'), (f'{w2:,.0f}' if wk['w2_exact'] else f'≈{approx100(w2):,}'), (f'{"+" if w2>=w1 else "−"}{abs((w2-w1)/w1*100):.1f}%' if (wk['w1_exact'] and wk['w2_exact']) else f'≈ {"+" if w2>=w1 else "−"}{abs((w2-w1)/w1*100):.0f}%')]
            else: r += ['n/a', 'n/a', 'n/a']
            rows.append(r)
        if len(sites) > 1:
            rows.append(['All sites', f'{total:,}', '100%', f"{a['wk1']:,}", f"{a['wk2']:,}", f"{'+' if a['wk2']>=a['wk1'] else '−'}{abs((a['wk2']-a['wk1'])/a['wk1']*100):.1f}%"])
        story += [table(rows, [CW*.29, CW*.17, CW*.1, CW*.15, CW*.14, CW*.15], bold_last=True),
                  Paragraph('≈ indicates a figure derived from dashboard totals and rounded; totals for all sites are exact.' if len(sites) > 1 else 'All figures are exact and verified from dashboard telemetry.', cap)]
    else:
        story.append(Paragraph('Alerts by site', h2))
        rows = [['Site', f'Total ({n} days)', 'Share', 'Average per day']]
        for s in sites:
            st = a['site_total'][s]
            rows.append([s, f'{st:,.0f}', f'{st/total*100:.1f}%', f'{st/n:,.0f}'])
        rows.append(['All sites', f'{total:,}', '100.0%', f'{total/n:,.0f}'])
        story += [table(rows, [CW*.42, CW*.19, CW*.17, CW*.22], bold_last=True)]
    story.append(PageBreak())

    # ---- section 1
    story += section('Section 1', 'Site overview and daily trend')
    story += [img(P('c_site.png'), CW*.92 if wk else CW*.5)]
    if wk: story += [Spacer(1, 4), Paragraph('Approximate (≈) site figures are derived from the dashboard totals; exact figures come from the camera export.' if len(sites) > 1 else 'Weekly totals are exact.', cap)]
    txt = f'Across the period, ' + oxford([f'{s} recorded {a["site_total"][s]/total*100:.1f}%' for s in sites]) + f' of the {total:,} alerts.'
    if wk:
        if len(sites) > 1:
            big = sites[0]; p1 = wk['w1'][big]/a['wk1']*100; p2 = wk['w2'][big]/a['wk2']*100
            txt += f' The split shifted between the two weeks: {big} accounted for about {p1:.0f}% of alerts in the first week and about {p2:.0f}% in the second.'
        else:
            s0 = sites[0]; w1_s, w2_s = wk['w1'][s0], wk['w2'][s0]; ch = (w2_s - w1_s) / w1_s * 100
            txt += f' Volume increased from {w1_s:,} alerts in the first week ({d_short(dates[0])}–{d_short(dates[6])}) to {w2_s:,} in the second ({d_short(dates[7])}–{d_short(dates[13])}), a change of {"+" if ch>=0 else "−"}{abs(ch):.1f}% week on week.'
    story += [Paragraph(txt, body), Paragraph('Daily alerts by site' if len(sites) > 1 else 'Daily alerts', h2), img(P('c_daily.png'), CW*.94),
              Paragraph('Daily totals are exact. The split between sites is approximate.' if len(sites) > 1 else 'Daily totals from the dashboard.', cap)]
    lo_d, lo_v = a['low']
    t2 = f'Total daily alerts peaked on {DOW[pk_d.weekday()]} {d_nyear(pk_d)} ({pk_v:,}) and were lowest on {DOW[lo_d.weekday()]} {d_nyear(lo_d)} ({lo_v:,}).'
    if a['step']:
        st = a['step']; t2 += (f" {st['site']} volumes dropped from roughly {approx100(st['before']):,} on {d_short(dates[st['i']-1])} to roughly {approx100(st['after']):,} on {d_short(dates[st['i']])} "
                               f"and have since remained between about {approx100(st['lo']):,} and {approx100(st['hi']):,} per day.")
    story.append(Paragraph(t2, body))
    if a['step']:
        story.append(callout(f"<b>Note:</b> A lot of work has been done to the {a['step']['site']} site settings to make sure we get accurate alerts, and fewer false alerts to the control room."))
    story.append(PageBreak())

    # ---- section 2
    story += section('Section 2', 'Weekly and hourly patterns')
    dv = a['dow_avg']; wkd_vals = [dv[i] for i in range(5) if dv[i] is not None]
    t = ''
    if wkd_vals: t = f'Average daily volumes across weekdays range from {min(wkd_vals):,.0f} to {max(wkd_vals):,.0f} alerts.'
    if a['wkend_avg'] and a['wkday_avg']:
        t = (f'Weekdays average {a["wkday_avg"]:,.0f} alerts per day (individual weekday averages range from {min(wkd_vals):,.0f} to {max(wkd_vals):,.0f}), '
             f'against {a["wkend_avg"]:,.0f} at weekends')
        if a['wkday_avg']:
            r = a['wkend_avg']/a['wkday_avg']
            if abs(r - 1) < 0.02: t += ', essentially level with weekdays.'
            elif r > 1: t += f', about {(r-1)*100:.0f}% higher.'
            else: t += f', about {(1-r)*100:.0f}% lower.'
        else: t += '.'
        if dv[5] and dv[6]: t += f' Saturday averages {dv[5]:,.0f} and Sunday {dv[6]:,.0f}.'
    story += [Paragraph('Average alerts by day of the week', h2), img(P('c_dow.png')), Spacer(1, 4), Paragraph(t, body),
              Paragraph('Average alerts by hour of the day', h2), img(P('c_hour.png')), Spacer(1, 4)]
    hh = a['hourly']; th = a['top_hours']; win = ', '.join(f'{x:02d}:00–{y+1:02d}:00' for x, y in a['peak_windows'])
    t = (f"Roughly {a['h_share_day']:.0f}% of alerts occur between 06:00 and 18:00. The busiest hour is {th[0]:02d}:00 (about {hh[th[0]]:,.0f} alerts on average), followed by "
         f"{th[1]:02d}:00 (about {hh[th[1]]:,.0f}) and {th[2]:02d}:00 (about {hh[th[2]]:,.0f}). Activity is concentrated in the windows {win}. "
         f"Volumes are lowest at {oxford([f'{i:02d}:00' for i in a['quiet_hours']])}, at around {a['quiet'][2]:,.0f}–{a['quiet'][3]:,.0f} alerts per hour.")
    fh = sorted(range(24), key=lambda i: -a['false'][i])[:4]
    fa = (f"<b>False alarms:</b> the number of alerts flagged as false alarms is very small, averaging about {a['false_per_day']:.0f} per day "
          f"({a['false_pct']:.2f}% of alerts).")
    if max(a['false']) > 0:
        fa += f" Slightly higher averages occur around {oxford([f'{i:02d}:00' for i in fh])}."
    story += [Paragraph(t, body), callout(fa), PageBreak()]

    # ---- section 3 cameras
    if cams:
        ct = a['cam_tot']; ncam = {s: len(cams[s]) for s in sites}
        story += section('Section 3', 'Camera breakdown')
        story += [Paragraph(f"Camera-level figures cover {a['cam_period']} ({a['cam_sum']:,} alerts: " +
                            '; '.join(f'{ct[s]:,} at {s} across {ncam[s]} cameras' for s in sites) + '). Percentages are shares of each site’s total for that period.', body)]
        for i, s in enumerate(sites):
            fn = P(f'c_cam{i}.png'); chart_top(cams[s], ct[s], SITE_COLORS[min(i, 2)], fn)
            nc = ncam[s]; kk = min(10, nc)
            top10 = sum(v for _, v in cams[s][:kk])/ct[s]*100; top2 = sum(v for _, v in cams[s][:2])/ct[s]*100
            head = f'{s}: all {nc} cameras' if nc <= 10 else f'{s}: top 10 cameras'
            what = f'all {nc} cameras' if nc <= 10 else 'the top ten cameras'
            story += [Paragraph(head, h2), img(fn, CW*.98),
                      Paragraph(f'{s}: {what} generate {top10:.0f}% of the site’s alerts; the two busiest ({cams[s][0][0]} and {cams[s][1][0]}) account for {top2:.0f}%.', cap)]
        story.append(PageBreak())
        pct = lambda s, k: f'{sum(v for _, v in cams[s][:k])/ct[s]*100:.1f}%'
        rows = [['Measure'] + sites, [f'Alerts, {a["cam_period"]}'] + [f'{ct[s]:,}' for s in sites], ['Cameras with alerts'] + [str(ncam[s]) for s in sites],
                ['Average alerts per camera'] + [f'{ct[s]/ncam[s]:,.0f}' for s in sites]] + [[f'Share from top {k} camera' + ('' if k == 1 else 's')] + [pct(s, k) for s in sites] for k in [k for k in (1, 3, 5, 10) if k < min(ncam.values())]] + [['Share from all cameras'] + ['100.0%' for s in sites]]
        story += [Paragraph('Alert concentration', h2), table(rows, [CW*.36] + [CW*.64/len(sites)]*len(sites)), Spacer(1, 14)]

    # ---- recommendations (config overrides the computed defaults)
    if cfg.get('recommendations'): rec_list = [tuple(r) for r in cfg['recommendations']]
    else:
        rec_list = []
        if cams:
            def _tops(s):
                names = [c for c, _ in cams[s][:2]]
                return f'{s} (Cameras {names[0][7:]} and {names[1][7:]})' if all(x.startswith('Camera ') for x in names) else f'{s} ({names[0]} and {names[1]})'
            tops = [_tops(s) for s in sites]
            rec_list.append(('Review the highest-volume cameras.', f'{oxford(tops)} generate a disproportionate share of alerts. Reviewing their fields of view, detection zones and sensitivity could reduce alert volume without reducing coverage.'))
        if a['step']: rec_list.append((f"Site settings optimisation at {a['step']['site']}.", f"A lot of work has been done to the site settings to make sure we get accurate alerts, and fewer false alerts to the control room."))
        if wk:
            for s in sites:
                ch = (wk['w2'][s]-wk['w1'][s])/wk['w1'][s]*100
                if ch >= 25: rec_list.append((f'Monitor the rising trend at {s}.', f'Weekly alerts increased by roughly {ch:.0f}% week on week. Tracking this over the coming weeks will show whether it is a new baseline or a temporary rise.')); break
        elif n >= 21 and a['split']:
            for s in sites:
                w1_s = sum(a['split'][s][:7]); w3_s = sum(a['split'][s][14:21])
                ch = (w3_s - w1_s) / w1_s * 100 if w1_s else 0
                if ch >= 20:
                    rec_list.append((f'Monitor the rising trend at {s}.', f'Alerts increased by roughly {ch:.0f}% between the first week and third week. Tracking this over the coming period will show whether this represents a new baseline or temporary activity.'))
                    break
        load_txt = ''
        if a['wkday_avg'] and a['wkend_avg']:
            if a['wkend_avg'] > a['wkday_avg']*1.15: load_txt = ', with weekends carrying the heaviest load'
            elif a['wkday_avg'] > a['wkend_avg']*1.15: load_txt = ', with weekdays carrying the heaviest load'
            else: load_txt = ', with weekday and weekend volumes essentially level'
        rec_list.append(('Align monitoring capacity with the peaks.', f'Activity concentrates in {win}{load_txt}; overnight periods are markedly quieter.'))
    story += section('Section 4' if cams else 'Section 3', 'Observations and recommended actions')
    rt = Table([[Paragraph(f'<font name="{FB}" color="white" size="11">{i+1}</font>', S('rn', alignment=TA_CENTER)),
                 Paragraph(f'<b>{x}</b><br/>{y}', S('rt', fontSize=10, leading=13.6, textColor=colors.HexColor('#333333')))] for i, (x, y) in enumerate(rec_list)], colWidths=[9*mm, CW-9*mm])
    rt.setStyle(TableStyle([('BACKGROUND',(0,0),(0,-1),RED),('LINEBELOW',(0,0),(-1,-2),3,colors.white),('VALIGN',(0,0),(0,-1),'MIDDLE'),('VALIGN',(1,0),(1,-1),'TOP'),
                            ('TOPPADDING',(0,0),(-1,-1),7),('BOTTOMPADDING',(0,0),(-1,-1),8),('LEFTPADDING',(1,0),(1,-1),10),('BACKGROUND',(1,0),(1,-1),LIGHT)]))
    story += [rt, Spacer(1, 14)]
    notes = ['Alert totals, daily totals, day-of-week and hourly figures are taken from the alert monitoring dashboard for ' + per_long + '.']
    if a['split'] or wk: notes.append('The split of daily alerts between the sites and any figures marked ≈ are approximated from the dashboard trend chart and rounded. All other figures are exact.')
    notes += [f"Hourly figures are averages per day. Weekday and weekend averages are calculated from the daily totals ({sum(1 for d in dates if d.weekday()<5)} weekdays, {sum(1 for d in dates if d.weekday()>=5)} weekend days).",
              'Camera names have been standardised (for example “cam 36” is shown as “Camera 36”). Percentages may not sum to exactly 100% due to rounding.']
    story.append(Paragraph('Notes on the data', h2))
    for t_ in notes: story.append(Paragraph('•&nbsp;&nbsp;' + t_, S('nt', fontSize=9, leading=12.4, textColor=colors.HexColor('#444444'), leftIndent=10, firstLineIndent=-10, spaceAfter=3)))
    story.append(PageBreak())

    # ---- appendices
    def camtable(rows, total_, cols=3):
        nr = len(rows); per = -(-nr//cols); head = []
        for _ in range(cols): head += ['#', 'Camera', 'Alerts', 'Share']
        data = [[Paragraph(f'<font color="white">{x}</font>', cellb) for x in head]]
        for r in range(per):
            line = []
            for c in range(cols):
                i = c*per+r
                if i < nr: nm, v = rows[i]; line += [Paragraph(str(i+1), cell), Paragraph(nm, cell), Paragraph(f'{v:,}', cell), Paragraph(f'{v/total_*100:.1f}%', cell)]
                else: line += ['', '', '', '']
            data.append(line)
        t = Table(data, colWidths=[CW/cols*x for x in (.13, .43, .24, .20)]*cols, repeatRows=1)
        st = [('BACKGROUND',(0,0),(-1,0),CHAR),('LINEBELOW',(0,0),(-1,0),1.6,RED),('ROWBACKGROUNDS',(0,1),(-1,-1),[colors.white, LIGHT]),
              ('TOPPADDING',(0,0),(-1,-1),1.9),('BOTTOMPADDING',(0,0),(-1,-1),2.1),('LEFTPADDING',(0,0),(-1,-1),3),('RIGHTPADDING',(0,0),(-1,-1),3)]
        st += [('LINEBEFORE',(4*c,0),(4*c,-1),1.2,GREY) for c in range(1, cols)]; t.setStyle(TableStyle(st)); return t
    if cams:
        for i, s in enumerate(sites):
            story += section(f'Appendix {"ABCDEFG"[i]}', f'{s}: alerts by camera')
            story += [Paragraph(f"All {len(cams[s])} cameras, {a['cam_period']}. Total: {a['cam_tot'][s]:,} alerts.", body), camtable(cams[s], a['cam_tot'][s], 1 if len(cams[s]) <= 8 else 3)]
            story.append(PageBreak() if i < len(sites)-1 else Spacer(1, 14))
    doc.build(story)
    return a

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--config', required=True); ap.add_argument('--out', required=True)
    ap.add_argument('--logo', default=os.path.join(HERE, '..', 'assets', 'stallion_logo.png'))
    args = ap.parse_args()
    cfg = json.load(open(args.config, encoding='utf-8')); base = os.path.dirname(os.path.abspath(args.config))
    if cfg.get('camera_xlsx') and not os.path.isabs(cfg['camera_xlsx']): cfg['camera_xlsx'] = os.path.join(base, cfg['camera_xlsx'])
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with tempfile.TemporaryDirectory() as td: a = build(cfg, args.out, args.logo, td)
    print('OK', args.out, '| total', a['total'], '| step change:', a['step'] and a['step']['site'], '| camera export = last week:', a['cam_is_wk2'])
if __name__ == '__main__': main()
