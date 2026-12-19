"""
Pillow-based high-DPI 16:10 landscape (1920x1200px, logical 960x600 @ 2x) report card renderer.
Features crisp 4x-supersampled Lucide-style geometric vector icons and generous multi-line wrapping
to eliminate unnecessary ellipsis truncation across Russian (Cyrillic) and Uzbek (Latin/Cyrillic).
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

_FONT_CACHE: Dict[Tuple[float, bool], ImageFont.FreeTypeFont | ImageFont.ImageFont] = {}
_ICON_CACHE: Dict[Tuple[str, int, str], Image.Image] = {}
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


def _font(size: float, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    key = (round(float(size), 1), bool(bold))
    cached = _FONT_CACHE.get(key)
    if cached is not None:
        return cached
    reg_path, bold_path = _resolve_font_paths()
    path = bold_path if bold else reg_path
    if path:
        try:
            f = ImageFont.truetype(path, max(10, int(round(size * SCALE))))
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


# =====================================================================
# Crisp 4x-supersampled geometric vector icons (NO emojis)
# =====================================================================

def _get_icon_image(name: str, size_logical: int, color: str) -> Image.Image:
    """Renders a Lucide-style stroke icon on a 4x supersampled canvas for razor-sharp antialiasing."""
    key = (name, int(size_logical), color)
    cached = _ICON_CACHE.get(key)
    if cached is not None:
        return cached

    target_px = max(8, int(round(size_logical * SCALE)))
    hi_px = target_px * 4  # 4x supersample
    im = Image.new("RGBA", (hi_px, hi_px), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    col = _hex_rgba(color, 255)
    # Stroke width in normalized 24x24 Lucide coordinate space
    u = hi_px / 24.0
    sw = max(2, int(round(2.15 * u)))

    def p(x: float, y: float) -> Tuple[float, float]:
        return (x * u, y * u)

    def ln(x1: float, y1: float, x2: float, y2: float, w: int = sw) -> None:
        d.line([p(x1, y1), p(x2, y2)], fill=col, width=w)

    def poly(pts: List[Tuple[float, float]], closed: bool = False, w: int = sw) -> None:
        scaled = [p(x, y) for x, y in pts]
        if closed:
            scaled.append(scaled[0])
        d.line(scaled, fill=col, width=w, joint="curve")

    if name == "calendar":
        d.rounded_rectangle([p(3, 5), p(21, 21)], radius=2.5 * u, outline=col, width=sw)
        ln(3, 10, 21, 10)
        ln(8, 3, 8, 7)
        ln(16, 3, 16, 7)

    elif name == "trending_up":
        poly([(2.5, 17), (9, 10.5), (13.5, 15), (21.5, 7)])
        poly([(16, 7), (21.5, 7), (21.5, 12.5)])

    elif name == "phone":
        # Clean handset curve in Lucide silhouette
        poly(
            [
                (5, 4), (9, 4), (10.5, 8.5), (8.2, 10.5),
                (10.5, 13.5), (13.5, 15.8), (15.5, 13.5),
                (20, 15), (20, 19), (18, 20), (13, 19),
                (7, 13), (4, 7), (5, 4),
            ],
            closed=False,
        )

    elif name == "arrow_in":
        # Incoming call arrow (↙)
        ln(18.5, 5.5, 6, 18)
        poly([(6, 10.5), (6, 18), (13.5, 18)])

    elif name == "arrow_out":
        # Outgoing call arrow (↗)
        ln(5.5, 18.5, 18, 6)
        poly([(10.5, 6), (18, 6), (18, 13.5)])

    elif name == "missed":
        # Clean compact diagonal cross
        ln(6.5, 6.5, 17.5, 17.5)
        ln(17.5, 6.5, 6.5, 17.5)

    elif name == "clock":
        d.ellipse([p(3, 3), p(21, 21)], outline=col, width=sw)
        ln(12, 7, 12, 12)
        ln(12, 12, 15.8, 14.2)

    elif name == "check_square":
        d.rounded_rectangle([p(3.5, 3.5), p(20.5, 20.5)], radius=3 * u, outline=col, width=sw)
        poly([(8, 12.2), (11, 15.2), (16.5, 9)])

    elif name == "check_circle":
        d.ellipse([p(3, 3), p(21, 21)], outline=col, width=sw)
        poly([(8, 12.3), (11, 15.2), (16.2, 9.2)])

    elif name == "alert_triangle":
        poly([(12, 3.5), (21, 19.5), (3, 19.5)], closed=True)
        ln(12, 9.5, 12, 13.8)
        r = 1.2 * u
        d.ellipse([(12 * u - r, 16.6 * u - r), (12 * u + r, 16.6 * u + r)], fill=col)

    elif name == "shield_check":
        poly([(12, 2.8), (20, 6.2), (19.5, 13), (12, 21), (4.5, 13), (4, 6.2)], closed=True)
        poly([(8.5, 12.2), (11.2, 14.8), (15.8, 9.5)])

    elif name == "alert_circle":
        d.ellipse([p(3, 3), p(21, 21)], outline=col, width=sw)
        ln(12, 7.8, 12, 12.8)
        r = 1.25 * u
        d.ellipse([(12 * u - r, 16.0 * u - r), (12 * u + r, 16.0 * u + r)], fill=col)

    elif name == "list_checks":
        ln(10, 6.5, 20.5, 6.5)
        ln(10, 12, 20.5, 12)
        ln(10, 17.5, 20.5, 17.5)
        poly([(3.5, 6.5), (5, 8), (7.5, 5)])
        poly([(3.5, 12), (5, 13.5), (7.5, 10.5)])
        poly([(3.5, 17.5), (5, 19), (7.5, 16)])

    elif name == "loss_trend":
        poly([(2.5, 7), (9, 13.5), (13.5, 9), (21.5, 17)])
        poly([(16, 17), (21.5, 17), (21.5, 11.5)])

    out = im.resize((target_px, target_px), Image.LANCZOS)
    _ICON_CACHE[key] = out
    return out


def _draw_icon(
    canvas: Image.Image,
    name: str,
    cx: float,
    cy: float,
    size_logical: int,
    color: str,
) -> None:
    """Alpha-composites a crisp antialiased icon centered at logical (cx, cy)."""
    ico = _get_icon_image(name, size_logical, color)
    w, h = ico.size
    px = int(round(cx * SCALE - w / 2.0))
    py = int(round(cy * SCALE - h / 2.0))
    canvas.alpha_composite(ico, (px, py))


# =====================================================================
# Labels (tightened RU / UZ to avoid awkward wrapping or truncation)
# =====================================================================

def _get_labels(lang: str) -> Dict[str, Any]:
    if lang == "uz":
        return {
            "band_sales": "SOTUVLAR",
            "band_calls": "QO'NG'IROQLAR",
            "band_tasks": "VAZIFALAR VA INTIZOM",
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
            "lbl_missed": "O'tkaz.",
            "lbl_total_dur": "Jami vaqt",
            "lbl_avg_talk": "O'rt. suhbat",
            "lbl_no_task": "Vazifasiz",
            "lbl_overdue": "Kechikkan",
            "lbl_tasks": "Bajarildi",
            "lbl_skips": "Sakrashlar",
            "lbl_fields": "Maydonlar",
            "loss_title": "RAD ETISH SABABLARI",
            "unit_pcs": "ta",
            "more_count": lambda n: f"Yana {n} ta",
            "qc_pill": "SIFAT NAZORATI (OKK)",
            "modules_pill": "OKK VA ANOMALIYALAR",
            "anom_title": "ANOMALIYALAR",
            "qc_score_label": "ball",
            "lbl_anomalies": "Anomaliyalar",
            "lbl_fault": "Menejer aybi",
            "lbl_stale": "Qotgan >14k",
            "manager_legend": "Menejer",
            "team_avg_legend": "Jamoa",
            "kpi_audited": "Tekshirildi",
            "kpi_low_calls": "Past (<50)",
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
        "lbl_deals_total": "Сделок",
        "lbl_won": "Успешных",
        "lbl_lost": "Отказы",
        "lbl_in_work": "В работе",
        "lbl_calls_total": "Всего звонков",
        "lbl_inbound": "Входящие",
        "lbl_outbound": "Исходящие",
        "lbl_answered": "Отвечено",
        "lbl_missed": "Пропущено",
        "lbl_total_dur": "Общ. время",
        "lbl_avg_talk": "Ср. длит.",
        "lbl_no_task": "Без задач",
        "lbl_overdue": "Просрочено",
        "lbl_tasks": "Выполнено",
        "lbl_skips": "Пропуски",
        "lbl_fields": "Поля",
        "loss_title": "ПРИЧИНЫ ОТКАЗА",
        "unit_pcs": "шт.",
        "more_count": lambda n: f"Ещё {n}",
        "qc_pill": "КОНТРОЛЬ КАЧЕСТВА",
        "modules_pill": "ОКК И АНОМАЛИИ",
        "anom_title": "АНОМАЛИИ",
        "qc_score_label": "балл",
        "lbl_anomalies": "Аномалии",
        "lbl_fault": "Вина менеджера",
        "lbl_stale": "Зависли >14 дн",
        "manager_legend": "Менеджер",
        "team_avg_legend": "Команда",
        "kpi_audited": "Проверено",
        "kpi_low_calls": "Низкий (<50)",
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
    s = str(text or "").strip()
    if max_w <= 10:
        return "…"
    if _measure_w(draw, s, fnt) <= max_w:
        return s
    ell = "…"
    while s and _measure_w(draw, s + ell, fnt) > max_w:
        s = s[:-1]
    return (s.rstrip() + ell) if s else ell


def _wrap_lines(
    draw: ImageDraw.ImageDraw,
    text: str,
    fnt,
    max_w: float,
    max_lines: int = 3,
) -> List[str]:
    """Word-wraps cleanly up to max_lines; only truncates with ellipsis on overflow."""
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
    size: float,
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


def _pill(
    draw: ImageDraw.ImageDraw,
    canvas: Optional[Image.Image],
    x: float,
    y: float,
    text: str,
    size: float,
    fg: str,
    bg: str,
    border: Optional[str] = None,
    *,
    icon: Optional[str] = None,
    icon_color: Optional[str] = None,
    icon_size: int = 13,
    bold: bool = True,
    pad_x: float = 10,
    h: float = 25,
    align: str = "left",
) -> float:
    """Draws a rounded pill badge with optional leading crisp vector icon."""
    fnt = _font(size, bold)
    tw = _measure_w(draw, text, fnt)
    ico_space = (icon_size + 5) if (icon and canvas is not None) else 0
    pw = tw + pad_x * 2 + ico_space
    left = x if align == "left" else (x - pw if align == "right" else x - pw / 2.0)
    _round_rect(draw, left, y - h / 2.0, pw, h, h / 2.0, fill=bg, outline=border, width=1.0)
    tx = left + pad_x
    if icon and canvas is not None:
        _draw_icon(canvas, icon, tx + icon_size / 2.0, y, icon_size, icon_color or fg)
        tx += ico_space
    _text(draw, tx, y, text, size, fg, bold=bold, align="left", anchor_y="m")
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


def _draw_card_header(
    draw: ImageDraw.ImageDraw,
    canvas: Image.Image,
    manager_name: str,
    period_label: str,
    *,
    badge_text: Optional[str] = None,
    badge_fg: Optional[str] = None,
    badge_bg: Optional[str] = None,
    badge_border: Optional[str] = None,
    badge_size: float = 13.0,
) -> None:
    """Unified outer header frame (y=0..68) identical across all card types."""
    # Single right-aligned calendar date pill
    date_w = _pill(
        draw, canvas, CARD_W - PAD, 34, period_label, 12.5,
        TEXT_SECONDARY, SURFACE, BORDER,
        icon="calendar", icon_color=TEXT_MUTED, icon_size=13,
        bold=True, pad_x=11, h=28, align="right",
    )
    right_used = date_w
    # Optional badge (e.g., QC score or continuation page number) neatly to the left of date pill
    if badge_text:
        bw = _pill(
            draw, canvas, CARD_W - PAD - date_w - 10, 34, badge_text, badge_size,
            badge_fg or TEXT_SECONDARY, badge_bg or SURFACE, badge_border or BORDER,
            bold=True, pad_x=12, h=30, align="right",
        )
        right_used += 10 + bw

    name_max_w = INNER_W - right_used - 20
    mgr_raw = str(manager_name or "—")
    name_size = 25.0
    while name_size > 18.5 and _measure_w(draw, mgr_raw, _font(name_size, True)) > name_max_w:
        name_size -= 1.0
    _text(
        draw, PAD, 34,
        _ellipsize(draw, mgr_raw, _font(name_size, True), name_max_w),
        name_size, TEXT, bold=True, anchor_y="m",
    )
    _line(draw, PAD, 68, CARD_W - PAD, 68, BORDER, 1.2)


def _draw_footer(draw: ImageDraw.ImageDraw, brand_name: str, date_label: Optional[str] = None) -> None:
    _line(draw, PAD, 552, CARD_W - PAD, 552, BORDER, 1.0)
    _text(draw, PAD, 570, brand_name, 12.5, TEXT_MUTED, bold=True, anchor_y="m")
    if date_label:
        _text(draw, CARD_W - PAD, 570, date_label, 12.5, TEXT_MUTED, align="right", anchor_y="m")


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
    canvas: Image.Image,
    x: float,
    y: float,
    w: float,
    h: float,
    label: str,
    value: str,
    *,
    value_color: str = TEXT,
    value_size: float = 24,
    subtitle: Optional[str] = None,
    bg: str = BG,
    border: str = BORDER,
    icon: Optional[str] = None,
    icon_color: Optional[str] = None,
    icon_size: int = 13,
) -> None:
    _round_rect(draw, x, y, w, h, 12, fill=bg, outline=border, width=1.0)
    lx = x + 10
    lbl_max_w = w - 20
    if icon:
        _draw_icon(canvas, icon, lx + icon_size / 2.0, y + 18, icon_size, icon_color or TEXT_MUTED)
        lx += icon_size + 4
        lbl_max_w -= icon_size + 4
    lbl_fnt = _font(10.8, True)
    _text(draw, lx, y + 18, _ellipsize(draw, label, lbl_fnt, lbl_max_w), 10.8, TEXT_MUTED, bold=True, anchor_y="m")

    # Auto-shrink value slightly if needed instead of ellipsizing numbers
    vs = value_size
    while vs > 15 and _measure_w(draw, value, _font(vs, True)) > (w - 22):
        vs -= 1.5
    val_y = y + (h / 2.0 + 2 if not subtitle else h / 2.0 - 2)
    _text(draw, x + 12, val_y, value, vs, value_color, bold=True, anchor_y="m")
    if subtitle:
        sub_fnt = _font(11, False)
        _text(draw, x + 12, y + h - 16, _ellipsize(draw, subtitle, sub_fnt, w - 22), 11, TEXT_MUTED, anchor_y="m")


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

    # Unified header (y=0..68)
    _draw_card_header(draw, img, str(mgr.get("managerName") or "—"), period_label)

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
        px = cx + 17
        pw = col_w - 34
        xr = cx + col_w - 17

        if band == "sales":
            _draw_icon(img, "trending_up", px + 9, body_y + 28, 17, INDIGO)
            _text(draw, px + 24, body_y + 28, L["band_sales"], 13.5, INDIGO, bold=True, anchor_y="m")
            _line(draw, px, body_y + 48, xr, body_y + 48, BORDER, 1.0)

            _text(draw, px, body_y + 62, L["lbl_revenue"], 12.5, TEXT_MUTED)
            rev_txt = _fmt_money(mgr.get("revenue") or 0)
            rev_sz = 32.0
            while rev_sz > 22 and _measure_w(draw, rev_txt, _font(rev_sz, True)) > pw:
                rev_sz -= 2.0
            _text(draw, px, body_y + 82, rev_txt, rev_sz, TEXT, bold=True)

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
                draw, img, px, body_y + 142, f"{L['lbl_conversion']}: {win_rate:.1f}%", 12,
                wr_fg, wr_bg, wr_bd, bold=True, pad_x=10, h=25,
            )

            avg_chk = _fmt_money(mgr.get("avgCheck") or 0)
            cycle_d = float(mgr.get("avgCycleDays") or 0)
            _text(draw, px, body_y + 177, f"{L['lbl_avg_check']}: {avg_chk}", 12, TEXT_SECONDARY, bold=True, anchor_y="m")
            _draw_icon(img, "clock", xr - _measure_w(draw, L["avg_cycle"](cycle_d), _font(11.5)) - 9, body_y + 177, 12, TEXT_MUTED)
            _text(draw, xr, body_y + 177, L["avg_cycle"](cycle_d), 11.5, TEXT_MUTED, align="right", anchor_y="m")

            _line(draw, px, body_y + 202, xr, body_y + 202, BORDER, 1.0)

            sg = 10
            sw = (pw - sg) / 2.0
            sh = 106
            gy1 = body_y + 218
            gy2 = gy1 + sh + sg
            tot_l = int(mgr.get("totalLeads") or 0)
            won_l = int(mgr.get("wonLeads") or 0)
            lost_l = int(mgr.get("lostLeads") or 0)
            open_l = int(mgr.get("openLeads") or 0)
            lost_v = float(mgr.get("lostValue") or 0)
            open_v = float(mgr.get("openValue") or 0)

            _draw_stat_box(draw, img, px, gy1, sw, sh, L["lbl_deals_total"], str(tot_l), value_size=26)
            _draw_stat_box(
                draw, img, px + sw + sg, gy1, sw, sh, L["lbl_won"], str(won_l),
                value_color=GOOD if won_l > 0 else TEXT, value_size=26,
            )
            _draw_stat_box(
                draw, img, px, gy2, sw, sh, L["lbl_lost"], str(lost_l),
                value_color=DANGER if lost_l > 0 else TEXT, value_size=26,
                subtitle=_fmt_money(lost_v) if lost_v > 0 else None,
            )
            _draw_stat_box(
                draw, img, px + sw + sg, gy2, sw, sh, L["lbl_in_work"], str(open_l),
                value_size=26,
                subtitle=_fmt_money(open_v) if open_v > 0 else None,
            )

        elif band == "calls":
            _draw_icon(img, "phone", px + 9, body_y + 28, 16, SKY)
            _text(draw, px + 24, body_y + 28, L["band_calls"], 13.5, SKY, bold=True, anchor_y="m")
            _line(draw, px, body_y + 48, xr, body_y + 48, BORDER, 1.0)

            tot_c = int(calls.get("totalCalls") or 0)
            ans_c = int(calls.get("answeredCalls") or 0)
            miss_c = int(calls.get("missedCalls") or 0)
            in_c = int(calls.get("inboundCalls") or 0)
            out_c = int(calls.get("outboundCalls") or 0)
            tot_dur = _fmt_duration(int(calls.get("totalDurationSec") or 0), L)
            avg_dur = _fmt_duration(int(calls.get("answeredAvgDurationSec") or calls.get("avgDurationSec") or 0), L)

            _text(draw, px, body_y + 62, L["lbl_calls_total"], 12.5, TEXT_MUTED)
            _text(draw, px, body_y + 82, str(tot_c), 34, TEXT, bold=True)

            # Answered / Missed pills with crisp vector icons
            pw1 = _pill(
                draw, img, px, body_y + 144, f"{L['lbl_answered']}: {ans_c}", 11.5,
                GOOD if ans_c > 0 else TEXT_SECONDARY,
                GOOD_BG if ans_c > 0 else SURFACE_ALT,
                GOOD_BORDER if ans_c > 0 else BORDER,
                icon="check_circle", icon_color=GOOD if ans_c > 0 else TEXT_MUTED, icon_size=12,
                bold=True, pad_x=9, h=25,
            )
            if miss_c >= 5:
                m_fg, m_bg, m_bd = RISK, RISK_BG, RISK_BORDER
            elif miss_c > 0:
                m_fg, m_bg, m_bd = WARN, WARN_BG, WARN_BORDER
            else:
                m_fg, m_bg, m_bd = TEXT_SECONDARY, SURFACE_ALT, BORDER
            miss_txt = f"{L['lbl_missed']}: {miss_c}"
            miss_est_w = _measure_w(draw, miss_txt, _font(11.5, True)) + 34
            if pw1 + 6 + miss_est_w > pw:
                _pill(
                    draw, img, px, body_y + 176, miss_txt, 11.5, m_fg, m_bg, m_bd,
                    icon="missed", icon_color=m_fg, icon_size=11,
                    bold=True, pad_x=9, h=24,
                )
            else:
                _pill(
                    draw, img, px + pw1 + 6, body_y + 144, miss_txt, 11.5, m_fg, m_bg, m_bd,
                    icon="missed", icon_color=m_fg, icon_size=11,
                    bold=True, pad_x=9, h=25,
                )

            _line(draw, px, body_y + 202, xr, body_y + 202, BORDER, 1.0)

            sg = 10
            sw = (pw - sg) / 2.0
            sh = 106
            gy1 = body_y + 218
            gy2 = gy1 + sh + sg
            _draw_stat_box(
                draw, img, px, gy1, sw, sh, L["lbl_inbound"], str(in_c),
                value_color=SKY, value_size=26, icon="arrow_in", icon_color=SKY, icon_size=13,
            )
            _draw_stat_box(
                draw, img, px + sw + sg, gy1, sw, sh, L["lbl_outbound"], str(out_c),
                value_color=INDIGO, value_size=26, icon="arrow_out", icon_color=INDIGO, icon_size=13,
            )
            _draw_stat_box(
                draw, img, px, gy2, sw, sh, L["lbl_total_dur"], tot_dur,
                value_size=21, icon="clock", icon_color=TEXT_MUTED, icon_size=12,
            )
            _draw_stat_box(
                draw, img, px + sw + sg, gy2, sw, sh, L["lbl_avg_talk"], avg_dur,
                value_size=21, icon="clock", icon_color=TEXT_MUTED, icon_size=12,
            )

        elif band == "tasks":
            no_task = int(mgr.get("noTaskLeads") or 0)
            overdue = int(mgr.get("overdueTasksLeads") or 0)
            has_issues = no_task > 0 or overdue > 0
            band_col = DANGER if has_issues else GOOD

            _draw_icon(img, "alert_triangle" if has_issues else "check_square", px + 9, body_y + 28, 16, band_col)
            hdr_fnt = _font(13, True)
            _text(draw, px + 24, body_y + 28, _ellipsize(draw, L["band_tasks"], hdr_fnt, pw - 26), 13, band_col, bold=True, anchor_y="m")
            _line(draw, px, body_y + 48, xr, body_y + 48, BORDER, 1.0)

            sg = 10
            sw = (pw - sg) / 2.0
            _draw_stat_box(
                draw, img, px, body_y + 66, sw, 114, L["lbl_no_task"], str(no_task),
                value_color=DANGER if no_task > 0 else GOOD, value_size=34,
                bg=RISK_BG if no_task > 0 else GOOD_BG,
                border=RISK_BORDER if no_task > 0 else GOOD_BORDER,
                icon="alert_triangle" if no_task > 0 else "check_circle",
                icon_color=DANGER if no_task > 0 else GOOD,
                icon_size=13,
            )
            _draw_stat_box(
                draw, img, px + sw + sg, body_y + 66, sw, 114, L["lbl_overdue"], str(overdue),
                value_color=DANGER if overdue > 0 else GOOD, value_size=34,
                bg=RISK_BG if overdue > 0 else GOOD_BG,
                border=RISK_BORDER if overdue > 0 else GOOD_BORDER,
                icon="alert_triangle" if overdue > 0 else "check_circle",
                icon_color=DANGER if overdue > 0 else GOOD,
                icon_size=13,
            )

            _line(draw, px, body_y + 202, xr, body_y + 202, BORDER, 1.0)

            t_comp = int(mgr.get("tasksCompleted") or 0)
            t_tot = int(mgr.get("tasksTotal") or 0)
            skips = int(mgr.get("stageSkipsCount") or 0)
            fill_pct = float(mgr.get("fieldsFillPercent") or 0)
            skips_col = DANGER if skips >= 4 else (AMBER if skips > 0 else TEXT)
            fields_col = GOOD if fill_pct >= 80 else (TEXT if fill_pct >= 50 else WARN)
            fields_bar = GOOD_BAR if fill_pct >= 80 else (INDIGO if fill_pct >= 50 else WARN_BAR)

            _draw_stat_box(
                draw, img, px, body_y + 218, sw, 102, L["lbl_tasks"], f"{t_comp} / {t_tot}",
                value_size=22, icon="check_square", icon_color=GOOD if t_tot > 0 else TEXT_MUTED, icon_size=12,
            )
            _draw_stat_box(
                draw, img, px + sw + sg, body_y + 218, sw, 102, L["lbl_skips"], str(skips),
                value_color=skips_col, value_size=26,
            )

            fy = body_y + 334
            _round_rect(draw, px, fy, pw, 102, 12, fill=BG, outline=BORDER, width=1.0)
            _draw_icon(img, "list_checks", px + 19, fy + 24, 14, TEXT_MUTED)
            _text(draw, px + 32, fy + 24, L["lbl_fields"], 12.5, TEXT_MUTED, bold=True, anchor_y="m")
            _text(draw, xr - 14, fy + 24, f"{fill_pct:.0f}%", 24, fields_col, bold=True, align="right", anchor_y="m")
            _draw_progress_bar(draw, px + 14, fy + 66, pw - 28, 12, fill_pct, fields_bar, TRACK)

    _draw_footer(draw, brand_name, period_label)
    return img


# =====================================================================
# Radar helper (generous margins + 2-line wrapped spoke labels)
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
    box_left: float,
    box_right: float,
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
        draw.polygon(
            [(p[0] * SCALE, p[1] * SCALE) for p in pts],
            outline=BORDER_STRONG if ring == 1.0 else BORDER,
            width=max(1, SCALE),
        )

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
    draw.polygon(
        [(p[0] * SCALE, p[1] * SCALE) for p in mgr_pts],
        fill=fill_rgba,
        outline=bar_col,
        width=max(2, int(2.2 * SCALE)),
    )
    for px, py in mgr_pts:
        r = 3.6
        draw.ellipse(((px - r) * SCALE, (py - r) * SCALE, (px + r) * SCALE, (py + r) * SCALE), fill=bar_col, outline=BG, width=SCALE)

    # 3-line wrapped spoke labels + % cleanly beneath (minimal/no ellipsis!)
    lbl_fnt = _font(9.6, True)
    pct_size = 9.8
    for i, ax in enumerate(axes):
        ang = -math.pi / 2 + 2 * math.pi * i / n
        c = math.cos(ang)
        s = math.sin(ang)
        anchor_x = cx + c * (radius + 14)
        anchor_y = cy + s * (radius + 14)

        if c > 0.28:
            align = "left"
            max_w = max(84.0, (box_right - 8) - anchor_x)
        elif c < -0.28:
            align = "right"
            max_w = max(84.0, anchor_x - (box_left + 8))
        else:
            align = "center"
            max_w = min(220.0, (box_right - box_left) - 24)

        lines = _wrap_lines(draw, ax.get("ruleTitle") or "", lbl_fnt, max_w, max_lines=3)
        pct_val = f"{round(float(ax.get('compliancePercent') or 0))}%"
        line_h = 11.2
        total_h = len(lines) * line_h + line_h
        # Anchor top/middle/bottom based on vertical position so labels never hit polygon or edges
        if s < -0.55:
            start_y = anchor_y - total_h + 6
        elif s > 0.55:
            start_y = anchor_y - 2
        else:
            start_y = anchor_y - total_h / 2.0 + 4

        for li, line in enumerate(lines):
            _text(draw, anchor_x, start_y + li * line_h, line, 9.6, TEXT_SECONDARY, bold=True, align=align, anchor_y="m")
        _text(draw, anchor_x, start_y + len(lines) * line_h, pct_val, pct_size, TEXT_MUTED, bold=True, align=align, anchor_y="m")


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

    # Unified header (y=0..68): manager name left, optional QC score badge left of single date pill right
    if want_qc:
        sc_fg, _, sc_bg, sc_bd, _ = _score_theme(qc_score)
        score_str = f"{qc_score:.0f}" if qc_score > 0 else "—"
        _draw_card_header(
            draw, img, str(mgr.get("managerName") or "—"), period_label,
            badge_text=f"{score_str} {L['qc_score_label']}",
            badge_fg=sc_fg, badge_bg=sc_bg, badge_border=sc_bd, badge_size=14.0,
        )
    else:
        _draw_card_header(draw, img, str(mgr.get("managerName") or "—"), period_label)

    # Anomaly-only 4-column horizontal KPI row (inside unified body y=82..540)
    if not want_qc and want_anom:
        _draw_icon(img, "alert_triangle", PAD + 9, 102, 16, DANGER)
        _text(draw, PAD + 24, 102, L["anom_title"], 13.5, DANGER, bold=True, anchor_y="m")
        _line(draw, PAD, 122, CARD_W - PAD, 122, BORDER, 1.0)
        anom_deals = int(anom.get("anomalyDealsCount") or 0)
        fault = int(anom.get("managerFaultCount") or 0)
        stale = int(mgr.get("staleLeads") or 0)
        skips = int(mgr.get("stageSkipsCount") or 0)
        items = [
            (L["lbl_anomalies"], str(anom_deals), RISK if anom_deals > 0 else GOOD, RISK_BG if anom_deals > 0 else GOOD_BG, RISK_BORDER if anom_deals > 0 else GOOD_BORDER, "alert_triangle"),
            (L["lbl_fault"], str(fault), RISK if fault > 0 else GOOD, RISK_BG if fault > 0 else GOOD_BG, RISK_BORDER if fault > 0 else GOOD_BORDER, "alert_circle"),
            (L["lbl_stale"], str(stale), WARN if stale > 0 else GOOD, WARN_BG if stale > 0 else GOOD_BG, WARN_BORDER if stale > 0 else GOOD_BORDER, "clock"),
            (L["lbl_skips"], str(skips), WARN if skips > 0 else GOOD, WARN_BG if skips > 0 else GOOD_BG, WARN_BORDER if skips > 0 else GOOD_BORDER, "list_checks"),
        ]
        gap = 16
        tw = (INNER_W - gap * 3) / 4.0
        ty = 204
        th = 224
        for i, (lbl, val, fg, bg, bd, ico) in enumerate(items):
            tx = PAD + i * (tw + gap)
            _round_rect(draw, tx, ty, tw, th, 18, fill=bg, outline=bd, width=1.4)
            _draw_icon(img, ico, tx + tw / 2.0, ty + 46, 20, fg)
            _text(draw, tx + tw / 2.0, ty + 84, lbl, 14, TEXT_SECONDARY, bold=True, align="center", anchor_y="m")
            _text(draw, tx + tw / 2.0, ty + 148, val, 52, fg, bold=True, align="center", anchor_y="m")
        _draw_footer(draw, brand_name, period_label)
        return img

    # Two-column executive QC split inside unified bounds (y=82..540)
    body_top = 82
    body_bottom = 474 if want_anom else 540
    body_h = body_bottom - body_top
    col_gap = 16
    left_w = int((INNER_W - col_gap) * 0.49)
    right_w = INNER_W - col_gap - left_w
    left_x = PAD
    right_x = PAD + left_w + col_gap

    # LEFT COLUMN: Panel header matching CRM column headers + Radar chart (or bars if 1-2 rules)
    _round_rect(draw, left_x, body_top, left_w, body_h, 18, fill=SURFACE, outline=BORDER, width=1.2)
    _draw_icon(img, "shield_check", left_x + 26, body_top + 28, 16, GOOD)
    _text(draw, left_x + 41, body_top + 28, L["qc_pill"], 13.5, GOOD, bold=True, anchor_y="m")
    _line(draw, left_x + 17, body_top + 48, left_x + left_w - 17, body_top + 48, BORDER, 1.0)
    left_inner_top = body_top + 52
    left_inner_h = body_bottom - left_inner_top

    if len(rules) >= 3:
        # Leave generous room for 3-line wrapped spoke labels below panel header hairline
        rad = min(74.0, (left_inner_h - 134) / 2.0, (left_w - 235) / 2.0)
        rad = max(56.0, rad)
        _draw_radar_chart(
            draw, rules,
            cx=left_x + left_w / 2.0,
            cy=left_inner_top + (left_inner_h - 28) / 2.0 + 4,
            radius=rad,
            score=qc_score,
            show_team_avg=has_team_avg,
            box_left=left_x,
            box_right=left_x + left_w,
        )
        ly = body_top + body_h - 18
        _, bar_col, _, _, _ = _score_theme(qc_score)
        leg_fnt = _font(11.5, True)
        w1 = _measure_w(draw, L["manager_legend"], leg_fnt) + 16
        w2 = (_measure_w(draw, L["team_avg_legend"], leg_fnt) + 28) if has_team_avg else 0
        total_lw = w1 + (18 + w2 if has_team_avg else 0)
        lx = left_x + left_w / 2.0 - total_lw / 2.0
        _round_rect(draw, lx, ly - 5, 10, 10, 3, fill=bar_col)
        _text(draw, lx + 14, ly, L["manager_legend"], 11.5, TEXT_SECONDARY, bold=True, anchor_y="m")
        if has_team_avg:
            lx += w1 + 18
            _dashed_poly(draw, [(lx, ly), (lx + 18, ly)], "#64748b", width=2.2, dash=5, gap=3)
            _text(draw, lx + 24, ly, L["team_avg_legend"], 11.5, TEXT_MUTED, bold=True, anchor_y="m")
    elif rules:
        ry = left_inner_top + 18
        r_fnt = _font(13, True)
        for ax in rules:
            pct = float(ax.get("compliancePercent") or 0)
            tc, bc, _, _, _ = _score_theme(pct)
            rlines = _wrap_lines(draw, ax.get("ruleTitle") or "—", r_fnt, left_w - 86, max_lines=2)
            for li, line in enumerate(rlines):
                _text(draw, left_x + 20, ry + li * 16, line, 13, TEXT, bold=True)
            _text(draw, left_x + left_w - 20, ry, f"{round(pct)}%", 14, tc, bold=True, align="right")
            bar_y = ry + len(rlines) * 16 + 8
            _draw_progress_bar(draw, left_x + 20, bar_y, left_w - 40, 10, pct, bc, TRACK, ax.get("teamAvgPercent"))
            ry = bar_y + 34
    else:
        audited = int(calls.get("analyzedCalls") or 0)
        low_c = int(calls.get("lowScoreCalls") or 0)
        _draw_stat_box(draw, img, left_x + 20, left_inner_top + 18, left_w - 40, 110, L["kpi_audited"], str(audited), value_size=34, icon="shield_check", icon_color=GOOD)
        _draw_stat_box(
            draw, img, left_x + 20, left_inner_top + 144, left_w - 40, 110, L["kpi_low_calls"], str(low_c),
            value_color=RISK if low_c > 0 else GOOD, value_size=34,
            bg=RISK_BG if low_c > 0 else GOOD_BG,
            border=RISK_BORDER if low_c > 0 else GOOD_BORDER,
            icon="alert_circle" if low_c > 0 else "check_circle",
            icon_color=RISK if low_c > 0 else GOOD,
        )

    # RIGHT COLUMN: Mini-pills + smart non-truncated mistake cards
    audited = int(calls.get("analyzedCalls") or 0)
    low_c = int(calls.get("lowScoreCalls") or 0)
    pill_gap = 10
    p_w = (right_w - pill_gap) / 2.0

    _round_rect(draw, right_x, body_top, p_w, 40, 12, fill=SURFACE, outline=BORDER, width=1.1)
    _draw_icon(img, "phone", right_x + 19, body_top + 20, 13, TEXT_MUTED)
    _text(draw, right_x + 31, body_top + 20, L["kpi_audited"], 12, TEXT_MUTED, bold=True, anchor_y="m")
    _text(draw, right_x + p_w - 14, body_top + 20, str(audited), 18, TEXT, bold=True, align="right", anchor_y="m")

    _round_rect(
        draw, right_x + p_w + pill_gap, body_top, p_w, 40, 12,
        fill=RISK_BG if low_c > 0 else GOOD_BG,
        outline=RISK_BORDER if low_c > 0 else GOOD_BORDER,
        width=1.1,
    )
    _draw_icon(
        img, "alert_circle" if low_c > 0 else "check_circle",
        right_x + p_w + pill_gap + 19, body_top + 20, 13, RISK if low_c > 0 else GOOD,
    )
    _text(draw, right_x + p_w + pill_gap + 31, body_top + 20, L["kpi_low_calls"], 12, RISK if low_c > 0 else GOOD, bold=True, anchor_y="m")
    _text(draw, right_x + right_w - 14, body_top + 20, str(low_c), 18, RISK if low_c > 0 else GOOD, bold=True, align="right", anchor_y="m")

    list_top = body_top + 52
    list_h = body_bottom - list_top
    _round_rect(draw, right_x, list_top, right_w, list_h, 18, fill=SURFACE, outline=BORDER, width=1.2)

    if mistakes:
        _draw_icon(img, "alert_circle", right_x + 24, list_top + 20, 14, RISK)
        _text(draw, right_x + 36, list_top + 20, L["qc_mistakes"], 13.5, TEXT_SECONDARY, bold=True, anchor_y="m")

        # Smart dynamic wrapping: show 4 complete cards if any of top 5 is very long, else 5 complete cards!
        inner_top = list_top + 38
        avail_h = list_h - 48
        card_gap = 7
        m_font_size = 11.8
        m_fnt = _font(m_font_size, True)
        line_h = 15.0
        # Estimate badge width (~46px) + icon space (30px) + inner padding (28px)
        est_text_w = right_w - 28 - 30 - 52

        def _measure_cards(count: int) -> Tuple[List[List[str]], float]:
            wrapped: List[List[str]] = []
            for ms in mistakes[:count]:
                wrapped.append(_wrap_lines(draw, ms.get("mistake") or "—", m_fnt, est_text_w, max_lines=3))
            total_lines = sum(max(1, len(ls)) for ls in wrapped)
            needed_h = sum(max(36, len(ls) * line_h + 16) for ls in wrapped) + card_gap * max(0, count - 1)
            return wrapped, needed_h

        show_n = min(5, len(mistakes))
        wrapped_list, needed_h = _measure_cards(show_n)
        if show_n == 5 and needed_h > avail_h:
            show_n = 4
            wrapped_list, needed_h = _measure_cards(show_n)

        hidden = max(0, len(mistakes) - show_n)
        if hidden > 0:
            _text(draw, right_x + right_w - 16, list_top + 20, L["more_count"](hidden), 11.5, TEXT_MUTED, bold=True, align="right", anchor_y="m")

        # Allocate card heights proportionally to line count so nothing feels cramped or clipped
        base_heights = [max(36.0, len(ls) * line_h + 16.0) for ls in wrapped_list]
        extra = max(0.0, avail_h - (sum(base_heights) + card_gap * max(0, show_n - 1)))
        bonus = min(14.0, extra / max(1, show_n))
        ry = inner_top
        for idx, ms in enumerate(mistakes[:show_n]):
            row_h = base_heights[idx] + bonus
            _round_rect(draw, right_x + 14, ry, right_w - 28, row_h, 10, fill=BG, outline=BORDER, width=1.0)
            _draw_icon(img, "alert_circle", right_x + 28, ry + row_h / 2.0, 12, RISK_BAR)
            cnt_txt = f"×{int(ms.get('count') or 0)}"
            badge_w = _pill(
                draw, img, right_x + right_w - 21, ry + row_h / 2.0, cnt_txt, 11.5,
                RISK, RISK_BG, RISK_BORDER, bold=True, pad_x=8, h=22, align="right",
            )
            actual_max_w = right_w - 28 - 28 - badge_w - 14
            lines = _wrap_lines(draw, ms.get("mistake") or "—", m_fnt, actual_max_w, max_lines=3)
            text_x = right_x + 41
            if len(lines) == 1:
                _text(draw, text_x, ry + row_h / 2.0, lines[0], m_font_size, TEXT, bold=True, anchor_y="m")
            else:
                start_y = ry + row_h / 2.0 - line_h * (len(lines) - 1) / 2.0
                for li, line in enumerate(lines):
                    _text(draw, text_x, start_y + li * line_h, line, m_font_size, TEXT, bold=True, anchor_y="m")
            ry += row_h + card_gap
    elif rules:
        sorted_weak = sorted(rules, key=lambda r: float(r.get("compliancePercent") or 0))
        _draw_icon(img, "shield_check", right_x + 24, list_top + 20, 14, INDIGO)
        _text(draw, right_x + 36, list_top + 20, L["qc_weak_rules"], 13.5, TEXT_SECONDARY, bold=True, anchor_y="m")
        show_r = min(4, len(sorted_weak))
        hidden = max(0, len(sorted_weak) - show_r)
        if hidden > 0:
            _text(draw, right_x + right_w - 16, list_top + 20, L["more_count"](hidden), 11.5, TEXT_MUTED, bold=True, align="right", anchor_y="m")
        ry = list_top + 44
        r_fnt = _font(12.5, True)
        step = max(62.0, min(74.0, (list_h - 54.0) / float(show_r)))
        for ax in sorted_weak[:show_r]:
            pct = float(ax.get("compliancePercent") or 0)
            tc, bc, _, _, _ = _score_theme(pct)
            rlines = _wrap_lines(draw, ax.get("ruleTitle") or "—", r_fnt, right_w - 86, max_lines=2)
            for li, line in enumerate(rlines):
                _text(draw, right_x + 18, ry + li * 15, line, 12.5, TEXT, bold=True)
            _text(draw, right_x + right_w - 18, ry, f"{round(pct)}%", 13.5, tc, bold=True, align="right")
            bar_y = ry + len(rlines) * 15 + 7
            _draw_progress_bar(draw, right_x + 18, bar_y, right_w - 36, 9, pct, bc, TRACK, ax.get("teamAvgPercent"))
            ry += step
    else:
        _round_rect(draw, right_x + 20, list_top + list_h / 2.0 - 44, right_w - 40, 88, 14, fill=GOOD_BG, outline=GOOD_BORDER, width=1.2)
        _draw_icon(img, "check_circle", right_x + right_w / 2.0, list_top + list_h / 2.0 - 16, 18, GOOD)
        _text(draw, right_x + right_w / 2.0, list_top + list_h / 2.0 + 14, L["qc_no_mistakes"], 14.5, GOOD, bold=True, align="center", anchor_y="m")

    # Bottom Anomaly Strip (only when want_qc and want_anom, y=486..540)
    if want_anom:
        sy = 486
        sh = 54
        _round_rect(draw, PAD, sy, INNER_W, sh, 14, fill=SURFACE, outline=BORDER, width=1.2)
        anom_deals = int(anom.get("anomalyDealsCount") or 0)
        fault = int(anom.get("managerFaultCount") or 0)
        stale = int(mgr.get("staleLeads") or 0)
        skips = int(mgr.get("stageSkipsCount") or 0)
        strip_items = [
            (L["lbl_anomalies"], str(anom_deals), RISK if anom_deals > 0 else GOOD, "alert_triangle"),
            (L["lbl_fault"], str(fault), RISK if fault > 0 else GOOD, "alert_circle"),
            (L["lbl_stale"], str(stale), WARN if stale > 0 else TEXT_MUTED, "clock"),
            (L["lbl_skips"], str(skips), WARN if skips > 0 else TEXT_MUTED, "list_checks"),
        ]
        sw = INNER_W / 4.0
        for idx, (lbl, val, col, ico) in enumerate(strip_items):
            sx = PAD + idx * sw
            if idx > 0:
                _line(draw, sx, sy + 12, sx, sy + sh - 12, BORDER, 1.0)
            _draw_icon(img, ico, sx + 22, sy + sh / 2.0, 14, col)
            _text(draw, sx + 36, sy + sh / 2.0, lbl, 12, TEXT_MUTED, bold=True, anchor_y="m")
            _text(draw, sx + sw - 18, sy + sh / 2.0, val, 22, col, bold=True, align="right", anchor_y="m")

    _draw_footer(draw, brand_name, period_label)
    return img


# =====================================================================
# Card 3: Loss Reasons Card (16:10 wide layout, up to 7 items, 2-line wrap)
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

    # Unified header (y=0..68)
    _draw_card_header(draw, img, str(mgr.get("managerName") or "—"), period_label)

    # Section label inside body bounds (y=82..540)
    _draw_icon(img, "loss_trend", PAD + 9, 98, 16, RISK)
    _text(draw, PAD + 24, 98, L["loss_title"], 13.5, RISK, bold=True, anchor_y="m")
    _line(draw, PAD, 116, CARD_W - PAD, 116, BORDER, 1.0)

    reasons: List[Dict[str, Any]] = mgr.get("topLossReasons") or []
    total_cnt = sum(int(r.get("count") or 0) for r in reasons) or 1
    max_cnt = max([int(r.get("count") or 0) for r in reasons] or [1])
    shown = reasons[:7]

    use_two_cols = len(shown) > 3
    if use_two_cols:
        col_gap = 18
        cw = (INNER_W - col_gap) / 2.0
        row_h = 92
        row_gap = 12
        start_y = 130
        for idx, lr in enumerate(shown):
            col = idx % 2
            row = idx // 2
            x = PAD + col * (cw + col_gap)
            y = start_y + row * (row_h + row_gap)
            _draw_loss_row(draw, x, y, cw, row_h, lr, total_cnt, max_cnt, L)
    else:
        y = 136
        for lr in shown:
            _draw_loss_row(draw, PAD, y, INNER_W, 114, lr, total_cnt, max_cnt, L)
            y += 130

    rem = len(reasons) - len(shown)
    if rem > 0:
        _text(draw, PAD, 526, L["more_count"](rem), 12.5, TEXT_MUTED, bold=True)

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
    rfnt = _font(13, True)
    rw = _measure_w(draw, right_txt, rfnt)
    tfnt = _font(13, True)
    lines = _wrap_lines(draw, lr.get("reason", "—"), tfnt, w - rw - 44, max_lines=2)
    if len(lines) == 1:
        _text(draw, x + 16, y + 24, lines[0], 13, TEXT, bold=True, anchor_y="m")
    else:
        _text(draw, x + 16, y + 18, lines[0], 12.5, TEXT, bold=True, anchor_y="m")
        _text(draw, x + 16, y + 34, lines[1], 12.5, TEXT, bold=True, anchor_y="m")
    _text(draw, x + w - 16, y + 24, right_txt, 13, TEXT_SECONDARY, bold=True, align="right", anchor_y="m")
    _draw_progress_bar(draw, x + 16, y + h - 40, w - 32, 11, max(4.0, (cnt / max_cnt) * 100.0), RISK_BAR, TRACK)
    _text(draw, x + 16, y + h - 16, f"{share:.0f}%", 12, TEXT_MUTED, bold=True, anchor_y="m")


# =====================================================================
# Card 4: QC Continuation Page (16:10 2-col grid, up to 8 items, full wrap)
# =====================================================================

def _build_qc_continuation_items(mgr: Dict[str, Any]) -> List[Dict[str, Any]]:
    calls = mgr.get("calls") or {}
    rules = calls.get("rulesCompliance") or []
    mistakes = calls.get("topMistakes") or []
    items: List[Dict[str, Any]] = []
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

    # Unified header (y=0..68) with page pill left of single date pill
    page_txt = L["page_of"](page_num, total_pages)
    _draw_card_header(
        draw, img, str(mgr.get("managerName") or "—"), period_label,
        badge_text=page_txt, badge_fg=TEXT_SECONDARY, badge_bg=SURFACE, badge_border=BORDER, badge_size=12.0,
    )

    # Section label inside body bounds (y=82..540)
    _draw_icon(img, "shield_check", PAD + 8, 96, 14, GOOD)
    _text(draw, PAD + 22, 96, L["qc_rules_all"], 12.5, GOOD, bold=True, anchor_y="m")
    _line(draw, PAD, 112, CARD_W - PAD, 112, BORDER, 1.0)

    col_gap = 16
    row_gap = 10
    cw = (INNER_W - col_gap) / 2.0
    ch = 96
    start_y = 126
    title_fnt = _font(12.2, True)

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
            rlines = _wrap_lines(draw, r.get("ruleTitle") or "—", title_fnt, cw - 82, max_lines=2)
            if len(rlines) == 1:
                _text(draw, x + 16, y + 25, rlines[0], 12.2, TEXT, bold=True, anchor_y="m")
            else:
                _text(draw, x + 16, y + 18, rlines[0], 12.2, TEXT, bold=True, anchor_y="m")
                _text(draw, x + 16, y + 34, rlines[1], 12.2, TEXT, bold=True, anchor_y="m")
            _text(draw, x + cw - 16, y + 24, f"{round(pct)}%", 15, tc, bold=True, align="right", anchor_y="m")
            _draw_progress_bar(draw, x + 16, y + 54, cw - 32, 10, pct, bc, TRACK, r.get("teamAvgPercent"))
            detail = f"{int(r.get('passedCount') or 0)} / {int(r.get('totalCount') or 0)}"
            _text(draw, x + 16, y + 84, detail, 12, TEXT_MUTED, anchor_y="m")
        else:
            m = it["data"]
            _draw_icon(img, "alert_circle", x + 26, y + ch / 2.0, 13, RISK_BAR)
            cnt_txt = f"×{int(m.get('count') or 0)}"
            bw = _pill(draw, img, x + cw - 16, y + ch / 2.0, cnt_txt, 12, RISK, RISK_BG, RISK_BORDER, bold=True, pad_x=9, h=24, align="right")
            lines = _wrap_lines(draw, m.get("mistake") or "—", title_fnt, cw - 56 - bw - 14, max_lines=4)
            lg = 15.5
            sy = y + ch / 2.0 - lg * (len(lines) - 1) / 2.0
            for li, line in enumerate(lines):
                _text(draw, x + 40, sy + li * lg, line, 12.2, TEXT, bold=True, anchor_y="m")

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
