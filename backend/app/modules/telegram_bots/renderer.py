"""
Pillow-based high-DPI 16:10 landscape (1920x1200px, logical 960x600 @ 2x) report card renderer.
Supports Russian (Cyrillic) and Uzbek (Latin/Cyrillic) via DejaVuSans fonts.
"""
import io
import math
import os
from typing import Any, Dict, List, Optional, Tuple
from PIL import Image, ImageDraw, ImageFont

CARD_W = 960
CARD_H = 600
SCALE = 2
PX_W = CARD_W * SCALE
PX_H = CARD_H * SCALE
PAD = 28
INNER_W = CARD_W - PAD * 2  # 904
QC_EXTRA_ITEMS_PER_PAGE = 8
MAX_TELEGRAM_ALBUM_CARDS = 10

# Palette
BG = "#ffffff"
SURFACE = "#f8fafc"
SURFACE_ALT = "#f1f5f9"
BORDER = "#e2e8f0"
BORDER_STRONG = "#cbd5e1"
TEXT = "#0f172a"
TEXT_SECONDARY = "#334155"
TEXT_MUTED = "#64748b"
GOOD = "#059669"
GOOD_BG = "#ecfdf5"
GOOD_BORDER = "#a7f3d0"
GOOD_BAR = "#10b981"
WARN = "#b45309"
WARN_BG = "#fffbeb"
WARN_BORDER = "#fde68a"
WARN_BAR = "#f59e0b"
RISK = "#be123c"
RISK_BG = "#fff1f2"
RISK_BORDER = "#fecdd3"
RISK_BAR = "#f43f5e"
DANGER = "#dc2626"
AMBER = "#d97706"
INDIGO = "#4f46e5"
SKY = "#0284c7"
TRACK = "#e2e8f0"

_FONT_REGULAR_CANDIDATES = (
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/dejavu/DejaVuSans.ttf",
    "/usr/local/share/fonts/DejaVuSans.ttf",
)
_FONT_BOLD_CANDIDATES = (
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf",
    "/usr/local/share/fonts/DejaVuSans-Bold.ttf",
)

_FONT_CACHE: Dict[Tuple[int, bool], ImageFont.FreeTypeFont | ImageFont.ImageFont] = {}
_RESOLVED_PATHS: Optional[Tuple[Optional[str], Optional[str]]] = None


def _resolve_font_paths() -> Tuple[Optional[str], Optional[str]]:
    global _RESOLVED_PATHS
    if _RESOLVED_PATHS is not None:
        return _RESOLVED_PATHS
    reg = next((p for p in _FONT_REGULAR_CANDIDATES if os.path.exists(p)), None)
    bold = next((p for p in _FONT_BOLD_CANDIDATES if os.path.exists(p)), None)
    if reg is None:
        reg = bold
    if bold is None:
        bold = reg
    _RESOLVED_PATHS = (reg, bold)
    return _RESOLVED_PATHS


def _font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    key = (int(size), bool(bold))
    cached = _FONT_CACHE.get(key)
    if cached is not None:
        return cached
    reg_path, bold_path = _resolve_font_paths()
    path = bold_path if bold else reg_path
    if path:
        try:
            f = ImageFont.truetype(path, int(size * SCALE))
            _FONT_CACHE[key] = f
            return f
        except Exception:
            pass
    f = ImageFont.load_default()
    _FONT_CACHE[key] = f
    return f


def _hex_rgba(h: str, alpha: int = 255) -> Tuple[int, int, int, int]:
    h = h.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), alpha)


def _get_labels(lang: str) -> Dict[str, Any]:
    if lang == "uz":
        return {
            "band_sales": "SOTUVLAR",
            "band_calls": "QO'NG'IROQLAR",
            "band_tasks": "VAZIFALAR",
            "avg_cycle": lambda d: f"Sikl: {d:.1f} kun",
            "lbl_revenue": "Tushum",
            "lbl_conversion": "Konversiya",
            "lbl_avg_check": "O'rt. chek",
            "lbl_deals_total": "Bitimlar",
            "lbl_won": "Yutildi",
            "lbl_lost": "Yo'qotildi",
            "lbl_in_work": "Jarayonda",
            "lbl_calls_total": "Jami qo'ng'iroqlar",
            "lbl_inbound": "Kiruvchi",
            "lbl_outbound": "Chiquvchi",
            "lbl_answered": "Javob",
            "lbl_missed": "O'tkazib yub.",
            "lbl_total_dur": "Jami davomiylik",
            "lbl_avg_talk": "O'rt. suhbat",
            "lbl_no_task": "Vazifasiz",
            "lbl_overdue": "Muddati o'tgan",
            "lbl_tasks": "Bajarildi / Jami",
            "lbl_skips": "Bosqich sakrash",
            "lbl_fields": "Maydonlar",
            "loss_title": "Rad etish sabablari",
            "unit_pcs": "ta",
            "more_count": lambda n: f"Yana {n} ta",
            "qc_pill": "Sifat nazorati (OKK)",
            "modules_pill": "OKK va anomaliyalar",
            "anom_title": "Anomal bitimlar",
            "qc_score_label": "ball",
            "lbl_anomalies": "Anomal bitimlar",
            "lbl_fault": "Menejer aybi",
            "lbl_stale": "Qotib qolgan >14k",
            "manager_legend": "Menejer",
            "team_avg_legend": "Jamoa",
            "kpi_audited": "Tekshirildi",
            "kpi_low_calls": "Past ball (<50)",
            "qc_weak_rules": "Zaif zonalar",
            "qc_mistakes": "Asosiy xatolar",
            "qc_no_mistakes": "Kun davomida xatolar aniqlanmadi",
            "qc_rules_all": "OKK batafsil: qoidalar va xatolar",
            "page_of": lambda p, tot: f"Sahifa {p} / {tot}",
            "h": "s",
            "m": "daq",
            "s": "son",
        }
    return {
        "band_sales": "ПРОДАЖИ",
        "band_calls": "ЗВОНКИ",
        "band_tasks": "ЗАДАЧИ И ДИСЦИПЛИНА",
        "avg_cycle": lambda d: f"Цикл: {d:.1f} дн.",
        "lbl_revenue": "Выручка",
        "lbl_conversion": "Конверсия",
        "lbl_avg_check": "Ср. чек",
        "lbl_deals_total": "Всего сделок",
        "lbl_won": "Успешных",
        "lbl_lost": "Проиграно",
        "lbl_in_work": "В работе",
        "lbl_calls_total": "Всего звонков",
        "lbl_inbound": "Входящие",
        "lbl_outbound": "Исходящие",
        "lbl_answered": "Отвечено",
        "lbl_missed": "Пропущено",
        "lbl_total_dur": "Общая длит.",
        "lbl_avg_talk": "Ср. разговор",
        "lbl_no_task": "Без задач",
        "lbl_overdue": "Просрочено",
        "lbl_tasks": "Выполнено / Всего",
        "lbl_skips": "Пропуски этапов",
        "lbl_fields": "Заполнение полей",
        "loss_title": "Причины отказа",
        "unit_pcs": "шт.",
        "more_count": lambda n: f"Ещё {n}",
        "qc_pill": "ОКК",
        "modules_pill": "ОКК и аномалии",
        "anom_title": "Аномальные сделки",
        "qc_score_label": "балл",
        "lbl_anomalies": "Аномальные сделки",
        "lbl_fault": "Вина менеджера",
        "lbl_stale": "Зависли >14 дн",
        "manager_legend": "Менеджер",
        "team_avg_legend": "Команда",
        "kpi_audited": "Проверено звонков",
        "kpi_low_calls": "Низкий балл (<50)",
        "qc_weak_rules": "Слабые зоны",
        "qc_mistakes": "Ключевые ошибки",
        "qc_no_mistakes": "Ошибок за день не зафиксировано",
        "qc_rules_all": "Подробный отчёт ОКК: правила и ошибки",
        "page_of": lambda p, tot: f"Стр. {p} / {tot}",
        "h": "ч",
        "m": "м",
        "s": "с",
    }


def _fmt_money(val: float) -> str:
    n = float(val or 0)
    abs_n = abs(n)
    sign = "-" if n < 0 else ""
    if abs_n >= 1_000_000_000:
        return f"{sign}{abs_n / 1_000_000_000:.2f}B"
    if abs_n >= 1_000_000:
        s = f"{abs_n / 1_000_000:.1f}"
        if s.endswith(".0"):
            s = s[:-2]
        return f"{sign}{s}M"
    if abs_n >= 1_000:
        return f"{sign}{int(round(abs_n)):,}".replace(",", " ")
    return f"{sign}{int(round(abs_n))}"


def _fmt_duration(sec: int, L: Dict[str, Any]) -> str:
    s = max(0, int(sec or 0))
    if s < 60:
        return f"{s}{L['s']}"
    m, rem = divmod(s, 60)
    if m < 60:
        return f"{m}{L['m']} {rem:02d}{L['s']}" if rem else f"{m}{L['m']}"
    h, rm = divmod(m, 60)
    return f"{h}{L['h']} {rm:02d}{L['m']}"


def _score_theme(score: float) -> Tuple[str, str, str, str, Tuple[int, int, int, int]]:
    """Returns (text_col, bar_col, bg_col, border_col, radar_fill_rgba)."""
    if score >= 75:
        return GOOD, GOOD_BAR, GOOD_BG, GOOD_BORDER, _hex_rgba(GOOD_BAR, 56)
    if score >= 50:
        return WARN, WARN_BAR, WARN_BG, WARN_BORDER, _hex_rgba(WARN_BAR, 56)
    return RISK, RISK_BAR, RISK_BG, RISK_BORDER, _hex_rgba(RISK_BAR, 56)


def _measure_w(draw: ImageDraw.ImageDraw, text: str, fnt) -> float:
    if not text:
        return 0.0
    bbox = draw.textbbox((0, 0), text, font=fnt)
    return (bbox[2] - bbox[0]) / SCALE


def _ellipsize(draw: ImageDraw.ImageDraw, text: str, fnt, max_w: float) -> str:
    s = str(text or "")
    if max_w <= 10:
        return "…"
    if _measure_w(draw, s, fnt) <= max_w:
        return s
    ell = "…"
    while s and _measure_w(draw, s + ell, fnt) > max_w:
        s = s[:-1]
    return (s.rstrip() + ell) if s else ell


def _wrap_lines(draw: ImageDraw.ImageDraw, text: str, fnt, max_w: float, max_lines: int = 2) -> List[str]:
    words = str(text or "").split()
    if not words:
        return []
    lines: List[str] = []
    cur = words[0]
    i = 1
    while i < len(words):
        w = words[i]
        candidate = f"{cur} {w}"
        if _measure_w(draw, candidate, fnt) <= max_w:
            cur = candidate
            i += 1
        else:
            if len(lines) == max_lines - 1:
                rest = " ".join([cur] + words[i:])
                lines.append(_ellipsize(draw, rest, fnt, max_w))
                return lines
            lines.append(_ellipsize(draw, cur, fnt, max_w))
            cur = w
            i += 1
    lines.append(_ellipsize(draw, cur, fnt, max_w))
    return lines[:max_lines]


def _text(
    draw: ImageDraw.ImageDraw,
    x: float,
    y: float,
    text: str,
    size: int,
    color: str,
    bold: bool = False,
    align: str = "left",
    anchor_y: str = "t",
) -> None:
    fnt = _font(size, bold)
    ax = {"left": "l", "center": "m", "right": "r"}.get(align, "l")
    draw.text((x * SCALE, y * SCALE), text, font=fnt, fill=color, anchor=f"{ax}{anchor_y}")


def _round_rect(
    draw: ImageDraw.ImageDraw,
    x: float,
    y: float,
    w: float,
    h: float,
    r: float,
    fill: Optional[str] = None,
    outline: Optional[str] = None,
    width: float = 1.0,
) -> None:
    draw.rounded_rectangle(
        (x * SCALE, y * SCALE, (x + w) * SCALE, (y + h) * SCALE),
        radius=r * SCALE,
        fill=fill,
        outline=outline,
        width=max(1, int(round(width * SCALE))) if outline else 0,
    )


def _line(draw: ImageDraw.ImageDraw, x1: float, y1: float, x2: float, y2: float, color: str, width: float = 1.0) -> None:
    draw.line(
        (x1 * SCALE, y1 * SCALE, x2 * SCALE, y2 * SCALE),
        fill=color,
        width=max(1, int(round(width * SCALE))),
    )


def _dot(draw: ImageDraw.ImageDraw, cx: float, cy: float, r: float, color: str) -> None:
    draw.ellipse(((cx - r) * SCALE, (cy - r) * SCALE, (cx + r) * SCALE, (cy + r) * SCALE), fill=color)


def _pill(
    draw: ImageDraw.ImageDraw,
    x: float,
    y: float,
    text: str,
    size: int,
    fg: str,
    bg: str,
    border: Optional[str] = None,
    bold: bool = True,
    pad_x: float = 10,
    h: float = 24,
    align: str = "left",
) -> float:
    """Draws a rounded pill badge vertically centered at y. Returns rendered pill width."""
    fnt = _font(size, bold)
    tw = _measure_w(draw, text, fnt)
    pw = tw + pad_x * 2
    left = x if align == "left" else (x - pw if align == "right" else x - pw / 2.0)
    _round_rect(draw, left, y - h / 2.0, pw, h, h / 2.0, fill=bg, outline=border, width=1.0)
    _text(draw, left + pw / 2.0, y, text, size, fg, bold=bold, align="center", anchor_y="m")
    return pw


def _dashed_poly(
    draw: ImageDraw.ImageDraw,
    pts: List[Tuple[float, float]],
    color: str,
    width: float = 2.0,
    dash: float = 6.0,
    gap: float = 4.0,
) -> None:
    n = len(pts)
    if n < 2:
        return
    w_px = max(1, int(round(width * SCALE)))
    for i in range(n):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % n]
        dx, dy = x2 - x1, y2 - y1
        dist = math.hypot(dx, dy)
        if dist <= 0:
            continue
        ux, uy = dx / dist, dy / dist
        pos = 0.0
        while pos < dist:
            end = min(dist, pos + dash)
            draw.line(
                ((x1 + ux * pos) * SCALE, (y1 + uy * pos) * SCALE, (x1 + ux * end) * SCALE, (y1 + uy * end) * SCALE),
                fill=color,
                width=w_px,
            )
            pos += dash + gap


def _new_card() -> Tuple[Image.Image, ImageDraw.ImageDraw]:
    img = Image.new("RGBA", (PX_W, PX_H), _hex_rgba(BG, 255))
    draw = ImageDraw.Draw(img, "RGBA")
    return img, draw


def _draw_footer(draw: ImageDraw.ImageDraw, brand_name: str, date_label: Optional[str] = None) -> None:
    _line(draw, PAD, 554, CARD_W - PAD, 554, BORDER, 1.0)
    _text(draw, PAD, 574, brand_name, 13, TEXT_MUTED, bold=True, anchor_y="m")
    if date_label:
        _text(draw, CARD_W - PAD, 574, date_label, 13, TEXT_MUTED, align="right", anchor_y="m")


def _draw_progress_bar(
    draw: ImageDraw.ImageDraw,
    x: float,
    y: float,
    w: float,
    h: float,
    percent: float,
    fill_color: str,
    track_color: str = TRACK,
    marker_percent: Optional[float] = None,
) -> None:
    r = h / 2.0
    _round_rect(draw, x, y, w, h, r, fill=track_color)
    pct = max(0.0, min(100.0, float(percent or 0)))
    fill_w = max(h if pct > 0 else 0.0, (w * pct) / 100.0)
    if fill_w > 0:
        _round_rect(draw, x, y, min(w, fill_w), h, r, fill=fill_color)
    if marker_percent is not None:
        mp = max(0.0, min(100.0, float(marker_percent)))
        mx = x + (w * mp) / 100.0
        _line(draw, mx, y - 2.5, mx, y + h + 2.5, "#475569", 2.0)


def _draw_stat_box(
    draw: ImageDraw.ImageDraw,
    x: float,
    y: float,
    w: float,
    h: float,
    label: str,
    value: str,
    *,
    value_color: str = TEXT,
    value_size: int = 22,
    subtitle: Optional[str] = None,
    bg: str = BG,
    border: str = BORDER,
) -> None:
    _round_rect(draw, x, y, w, h, 12, fill=bg, outline=border, width=1.0)
    lbl_fnt = _font(12, False)
    _text(draw, x + 12, y + 12, _ellipsize(draw, label, lbl_fnt, w - 24), 12, TEXT_MUTED)
    val_fnt = _font(value_size, True)
    _text(draw, x + 12, y + 32, _ellipsize(draw, value, val_fnt, w - 24), value_size, value_color, bold=True)
    if subtitle:
        sub_fnt = _font(11, False)
        _text(draw, x + 12, y + h - 18, _ellipsize(draw, subtitle, sub_fnt, w - 24), 11, TEXT_MUTED)


# =====================================================================
# Card 1: Manager CRM Card (16:10 Landscape, side-by-side columns)
# =====================================================================

def render_manager_crm_card(
    mgr: Dict[str, Any],
    *,
    brand_name: str,
    period_label: str,
    lang: str = "ru",
    include_sales: bool = True,
    include_calls: bool = True,
    include_tasks: bool = True,
) -> Image.Image:
    L = _get_labels(lang)
    img, draw = _new_card()

    # Header (y=0..68)
    pill_w = _pill(
        draw, CARD_W - PAD, 34, period_label, 13,
        TEXT_SECONDARY, SURFACE, BORDER, bold=True, pad_x=12, h=28, align="right",
    )
    name_fnt = _font(26, True)
    mgr_name = _ellipsize(draw, mgr.get("managerName", "—"), name_fnt, INNER_W - pill_w - 20)
    _text(draw, PAD, 34, mgr_name, 26, TEXT, bold=True, anchor_y="m")
    _line(draw, PAD, 66, CARD_W - PAD, 66, BORDER, 1.2)

    bands: List[str] = []
    if include_sales:
        bands.append("sales")
    if include_calls:
        bands.append("calls")
    if include_tasks:
        bands.append("tasks")

    body_y = 82
    body_h = 458  # y=82..540
    gap = 16
    n = len(bands)
    col_w = (INNER_W - gap * (n - 1)) / float(n)
    calls = mgr.get("calls") or {}

    for idx, band in enumerate(bands):
        cx = PAD + idx * (col_w + gap)
        _round_rect(draw, cx, body_y, col_w, body_h, 18, fill=SURFACE, outline=BORDER, width=1.2)
        px = cx + 18
        pw = col_w - 36
        xr = cx + col_w - 18

        if band == "sales":
            _round_rect(draw, px, body_y + 20, 5, 18, 2.5, fill=INDIGO)
            _text(draw, px + 13, body_y + 29, L["band_sales"], 14, INDIGO, bold=True, anchor_y="m")
            _line(draw, px, body_y + 48, xr, body_y + 48, BORDER, 1.0)

            # Hero Revenue + winRate pill
            _text(draw, px, body_y + 64, L["lbl_revenue"], 13, TEXT_MUTED)
            rev_txt = _fmt_money(mgr.get("revenue") or 0)
            rev_fnt = _font(32, True)
            _text(draw, px, body_y + 84, _ellipsize(draw, rev_txt, rev_fnt, pw), 32, TEXT, bold=True)

            win_rate = float(mgr.get("winRate") or 0)
            closed_l = int(mgr.get("closedLeads") or 0)
            if win_rate >= 30:
                wr_fg, wr_bg, wr_bd = GOOD, GOOD_BG, GOOD_BORDER
            elif win_rate >= 15:
                wr_fg, wr_bg, wr_bd = WARN, WARN_BG, WARN_BORDER
            elif closed_l > 0:
                wr_fg, wr_bg, wr_bd = RISK, RISK_BG, RISK_BORDER
            else:
                wr_fg, wr_bg, wr_bd = TEXT_SECONDARY, SURFACE_ALT, BORDER
            _pill(
                draw, px, body_y + 144, f"{L['lbl_conversion']}: {win_rate:.1f}%", 12,
                wr_fg, wr_bg, wr_bd, bold=True, pad_x=10, h=26,
            )

            # Avg check + cycle inline
            avg_chk = _fmt_money(mgr.get("avgCheck") or 0)
            cycle_d = float(mgr.get("avgCycleDays") or 0)
            _text(draw, px, body_y + 174, f"{L['lbl_avg_check']}: {avg_chk}", 12, TEXT_SECONDARY, bold=True)
            _text(draw, xr, body_y + 174, L["avg_cycle"](cycle_d), 12, TEXT_MUTED, align="right")

            _line(draw, px, body_y + 204, xr, body_y + 204, BORDER, 1.0)

            # 2x2 stat grid
            sg = 10
            sw = (pw - sg) / 2.0
            sh = 104
            gy1 = body_y + 220
            gy2 = gy1 + sh + sg
            tot_l = int(mgr.get("totalLeads") or 0)
            won_l = int(mgr.get("wonLeads") or 0)
            lost_l = int(mgr.get("lostLeads") or 0)
            open_l = int(mgr.get("openLeads") or 0)
            lost_v = float(mgr.get("lostValue") or 0)
            open_v = float(mgr.get("openValue") or 0)

            _draw_stat_box(draw, px, gy1, sw, sh, L["lbl_deals_total"], str(tot_l), value_size=26)
            _draw_stat_box(
                draw, px + sw + sg, gy1, sw, sh, L["lbl_won"], str(won_l),
                value_color=GOOD if won_l > 0 else TEXT, value_size=26,
            )
            _draw_stat_box(
                draw, px, gy2, sw, sh, L["lbl_lost"], str(lost_l),
                value_color=DANGER if lost_l > 0 else TEXT, value_size=26,
                subtitle=_fmt_money(lost_v) if lost_v > 0 else None,
            )
            _draw_stat_box(
                draw, px + sw + sg, gy2, sw, sh, L["lbl_in_work"], str(open_l),
                value_size=26,
                subtitle=_fmt_money(open_v) if open_v > 0 else None,
            )

        elif band == "calls":
            _round_rect(draw, px, body_y + 20, 5, 18, 2.5, fill=SKY)
            _text(draw, px + 13, body_y + 29, L["band_calls"], 14, SKY, bold=True, anchor_y="m")
            _line(draw, px, body_y + 48, xr, body_y + 48, BORDER, 1.0)

            tot_c = int(calls.get("totalCalls") or 0)
            ans_c = int(calls.get("answeredCalls") or 0)
            miss_c = int(calls.get("missedCalls") or 0)
            in_c = int(calls.get("inboundCalls") or 0)
            out_c = int(calls.get("outboundCalls") or 0)
            tot_dur = _fmt_duration(int(calls.get("totalDurationSec") or 0), L)
            avg_dur = _fmt_duration(int(calls.get("answeredAvgDurationSec") or calls.get("avgDurationSec") or 0), L)

            _text(draw, px, body_y + 64, L["lbl_calls_total"], 13, TEXT_MUTED)
            _text(draw, px, body_y + 84, str(tot_c), 34, TEXT, bold=True)

            # Answered / Missed pills
            pw1 = _pill(
                draw, px, body_y + 148, f"{L['lbl_answered']}: {ans_c}", 12,
                GOOD if ans_c > 0 else TEXT_SECONDARY,
                GOOD_BG if ans_c > 0 else SURFACE_ALT,
                GOOD_BORDER if ans_c > 0 else BORDER,
                bold=True, pad_x=10, h=26,
            )
            if miss_c >= 5:
                m_fg, m_bg, m_bd = RISK, RISK_BG, RISK_BORDER
            elif miss_c > 0:
                m_fg, m_bg, m_bd = WARN, WARN_BG, WARN_BORDER
            else:
                m_fg, m_bg, m_bd = TEXT_SECONDARY, SURFACE_ALT, BORDER
            # Stack below if column narrow
            if pw1 + 120 > pw:
                _pill(draw, px, body_y + 180, f"{L['lbl_missed']}: {miss_c}", 12, m_fg, m_bg, m_bd, bold=True, pad_x=10, h=26)
            else:
                _pill(draw, px + pw1 + 8, body_y + 148, f"{L['lbl_missed']}: {miss_c}", 12, m_fg, m_bg, m_bd, bold=True, pad_x=10, h=26)

            _line(draw, px, body_y + 204, xr, body_y + 204, BORDER, 1.0)

            sg = 10
            sw = (pw - sg) / 2.0
            sh = 104
            gy1 = body_y + 220
            gy2 = gy1 + sh + sg
            _draw_stat_box(draw, px, gy1, sw, sh, L["lbl_inbound"], str(in_c), value_color=SKY, value_size=26)
            _draw_stat_box(draw, px + sw + sg, gy1, sw, sh, L["lbl_outbound"], str(out_c), value_color=INDIGO, value_size=26)
            _draw_stat_box(draw, px, gy2, sw, sh, L["lbl_total_dur"], tot_dur, value_size=21)
            _draw_stat_box(draw, px + sw + sg, gy2, sw, sh, L["lbl_avg_talk"], avg_dur, value_size=21)

        elif band == "tasks":
            no_task = int(mgr.get("noTaskLeads") or 0)
            overdue = int(mgr.get("overdueTasksLeads") or 0)
            has_issues = no_task > 0 or overdue > 0
            band_col = DANGER if has_issues else GOOD

            _round_rect(draw, px, body_y + 20, 5, 18, 2.5, fill=band_col)
            _text(draw, px + 13, body_y + 29, _ellipsize(draw, L["band_tasks"], _font(14, True), pw - 16), 14, band_col, bold=True, anchor_y="m")
            _line(draw, px, body_y + 48, xr, body_y + 48, BORDER, 1.0)

            # Prominent 2-col alert boxes
            sg = 10
            sw = (pw - sg) / 2.0
            _draw_stat_box(
                draw, px, body_y + 66, sw, 114, L["lbl_no_task"], str(no_task),
                value_color=DANGER if no_task > 0 else GOOD, value_size=34,
                bg=RISK_BG if no_task > 0 else GOOD_BG,
                border=RISK_BORDER if no_task > 0 else GOOD_BORDER,
            )
            _draw_stat_box(
                draw, px + sw + sg, body_y + 66, sw, 114, L["lbl_overdue"], str(overdue),
                value_color=DANGER if overdue > 0 else GOOD, value_size=34,
                bg=RISK_BG if overdue > 0 else GOOD_BG,
                border=RISK_BORDER if overdue > 0 else GOOD_BORDER,
            )

            _line(draw, px, body_y + 204, xr, body_y + 204, BORDER, 1.0)

            t_comp = int(mgr.get("tasksCompleted") or 0)
            t_tot = int(mgr.get("tasksTotal") or 0)
            skips = int(mgr.get("stageSkipsCount") or 0)
            fill_pct = float(mgr.get("fieldsFillPercent") or 0)
            skips_col = DANGER if skips >= 4 else (AMBER if skips > 0 else TEXT)
            fields_col = GOOD if fill_pct >= 80 else (TEXT if fill_pct >= 50 else WARN)
            fields_bar = GOOD_BAR if fill_pct >= 80 else (INDIGO if fill_pct >= 50 else WARN_BAR)

            _draw_stat_box(draw, px, body_y + 220, sw, 98, L["lbl_tasks"], f"{t_comp} / {t_tot}", value_size=22)
            _draw_stat_box(draw, px + sw + sg, body_y + 220, sw, 98, L["lbl_skips"], str(skips), value_color=skips_col, value_size=26)

            # Fields fill % + bar
            fy = body_y + 334
            _round_rect(draw, px, fy, pw, 98, 12, fill=BG, outline=BORDER, width=1.0)
            _text(draw, px + 14, fy + 16, L["lbl_fields"], 13, TEXT_MUTED)
            _text(draw, xr - 14, fy + 14, f"{fill_pct:.0f}%", 24, fields_col, bold=True, align="right")
            _draw_progress_bar(draw, px + 14, fy + 62, pw - 28, 12, fill_pct, fields_bar, TRACK)

    _draw_footer(draw, brand_name, period_label)
    return img


# =====================================================================
# Radar helper (compact for 16:10 left column)
# =====================================================================

def _draw_radar_chart(
    draw: ImageDraw.ImageDraw,
    axes: List[Dict[str, Any]],
    *,
    cx: float,
    cy: float,
    radius: float,
    score: float,
    show_team_avg: bool,
    box_w: float,
) -> None:
    axes = axes[:8]
    n = len(axes)
    if n < 3:
        return

    for ring in (0.25, 0.5, 0.75, 1.0):
        pts = [
            (
                cx + math.cos(-math.pi / 2 + 2 * math.pi * i / n) * radius * ring,
                cy + math.sin(-math.pi / 2 + 2 * math.pi * i / n) * radius * ring,
            )
            for i in range(n)
        ]
        draw.polygon([(p[0] * SCALE, p[1] * SCALE) for p in pts], outline=BORDER_STRONG if ring == 1.0 else BORDER, width=max(1, SCALE))

    for i in range(n):
        ang = -math.pi / 2 + 2 * math.pi * i / n
        _line(draw, cx, cy, cx + math.cos(ang) * radius, cy + math.sin(ang) * radius, BORDER, 1.0)

    if show_team_avg:
        avg_pts = []
        has_any = False
        for i, ax in enumerate(axes):
            t_pct = ax.get("teamAvgPercent")
            if t_pct is not None:
                has_any = True
            frac = max(0.0, min(1.0, float(t_pct or 0) / 100.0))
            ang = -math.pi / 2 + 2 * math.pi * i / n
            avg_pts.append((cx + math.cos(ang) * radius * frac, cy + math.sin(ang) * radius * frac))
        if has_any:
            _dashed_poly(draw, avg_pts, "#64748b", width=2.0, dash=6.0, gap=4.0)

    _, bar_col, _, _, fill_rgba = _score_theme(score)
    mgr_pts = []
    for i, ax in enumerate(axes):
        frac = max(0.0, min(1.0, float(ax.get("compliancePercent") or 0) / 100.0))
        ang = -math.pi / 2 + 2 * math.pi * i / n
        mgr_pts.append((cx + math.cos(ang) * radius * frac, cy + math.sin(ang) * radius * frac))
    draw.polygon([(p[0] * SCALE, p[1] * SCALE) for p in mgr_pts], fill=fill_rgba, outline=bar_col, width=max(2, int(2.2 * SCALE)))
    for px, py in mgr_pts:
        r = 3.8
        draw.ellipse(((px - r) * SCALE, (py - r) * SCALE, (px + r) * SCALE, (py + r) * SCALE), fill=bar_col, outline=BG, width=SCALE)

    # Short crisp spoke labels + %
    lbl_fnt = _font(11, True)
    max_lbl_w = min(115, box_w * 0.28)
    for i, ax in enumerate(axes):
        ang = -math.pi / 2 + 2 * math.pi * i / n
        lx = cx + math.cos(ang) * (radius + 16)
        ly = cy + math.sin(ang) * (radius + 16)
        c = math.cos(ang)
        if c > 0.25:
            align = "left"
        elif c < -0.25:
            align = "right"
        else:
            align = "center"
        title = _ellipsize(draw, ax.get("ruleTitle") or "", lbl_fnt, max_lbl_w)
        pct_val = f"{round(float(ax.get('compliancePercent') or 0))}%"
        _text(draw, lx, ly - 6, title, 11, TEXT_SECONDARY, bold=True, align=align, anchor_y="m")
        _text(draw, lx, ly + 8, pct_val, 11, TEXT_MUTED, align=align, anchor_y="m")


# =====================================================================
# Card 2: Manager Modules Card (QC + Anomalies, 16:10 executive split)
# =====================================================================

def render_manager_modules_card(
    mgr: Dict[str, Any],
    *,
    brand_name: str,
    period_label: str,
    lang: str = "ru",
    want_qc: bool = False,
    want_anom: bool = False,
) -> Image.Image:
    L = _get_labels(lang)
    img, draw = _new_card()

    calls = mgr.get("calls") or {}
    anom = mgr.get("anomalies") or {}
    qc_score = float(calls.get("avgScore") or 0)
    rules: List[Dict[str, Any]] = calls.get("rulesCompliance") or []
    mistakes: List[Dict[str, Any]] = calls.get("topMistakes") or []
    has_team_avg = bool(mgr.get("hasTeamAvg"))

    # Header (y=0..68)
    score_block_w = 132 if want_qc else 0
    if want_qc:
        sc_fg, _, sc_bg, sc_bd, _ = _score_theme(qc_score)
        score_str = f"{qc_score:.0f}" if qc_score > 0 else "—"
        _round_rect(draw, CARD_W - PAD - 116, 12, 116, 46, 12, fill=sc_bg, outline=sc_bd, width=1.2)
        _text(draw, CARD_W - PAD - 58, 29, score_str, 26, sc_fg, bold=True, align="center", anchor_y="m")
        _text(draw, CARD_W - PAD - 58, 49, L["qc_score_label"], 10, sc_fg, bold=True, align="center", anchor_y="m")

    name_fnt = _font(25, True)
    pill_label = L["modules_pill"] if (want_qc and want_anom) else (L["qc_pill"] if want_qc else L["anom_title"])
    mgr_name = _ellipsize(draw, mgr.get("managerName", "—"), name_fnt, INNER_W - score_block_w - 24)
    _text(draw, PAD, 24, mgr_name, 25, TEXT, bold=True, anchor_y="m")
    _pill(
        draw, PAD, 50, f"{pill_label} · {period_label}", 11,
        GOOD if want_qc else DANGER,
        GOOD_BG if want_qc else RISK_BG,
        GOOD_BORDER if want_qc else RISK_BORDER,
        bold=True, pad_x=10, h=20,
    )
    _line(draw, PAD, 68, CARD_W - PAD, 68, BORDER, 1.2)

    # Anomaly-only 4-column horizontal KPI row
    if not want_qc and want_anom:
        anom_deals = int(anom.get("anomalyDealsCount") or 0)
        fault = int(anom.get("managerFaultCount") or 0)
        stale = int(mgr.get("staleLeads") or 0)
        skips = int(mgr.get("stageSkipsCount") or 0)
        items = [
            (L["lbl_anomalies"], str(anom_deals), RISK if anom_deals > 0 else GOOD, RISK_BG if anom_deals > 0 else GOOD_BG, RISK_BORDER if anom_deals > 0 else GOOD_BORDER),
            (L["lbl_fault"], str(fault), RISK if fault > 0 else GOOD, RISK_BG if fault > 0 else GOOD_BG, RISK_BORDER if fault > 0 else GOOD_BORDER),
            (L["lbl_stale"], str(stale), WARN if stale > 0 else GOOD, WARN_BG if stale > 0 else GOOD_BG, WARN_BORDER if stale > 0 else GOOD_BORDER),
            (L["lbl_skips"], str(skips), WARN if skips > 0 else GOOD, WARN_BG if skips > 0 else GOOD_BG, WARN_BORDER if skips > 0 else GOOD_BORDER),
        ]
        gap = 16
        tw = (INNER_W - gap * 3) / 4.0
        ty = 204
        th = 206
        for i, (lbl, val, fg, bg, bd) in enumerate(items):
            tx = PAD + i * (tw + gap)
            _round_rect(draw, tx, ty, tw, th, 18, fill=bg, outline=bd, width=1.4)
            _text(draw, tx + tw / 2.0, ty + 52, _ellipsize(draw, lbl, _font(14, True), tw - 24), 14, TEXT_SECONDARY, bold=True, align="center", anchor_y="m")
            _text(draw, tx + tw / 2.0, ty + 126, val, 52, fg, bold=True, align="center", anchor_y="m")
        _draw_footer(draw, brand_name, period_label)
        return img

    # Two-column executive QC split
    body_top = 82
    body_bottom = 474 if want_anom else 540
    body_h = body_bottom - body_top
    col_gap = 16
    left_w = int((INNER_W - col_gap) * 0.47)
    right_w = INNER_W - col_gap - left_w
    left_x = PAD
    right_x = PAD + left_w + col_gap

    # LEFT COLUMN: Radar chart (or compact bars if 1-2 rules)
    _round_rect(draw, left_x, body_top, left_w, body_h, 18, fill=SURFACE, outline=BORDER, width=1.2)
    if len(rules) >= 3:
        rad = min(104.0, (body_h - 118) / 2.0, (left_w - 190) / 2.0)
        rad = max(72.0, rad)
        _draw_radar_chart(
            draw, rules,
            cx=left_x + left_w / 2.0,
            cy=body_top + (body_h - 32) / 2.0 + 4,
            radius=rad,
            score=qc_score,
            show_team_avg=has_team_avg,
            box_w=left_w,
        )
        # Compact legend
        ly = body_top + body_h - 20
        _, bar_col, _, _, _ = _score_theme(qc_score)
        leg_fnt = _font(12, True)
        w1 = _measure_w(draw, L["manager_legend"], leg_fnt) + 18
        w2 = (_measure_w(draw, L["team_avg_legend"], leg_fnt) + 30) if has_team_avg else 0
        total_lw = w1 + (20 + w2 if has_team_avg else 0)
        lx = left_x + left_w / 2.0 - total_lw / 2.0
        _round_rect(draw, lx, ly - 5, 10, 10, 3, fill=bar_col)
        _text(draw, lx + 15, ly, L["manager_legend"], 12, TEXT_SECONDARY, bold=True, anchor_y="m")
        if has_team_avg:
            lx += w1 + 20
            _dashed_poly(draw, [(lx, ly), (lx + 20, ly)], "#64748b", width=2.2, dash=5, gap=3)
            _text(draw, lx + 26, ly, L["team_avg_legend"], 12, TEXT_MUTED, bold=True, anchor_y="m")
    elif rules:
        _text(draw, left_x + 20, body_top + 24, L["qc_weak_rules"], 14, TEXT_SECONDARY, bold=True)
        ry = body_top + 64
        for ax in rules:
            pct = float(ax.get("compliancePercent") or 0)
            tc, bc, _, _, _ = _score_theme(pct)
            _text(draw, left_x + 20, ry, _ellipsize(draw, ax.get("ruleTitle") or "—", _font(14, True), left_w - 86), 14, TEXT, bold=True)
            _text(draw, left_x + left_w - 20, ry, f"{round(pct)}%", 14, tc, bold=True, align="right")
            _draw_progress_bar(draw, left_x + 20, ry + 26, left_w - 40, 10, pct, bc, TRACK, ax.get("teamAvgPercent"))
            ry += 78
    else:
        audited = int(calls.get("analyzedCalls") or 0)
        low_c = int(calls.get("lowScoreCalls") or 0)
        _draw_stat_box(draw, left_x + 20, body_top + 40, left_w - 40, 110, L["kpi_audited"], str(audited), value_size=34)
        _draw_stat_box(
            draw, left_x + 20, body_top + 170, left_w - 40, 110, L["kpi_low_calls"], str(low_c),
            value_color=RISK if low_c > 0 else GOOD, value_size=34,
            bg=RISK_BG if low_c > 0 else GOOD_BG,
            border=RISK_BORDER if low_c > 0 else GOOD_BORDER,
        )

    # RIGHT COLUMN: Mini-pills + Top 5 Mistakes (FIX: no longer hidden by rules!)
    audited = int(calls.get("analyzedCalls") or 0)
    low_c = int(calls.get("lowScoreCalls") or 0)
    pill_gap = 10
    p_w = (right_w - pill_gap) / 2.0
    _round_rect(draw, right_x, body_top, p_w, 42, 12, fill=SURFACE, outline=BORDER, width=1.1)
    _text(draw, right_x + 14, body_top + 21, L["kpi_audited"], 12, TEXT_MUTED, bold=True, anchor_y="m")
    _text(draw, right_x + p_w - 14, body_top + 21, str(audited), 18, TEXT, bold=True, align="right", anchor_y="m")

    _round_rect(
        draw, right_x + p_w + pill_gap, body_top, p_w, 42, 12,
        fill=RISK_BG if low_c > 0 else GOOD_BG,
        outline=RISK_BORDER if low_c > 0 else GOOD_BORDER,
        width=1.1,
    )
    _text(draw, right_x + p_w + pill_gap + 14, body_top + 21, L["kpi_low_calls"], 12, RISK if low_c > 0 else GOOD, bold=True, anchor_y="m")
    _text(draw, right_x + right_w - 14, body_top + 21, str(low_c), 18, RISK if low_c > 0 else GOOD, bold=True, align="right", anchor_y="m")

    list_top = body_top + 54
    list_h = body_bottom - list_top
    _round_rect(draw, right_x, list_top, right_w, list_h, 18, fill=SURFACE, outline=BORDER, width=1.2)

    if mistakes:
        _text(draw, right_x + 18, list_top + 20, L["qc_mistakes"], 14, TEXT_SECONDARY, bold=True, anchor_y="m")
        hidden = max(0, len(mistakes) - 5)
        if hidden > 0:
            _text(draw, right_x + right_w - 18, list_top + 20, L["more_count"](hidden), 12, TEXT_MUTED, bold=True, align="right", anchor_y="m")

        shown = mistakes[:5]
        inner_top = list_top + 38
        avail_h = list_h - 50
        card_gap = 7
        row_h = min(64, max(44, (avail_h - card_gap * (len(shown) - 1)) / float(len(shown))))
        m_fnt = _font(13, True)
        for idx, ms in enumerate(shown):
            ry = inner_top + idx * (row_h + card_gap)
            _round_rect(draw, right_x + 14, ry, right_w - 28, row_h, 10, fill=BG, outline=BORDER, width=1.0)
            _dot(draw, right_x + 28, ry + row_h / 2.0, 4.0, RISK_BAR)
            cnt_txt = f"×{int(ms.get('count') or 0)}"
            badge_w = _pill(draw, right_x + right_w - 22, ry + row_h / 2.0, cnt_txt, 12, RISK, RISK_BG, RISK_BORDER, bold=True, pad_x=8, h=22, align="right")
            text_max_w = right_w - 28 - 32 - badge_w - 16
            lines = _wrap_lines(draw, ms.get("mistake") or "—", m_fnt, text_max_w, max_lines=2)
            if len(lines) == 1:
                _text(draw, right_x + 40, ry + row_h / 2.0, lines[0], 13, TEXT, bold=True, anchor_y="m")
            else:
                line_gap = 16
                start_y = ry + row_h / 2.0 - line_gap / 2.0
                _text(draw, right_x + 40, start_y, lines[0], 13, TEXT, bold=True, anchor_y="m")
                _text(draw, right_x + 40, start_y + line_gap, lines[1], 13, TEXT, bold=True, anchor_y="m")
    elif rules:
        sorted_weak = sorted(rules, key=lambda r: float(r.get("compliancePercent") or 0))
        _text(draw, right_x + 18, list_top + 20, L["qc_weak_rules"], 14, TEXT_SECONDARY, bold=True, anchor_y="m")
        hidden = max(0, len(sorted_weak) - 4)
        if hidden > 0:
            _text(draw, right_x + right_w - 18, list_top + 20, L["more_count"](hidden), 12, TEXT_MUTED, bold=True, align="right", anchor_y="m")
        shown_r = sorted_weak[:4]
        ry = list_top + 48
        step = max(54, min(72, (list_h - 60) / float(len(shown_r))))
        r_fnt = _font(13, True)
        for ax in shown_r:
            pct = float(ax.get("compliancePercent") or 0)
            tc, bc, _, _, _ = _score_theme(pct)
            _text(draw, right_x + 18, ry, _ellipsize(draw, ax.get("ruleTitle") or "—", r_fnt, right_w - 86), 13, TEXT, bold=True)
            _text(draw, right_x + right_w - 18, ry, f"{round(pct)}%", 13, tc, bold=True, align="right")
            _draw_progress_bar(draw, right_x + 18, ry + 22, right_w - 36, 10, pct, bc, TRACK, ax.get("teamAvgPercent"))
            ry += step
    else:
        _round_rect(draw, right_x + 20, list_top + list_h / 2.0 - 44, right_w - 40, 88, 14, fill=GOOD_BG, outline=GOOD_BORDER, width=1.2)
        _text(draw, right_x + right_w / 2.0, list_top + list_h / 2.0, L["qc_no_mistakes"], 15, GOOD, bold=True, align="center", anchor_y="m")

    # Bottom Anomaly Strip (only when want_qc and want_anom, y=486..544)
    if want_anom:
        sy = 486
        sh = 56
        _round_rect(draw, PAD, sy, INNER_W, sh, 14, fill=SURFACE, outline=BORDER, width=1.2)
        anom_deals = int(anom.get("anomalyDealsCount") or 0)
        fault = int(anom.get("managerFaultCount") or 0)
        stale = int(mgr.get("staleLeads") or 0)
        skips = int(mgr.get("stageSkipsCount") or 0)
        strip_items = [
            (L["lbl_anomalies"], str(anom_deals), RISK if anom_deals > 0 else GOOD),
            (L["lbl_fault"], str(fault), RISK if fault > 0 else GOOD),
            (L["lbl_stale"], str(stale), WARN if stale > 0 else TEXT_MUTED),
            (L["lbl_skips"], str(skips), WARN if skips > 0 else TEXT_MUTED),
        ]
        sw = INNER_W / 4.0
        for idx, (lbl, val, col) in enumerate(strip_items):
            sx = PAD + idx * sw
            if idx > 0:
                _line(draw, sx, sy + 12, sx, sy + sh - 12, BORDER, 1.0)
            _text(draw, sx + 18, sy + sh / 2.0, _ellipsize(draw, lbl, _font(12, True), sw - 68), 12, TEXT_MUTED, bold=True, anchor_y="m")
            _text(draw, sx + sw - 18, sy + sh / 2.0, val, 22, col, bold=True, align="right", anchor_y="m")

    _draw_footer(draw, brand_name, period_label)
    return img


# =====================================================================
# Card 3: Loss Reasons Card (16:10 wide layout, up to 7 items)
# =====================================================================

def render_loss_reasons_card(
    mgr: Dict[str, Any],
    *,
    brand_name: str,
    period_label: str,
    lang: str = "ru",
) -> Image.Image:
    L = _get_labels(lang)
    img, draw = _new_card()

    pill_w = _pill(draw, CARD_W - PAD, 34, period_label, 13, TEXT_SECONDARY, SURFACE, BORDER, bold=True, pad_x=12, h=28, align="right")
    _text(draw, PAD, 26, _ellipsize(draw, mgr.get("managerName", "—"), _font(25, True), INNER_W - pill_w - 20), 25, TEXT, bold=True, anchor_y="m")
    _text(draw, PAD, 52, L["loss_title"], 13, RISK, bold=True, anchor_y="m")
    _line(draw, PAD, 68, CARD_W - PAD, 68, BORDER, 1.2)

    reasons: List[Dict[str, Any]] = mgr.get("topLossReasons") or []
    total_cnt = sum(int(r.get("count") or 0) for r in reasons) or 1
    max_cnt = max([int(r.get("count") or 0) for r in reasons] or [1])
    shown = reasons[:7]

    use_two_cols = len(shown) > 3
    if use_two_cols:
        col_gap = 20
        cw = (INNER_W - col_gap) / 2.0
        row_h = 92
        row_gap = 14
        start_y = 92
        for idx, lr in enumerate(shown):
            col = idx % 2
            row = idx // 2
            x = PAD + col * (cw + col_gap)
            y = start_y + row * (row_h + row_gap)
            _draw_loss_row(draw, x, y, cw, row_h, lr, total_cnt, max_cnt, L)
    else:
        y = 108
        for lr in shown:
            _draw_loss_row(draw, PAD, y, INNER_W, 112, lr, total_cnt, max_cnt, L)
            y += 130

    rem = len(reasons) - len(shown)
    if rem > 0:
        _text(draw, PAD, 528, L["more_count"](rem), 13, TEXT_MUTED, bold=True)

    _draw_footer(draw, brand_name, period_label)
    return img


def _draw_loss_row(
    draw: ImageDraw.ImageDraw,
    x: float,
    y: float,
    w: float,
    h: float,
    lr: Dict[str, Any],
    total_cnt: int,
    max_cnt: int,
    L: Dict[str, Any],
) -> None:
    _round_rect(draw, x, y, w, h, 14, fill=SURFACE, outline=BORDER, width=1.1)
    cnt = int(lr.get("count") or 0)
    val_txt = _fmt_money(float(lr.get("lostValue") or 0))
    share = (cnt / total_cnt) * 100.0
    right_txt = f"{cnt} {L['unit_pcs']} · {val_txt}"
    rfnt = _font(14, True)
    rw = _measure_w(draw, right_txt, rfnt)
    _text(draw, x + 16, y + 22, _ellipsize(draw, lr.get("reason", "—"), rfnt, w - rw - 44), 14, TEXT, bold=True, anchor_y="m")
    _text(draw, x + w - 16, y + 22, right_txt, 14, TEXT_SECONDARY, bold=True, align="right", anchor_y="m")
    _draw_progress_bar(draw, x + 16, y + h / 2.0 - 2, w - 32, 12, max(4.0, (cnt / max_cnt) * 100.0), RISK_BAR, TRACK)
    _text(draw, x + 16, y + h - 18, f"{share:.0f}%", 12, TEXT_MUTED, bold=True, anchor_y="m")


# =====================================================================
# Card 4: QC Continuation Page (16:10 2-col grid, up to 8 items)
# =====================================================================

def _build_qc_continuation_items(mgr: Dict[str, Any]) -> List[Dict[str, Any]]:
    calls = mgr.get("calls") or {}
    rules = calls.get("rulesCompliance") or []
    mistakes = calls.get("topMistakes") or []
    items: List[Dict[str, Any]] = []
    # Include all remaining rules and extra mistakes (beyond top 5 shown on Card 2)
    sorted_weak = sorted(rules, key=lambda r: float(r.get("compliancePercent") or 0))
    for r in sorted_weak:
        items.append({"kind": "rule", "data": r})
    for m in mistakes[5:]:
        items.append({"kind": "mistake", "data": m})
    return items


def render_qc_continuation_page(
    mgr: Dict[str, Any],
    items_slice: List[Dict[str, Any]],
    *,
    page_num: int,
    total_pages: int,
    brand_name: str,
    period_label: str,
    lang: str = "ru",
) -> Image.Image:
    L = _get_labels(lang)
    img, draw = _new_card()

    page_txt = L["page_of"](page_num, total_pages)
    pw = _pill(draw, CARD_W - PAD, 34, page_txt, 12, TEXT_SECONDARY, SURFACE, BORDER, bold=True, pad_x=12, h=26, align="right")
    _text(draw, PAD, 25, _ellipsize(draw, mgr.get("managerName", "—"), _font(24, True), INNER_W - pw - 20), 24, TEXT, bold=True, anchor_y="m")
    _text(draw, PAD, 51, f"{L['qc_rules_all']} · {period_label}", 12, TEXT_MUTED, anchor_y="m")
    _line(draw, PAD, 68, CARD_W - PAD, 68, BORDER, 1.2)

    col_gap = 16
    row_gap = 12
    cw = (INNER_W - col_gap) / 2.0
    ch = 104
    start_y = 86
    title_fnt = _font(13, True)

    for idx, it in enumerate(items_slice[:QC_EXTRA_ITEMS_PER_PAGE]):
        col = idx % 2
        row = idx // 2
        x = PAD + col * (cw + col_gap)
        y = start_y + row * (ch + row_gap)
        _round_rect(draw, x, y, cw, ch, 14, fill=SURFACE, outline=BORDER, width=1.1)

        if it["kind"] == "rule":
            r = it["data"]
            pct = float(r.get("compliancePercent") or 0)
            tc, bc, _, _, _ = _score_theme(pct)
            _text(draw, x + 16, y + 24, _ellipsize(draw, r.get("ruleTitle") or "—", title_fnt, cw - 84), 13, TEXT, bold=True, anchor_y="m")
            _text(draw, x + cw - 16, y + 24, f"{round(pct)}%", 15, tc, bold=True, align="right", anchor_y="m")
            _draw_progress_bar(draw, x + 16, y + 50, cw - 32, 10, pct, bc, TRACK, r.get("teamAvgPercent"))
            detail = f"{int(r.get('passedCount') or 0)} / {int(r.get('totalCount') or 0)}"
            _text(draw, x + 16, y + 80, detail, 12, TEXT_MUTED, anchor_y="m")
        else:
            m = it["data"]
            _dot(draw, x + 24, y + ch / 2.0, 4.0, RISK_BAR)
            cnt_txt = f"×{int(m.get('count') or 0)}"
            bw = _pill(draw, x + cw - 16, y + ch / 2.0, cnt_txt, 12, RISK, RISK_BG, RISK_BORDER, bold=True, pad_x=9, h=24, align="right")
            lines = _wrap_lines(draw, m.get("mistake") or "—", title_fnt, cw - 52 - bw - 12, max_lines=3)
            if len(lines) == 1:
                _text(draw, x + 36, y + ch / 2.0, lines[0], 13, TEXT, bold=True, anchor_y="m")
            else:
                lg = 17
                sy = y + ch / 2.0 - lg * (len(lines) - 1) / 2.0
                for li, line in enumerate(lines):
                    _text(draw, x + 36, sy + li * lg, line, 13, TEXT, bold=True, anchor_y="m")

    _draw_footer(draw, brand_name, period_label)
    return img


# =====================================================================
# Encoding & Album Builder
# =====================================================================

def _encode_image(img: Image.Image, fmt: str = "png") -> Tuple[bytes, str, str]:
    buf = io.BytesIO()
    f = (fmt or "png").lower()
    if f in ("jpg", "jpeg"):
        rgb = img.convert("RGB")
        rgb.save(buf, format="JPEG", quality=94, optimize=True)
        return buf.getvalue(), "image/jpeg", "jpg"
    img.convert("RGB").save(buf, format="PNG", optimize=True)
    return buf.getvalue(), "image/png", "png"


def build_manager_report_cards(
    mgr: Dict[str, Any],
    *,
    settings: Dict[str, Any],
    qc_available: bool,
    anomaly_available: bool,
    brand_name: str,
    period_label: str,
) -> List[Tuple[str, bytes, str]]:
    """
    Renders enabled 16:10 landscape cards (1920x1200px) for a single manager.
    Continuation pages are ONLY rendered when settings['include_qc_details'] is True.
    Caps total album cards to 10 (Telegram sendMediaGroup limit).
    """
    lang = "uz" if settings.get("language") == "uz" else "ru"
    fmt = "jpg" if settings.get("format") == "jpg" else "png"
    inc_sales = bool(settings.get("include_sales", True))
    inc_calls = bool(settings.get("include_calls", True))
    inc_tasks = bool(settings.get("include_tasks", True))
    inc_loss = bool(settings.get("include_loss_reasons", False))
    inc_qc = bool(settings.get("include_qc", True))
    inc_qc_details = bool(settings.get("include_qc_details", False))
    inc_anom = bool(settings.get("include_anomalies", True))

    slug = f"mgr_{mgr.get('managerId', 0)}"
    images: List[Tuple[str, Image.Image]] = []

    if inc_sales or inc_calls or inc_tasks:
        crm_img = render_manager_crm_card(
            mgr,
            brand_name=brand_name,
            period_label=period_label,
            lang=lang,
            include_sales=inc_sales,
            include_calls=inc_calls,
            include_tasks=inc_tasks,
        )
        images.append((f"{slug}_crm", crm_img))

    if inc_loss and (mgr.get("topLossReasons") or []):
        loss_img = render_loss_reasons_card(
            mgr,
            brand_name=brand_name,
            period_label=period_label,
            lang=lang,
        )
        images.append((f"{slug}_losses", loss_img))

    calls = mgr.get("calls") or {}
    anom = mgr.get("anomalies") or {}
    has_qc_data = int(calls.get("analyzedCalls") or 0) > 0 or bool(calls.get("rulesCompliance"))
    has_anom_data = int(anom.get("anomalyDealsCount") or 0) > 0 or int(anom.get("managerFaultCount") or 0) > 0

    want_qc = bool(inc_qc and qc_available and has_qc_data)
    want_anom = bool(inc_anom and anomaly_available and has_anom_data)

    if want_qc or want_anom:
        mod_img = render_manager_modules_card(
            mgr,
            brand_name=brand_name,
            period_label=period_label,
            lang=lang,
            want_qc=want_qc,
            want_anom=want_anom,
        )
        images.append((f"{slug}_modules", mod_img))

    if want_qc and inc_qc_details:
        cont_items = _build_qc_continuation_items(mgr)
        if cont_items:
            total_extra = math.ceil(len(cont_items) / QC_EXTRA_ITEMS_PER_PAGE)
            total_pages = 1 + total_extra
            for pi in range(total_extra):
                if len(images) >= MAX_TELEGRAM_ALBUM_CARDS:
                    break
                sl = cont_items[pi * QC_EXTRA_ITEMS_PER_PAGE : (pi + 1) * QC_EXTRA_ITEMS_PER_PAGE]
                c_img = render_qc_continuation_page(
                    mgr, sl,
                    page_num=pi + 2,
                    total_pages=total_pages,
                    brand_name=brand_name,
                    period_label=period_label,
                    lang=lang,
                )
                images.append((f"{slug}_qc_p{pi + 2}", c_img))

    encoded: List[Tuple[str, bytes, str]] = []
    for base_name, im in images[:MAX_TELEGRAM_ALBUM_CARDS]:
        raw_bytes, mime, ext = _encode_image(im, fmt)
        encoded.append((f"{base_name}.{ext}", raw_bytes, mime))
    return encoded
