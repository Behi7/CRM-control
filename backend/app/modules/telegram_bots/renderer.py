"""
Pillow-based high-DPI (1600x2000px, logical 800x1000 @ 2x) report card renderer.
Supports Russian (Cyrillic) and Uzbek (Latin/Cyrillic) via DejaVuSans fonts.
"""
import io
import math
import os
from typing import Any, Dict, List, Optional, Tuple
from PIL import Image, ImageDraw, ImageFont

CARD_W = 800
CARD_H = 1000
SCALE = 2
PX_W = CARD_W * SCALE
PX_H = CARD_H * SCALE
PAD = 36
INNER_W = CARD_W - PAD * 2  # 728
QC_EXTRA_ITEMS_PER_PAGE = 6
MAX_TELEGRAM_ALBUM_CARDS = 10

# Palette mirroring drawHelpers.ts
BG = "#ffffff"
SURFACE = "#f8fafc"
BORDER = "#e2e8f0"
BORDER_STRONG = "#cbd5e1"
TEXT = "#0f172a"
TEXT_SECONDARY = "#334155"
TEXT_MUTED = "#64748b"
GOOD = "#059669"
GOOD_BAR = "#10b981"
WARN = "#b45309"
WARN_BAR = "#f59e0b"
RISK = "#be123c"
RISK_BAR = "#f43f5e"
DANGER = "#dc2626"
AMBER = "#d97706"
INDIGO = "#4f46e5"
SKY = "#0284c7"
TRACK = "#f1f5f9"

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
            "band_tasks": "VAZIFALAR VA INTIZOM",
            "avg_cycle": lambda d: f"O'rt. sikl: {d} kun",
            "lbl_revenue": "Tushum",
            "lbl_conversion": "Konversiya",
            "lbl_avg_check": "O'rt. chek",
            "lbl_deals_total": "Bitimlar",
            "lbl_won": "Yutildi",
            "lbl_lost": "Yo'qotildi",
            "lbl_in_work": "Jarayonda",
            "lbl_calls_total": "Jami",
            "lbl_inbound": "Kiruvchi",
            "lbl_outbound": "Chiquvchi",
            "lbl_answered": "Javob berildi",
            "lbl_missed": "O'tkazib yub.",
            "lbl_on_line": "Liniyada",
            "sub_avg_talk": lambda t: f"O'rt.: {t}",
            "lbl_no_task": "Vazifasiz bitimlar",
            "lbl_overdue": "Muddati o'tgan",
            "lbl_tasks": "Vazifalar",
            "lbl_skips": "Bosqich sakrash",
            "lbl_fields": "Maydonlar",
            "loss_title": "Rad etish sabablari",
            "unit_pcs": "ta",
            "more_count": lambda n: f"Yana {n} ta",
            "qc_pill": "Sifat nazorati",
            "modules_pill": "Sifat nazorati va anomaliyalar",
            "anom_title": "Anomal bitimlar",
            "qc_score_label": "ball",
            "lbl_anomalies": "Anomaliyalar",
            "lbl_fault": "Menejer aybi",
            "lbl_stale": "Qotib qolgan",
            "manager_legend": "Menejer",
            "team_avg_legend": "Jamoa o'rtachasi",
            "qc_min_rules": "Radar uchun kamida 3 ta faol qoida kerak",
            "kpi_audited": "Tahlil qilingan",
            "kpi_low_calls": "Past ball (<50)",
            "qc_weak_rules": "Eng zaif qoidalar",
            "qc_mistakes": "Asosiy xatolar",
            "qc_rules_all": "Qoidalar bo'yicha to'liq ro'yxat",
            "page_of": lambda p, tot: f"Sahifa {p} / {tot}",
            "currency": "so'm",
            "footer_brand": "CRM Control Analytics",
            "h": "s",
            "m": "daq",
            "s": "son",
        }
    return {
        "band_sales": "ПРОДАЖИ",
        "band_calls": "ЗВОНКИ",
        "band_tasks": "ЗАДАЧИ И ДИСЦИПЛИНА",
        "avg_cycle": lambda d: f"Ср. цикл: {d} дн.",
        "lbl_revenue": "Выручка",
        "lbl_conversion": "Конверсия",
        "lbl_avg_check": "Ср. чек",
        "lbl_deals_total": "Сделок",
        "lbl_won": "Успешно",
        "lbl_lost": "Отказы",
        "lbl_in_work": "В работе",
        "lbl_calls_total": "Всего",
        "lbl_inbound": "Входящие",
        "lbl_outbound": "Исходящие",
        "lbl_answered": "Отвеченные",
        "lbl_missed": "Пропущенные",
        "lbl_on_line": "На линии",
        "sub_avg_talk": lambda t: f"Ср.: {t}",
        "lbl_no_task": "Без задач",
        "lbl_overdue": "Просрочены",
        "lbl_tasks": "Задачи",
        "lbl_skips": "Пропуск этапов",
        "lbl_fields": "Поля",
        "loss_title": "Причины отказа",
        "unit_pcs": "шт.",
        "more_count": lambda n: f"Ещё {n}",
        "qc_pill": "Контроль качества",
        "modules_pill": "Контроль качества и аномалии",
        "anom_title": "Аномальные сделки",
        "qc_score_label": "балл",
        "lbl_anomalies": "Аномалии",
        "lbl_fault": "Вина менеджера",
        "lbl_stale": "Зависли (>14д)",
        "manager_legend": "Менеджер",
        "team_avg_legend": "Среднее команды",
        "qc_min_rules": "Для радара нужно минимум 3 активных правила",
        "kpi_audited": "Проверено звонков",
        "kpi_low_calls": "Низкий балл (<50)",
        "qc_weak_rules": "Слабые правила",
        "qc_mistakes": "Частые ошибки",
        "qc_rules_all": "Полный разбор по правилам и ошибкам",
        "page_of": lambda p, tot: f"Стр. {p} / {tot}",
        "currency": "",
        "footer_brand": "CRM Control Analytics",
        "h": "ч",
        "m": "м",
        "s": "с",
    }


def _fmt_money(val: float) -> str:
    n = float(val or 0)
    abs_n = abs(n)
    sign = "-" if n < 0 else ""
    if abs_n >= 1_000_000_000:
        return f"{sign}{abs_n / 1_000_000_000:.2f}B".rstrip("0").rstrip(".") + "B" if False else f"{sign}{abs_n / 1_000_000_000:.2f}B"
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


def _score_color(score: float) -> Tuple[str, str, Tuple[int, int, int, int]]:
    if score >= 75:
        return GOOD, GOOD_BAR, _hex_rgba(GOOD_BAR, 56)
    if score >= 50:
        return WARN, WARN_BAR, _hex_rgba(WARN_BAR, 56)
    return RISK, RISK_BAR, _hex_rgba(RISK_BAR, 56)


def _measure_w(draw: ImageDraw.ImageDraw, text: str, fnt) -> float:
    if not text:
        return 0.0
    bbox = draw.textbbox((0, 0), text, font=fnt)
    return (bbox[2] - bbox[0]) / SCALE


def _ellipsize(draw: ImageDraw.ImageDraw, text: str, fnt, max_w: float) -> str:
    s = str(text or "")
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
    for w in words[1:]:
        candidate = f"{cur} {w}"
        if _measure_w(draw, candidate, fnt) <= max_w:
            cur = candidate
        else:
            lines.append(cur)
            cur = w
            if len(lines) == max_lines - 1:
                break
    consumed = sum(len(l.split()) for l in lines)
    rest = " ".join(words[consumed:]) if consumed < len(words) else cur
    lines.append(_ellipsize(draw, rest, fnt, max_w))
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


def _dashed_poly(
    draw: ImageDraw.ImageDraw,
    pts: List[Tuple[float, float]],
    color: str,
    width: float = 2.2,
    dash: float = 8.0,
    gap: float = 5.0,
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


def _draw_footer(draw: ImageDraw.ImageDraw, brand_name: str, report_date_label: Optional[str] = None) -> None:
    y = CARD_H - 56
    _line(draw, PAD, y, CARD_W - PAD, y, BORDER, 1.0)
    _text(draw, PAD, y + 18, brand_name, 16, TEXT_MUTED, bold=True)
    if report_date_label:
        _text(draw, CARD_W - PAD, y + 18, report_date_label, 16, TEXT_MUTED, align="right")


def _draw_grid_cell(
    draw: ImageDraw.ImageDraw,
    x: float,
    y: float,
    max_w: float,
    label: str,
    value: str,
    *,
    value_size: int = 30,
    value_color: str = TEXT,
    subtitle: Optional[str] = None,
    subtitle_color: str = TEXT_MUTED,
    align: str = "left",
) -> None:
    lbl_fnt = _font(16, False)
    lbl_txt = _ellipsize(draw, label, lbl_fnt, max_w)
    _text(draw, x, y, lbl_txt, 16, TEXT_MUTED, bold=False, align=align)

    val_fnt = _font(value_size, True)
    val_txt = _ellipsize(draw, value, val_fnt, max_w)
    _text(draw, x, y + 26, val_txt, value_size, value_color, bold=True, align=align)

    if subtitle:
        sub_fnt = _font(14, False)
        sub_txt = _ellipsize(draw, subtitle, sub_fnt, max_w)
        _text(draw, x, y + 26 + value_size + 6, sub_txt, 14, subtitle_color, align=align)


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
        _line(draw, mx, y - 3, mx, y + h + 3, "#475569", 2.2)


def _draw_tile(
    draw: ImageDraw.ImageDraw,
    x: float,
    y: float,
    w: float,
    h: float,
    label: str,
    value: str,
    color: str = TEXT,
    dot_color: Optional[str] = None,
) -> None:
    _round_rect(draw, x, y, w, h, 20, fill=SURFACE, outline=BORDER, width=1.25)
    lx = x + 22
    if dot_color:
        r = 6
        draw.ellipse(
            ((lx) * SCALE, (y + 30 - r) * SCALE, (lx + r * 2) * SCALE, (y + 30 + r) * SCALE),
            fill=dot_color,
        )
        lx += 20
    lbl_fnt = _font(17, True)
    _text(draw, lx, y + 30, _ellipsize(draw, label, lbl_fnt, w - 56), 17, TEXT_MUTED, bold=True, anchor_y="m")
    _text(draw, x + 22, y + 84, value, 46, color, bold=True)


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

    # Header
    per_fnt = _font(17, False)
    per_txt = _ellipsize(draw, period_label, per_fnt, 260)
    per_w = _measure_w(draw, per_txt, per_fnt)
    name_fnt = _font(34, True)
    mgr_name = _ellipsize(draw, mgr.get("managerName", "—"), name_fnt, INNER_W - per_w - 28)
    _text(draw, PAD, 42, mgr_name, 34, TEXT, bold=True, anchor_y="m")
    _text(draw, CARD_W - PAD, 42, per_txt, 17, TEXT_MUTED, bold=False, align="right", anchor_y="m")
    _line(draw, PAD, 78, CARD_W - PAD, 78, BORDER, 1.2)

    bands: List[str] = []
    if include_sales:
        bands.append("sales")
    if include_calls:
        bands.append("calls")
    if include_tasks:
        bands.append("tasks")

    top_y = 98
    bottom_limit = CARD_H - 76
    avail_h = bottom_limit - top_y
    band_gap = 18
    inner_px = 24
    default_h = {"sales": 268, "calls": 252, "tasks": 254}
    total_def = sum(default_h[b] for b in bands) + max(0, len(bands) - 1) * band_gap
    extra = int((avail_h - total_def) / len(bands)) if (0 < len(bands) < 3) else 0

    cur_y = top_y
    calls = mgr.get("calls") or {}
    x0 = PAD + inner_px
    xr = CARD_W - PAD - inner_px
    cw = INNER_W - inner_px * 2

    for band in bands:
        bh = default_h[band] + min(120, max(0, extra))
        _round_rect(draw, PAD, cur_y, INNER_W, bh, 20, fill=SURFACE, outline=BORDER, width=1.25)

        if band == "sales":
            # Accent bar + section label
            _round_rect(draw, x0, cur_y + 20, 6, 20, 3, fill=INDIGO)
            _text(draw, x0 + 16, cur_y + 30, L["band_sales"], 17, INDIGO, bold=True, anchor_y="m")
            cycle_days = float(mgr.get("avgCycleDays") or 0)
            _text(draw, xr, cur_y + 30, L["avg_cycle"](cycle_days), 16, TEXT_MUTED, align="right", anchor_y="m")

            hero_y = cur_y + 62
            rev_text = _fmt_money(mgr.get("revenue") or 0)
            win_rate = float(mgr.get("winRate") or 0)
            wr_color = GOOD if win_rate >= 30 else (WARN if win_rate >= 15 else (RISK if (mgr.get("closedLeads") or 0) > 0 else TEXT))
            avg_chk_text = _fmt_money(mgr.get("avgCheck") or 0)

            _draw_grid_cell(draw, x0, hero_y, 290, L["lbl_revenue"], rev_text, value_size=36, value_color=TEXT)
            _draw_grid_cell(draw, x0 + 306, hero_y, 170, L["lbl_conversion"], f"{win_rate:.1f}%", value_size=32, value_color=wr_color)
            _draw_grid_cell(draw, xr, hero_y, 185, L["lbl_avg_check"], avg_chk_text, value_size=26, value_color=TEXT_SECONDARY, align="right")

            div_y = cur_y + 148
            _line(draw, x0, div_y, xr, div_y, BORDER, 1.0)

            sub_y = div_y + 22
            col4 = cw / 4.0
            won_l = int(mgr.get("wonLeads") or 0)
            lost_l = int(mgr.get("lostLeads") or 0)
            open_l = int(mgr.get("openLeads") or 0)
            tot_l = int(mgr.get("totalLeads") or 0)
            lost_v = float(mgr.get("lostValue") or 0)
            open_v = float(mgr.get("openValue") or 0)

            _draw_grid_cell(draw, x0, sub_y, col4 - 10, L["lbl_deals_total"], str(tot_l), value_size=28)
            _draw_grid_cell(draw, x0 + col4, sub_y, col4 - 10, L["lbl_won"], str(won_l), value_size=28, value_color=GOOD if won_l > 0 else TEXT)
            _draw_grid_cell(
                draw, x0 + col4 * 2, sub_y, col4 - 10, L["lbl_lost"], str(lost_l),
                value_size=28, value_color=DANGER if lost_l > 0 else TEXT,
                subtitle=_fmt_money(lost_v) if lost_v > 0 else None,
            )
            _draw_grid_cell(
                draw, x0 + col4 * 3, sub_y, col4 - 4, L["lbl_in_work"], str(open_l),
                value_size=28,
                subtitle=_fmt_money(open_v) if open_v > 0 else None,
            )

        elif band == "calls":
            _round_rect(draw, x0, cur_y + 20, 6, 20, 3, fill=SKY)
            _text(draw, x0 + 16, cur_y + 30, L["band_calls"], 17, SKY, bold=True, anchor_y="m")

            col3 = cw / 3.0
            r1_y = cur_y + 62
            tot_c = int(calls.get("totalCalls") or 0)
            in_c = int(calls.get("inboundCalls") or 0)
            out_c = int(calls.get("outboundCalls") or 0)
            ans_c = int(calls.get("answeredCalls") or 0)
            miss_c = int(calls.get("missedCalls") or 0)
            tot_dur = _fmt_duration(int(calls.get("totalDurationSec") or 0), L)
            avg_dur = _fmt_duration(int(calls.get("answeredAvgDurationSec") or calls.get("avgDurationSec") or 0), L)

            _draw_grid_cell(draw, x0, r1_y, col3 - 10, L["lbl_calls_total"], str(tot_c), value_size=30)
            _draw_grid_cell(draw, x0 + col3, r1_y, col3 - 10, L["lbl_inbound"], str(in_c), value_size=30, value_color=SKY)
            _draw_grid_cell(draw, x0 + col3 * 2, r1_y, col3 - 4, L["lbl_outbound"], str(out_c), value_size=30, value_color=INDIGO)

            div_y = cur_y + 134
            _line(draw, x0, div_y, xr, div_y, BORDER, 1.0)

            r2_y = div_y + 22
            miss_color = RISK if miss_c >= 5 else (WARN if miss_c > 0 else TEXT)
            _draw_grid_cell(draw, x0, r2_y, col3 - 10, L["lbl_answered"], str(ans_c), value_size=28, value_color=GOOD if ans_c > 0 else TEXT)
            _draw_grid_cell(draw, x0 + col3, r2_y, col3 - 10, L["lbl_missed"], str(miss_c), value_size=28, value_color=miss_color)
            _draw_grid_cell(
                draw, x0 + col3 * 2, r2_y, col3 - 4, L["lbl_on_line"], tot_dur,
                value_size=26, subtitle=L["sub_avg_talk"](avg_dur),
            )

        elif band == "tasks":
            no_task = int(mgr.get("noTaskLeads") or 0)
            overdue = int(mgr.get("overdueTasksLeads") or 0)
            has_issues = no_task > 0 or overdue > 0
            band_col = DANGER if has_issues else GOOD

            _round_rect(draw, x0, cur_y + 20, 6, 20, 3, fill=band_col)
            _text(draw, x0 + 16, cur_y + 30, L["band_tasks"], 17, band_col, bold=True, anchor_y="m")

            col2 = cw / 2.0
            r1_y = cur_y + 62
            _draw_grid_cell(draw, x0, r1_y, col2 - 14, L["lbl_no_task"], str(no_task), value_size=34, value_color=DANGER if no_task > 0 else GOOD)
            _draw_grid_cell(draw, x0 + col2, r1_y, col2 - 8, L["lbl_overdue"], str(overdue), value_size=34, value_color=DANGER if overdue > 0 else GOOD)

            div_y = cur_y + 144
            _line(draw, x0, div_y, xr, div_y, BORDER, 1.0)

            col3 = cw / 3.0
            r2_y = div_y + 22
            t_comp = int(mgr.get("tasksCompleted") or 0)
            t_tot = int(mgr.get("tasksTotal") or 0)
            skips = int(mgr.get("stageSkipsCount") or 0)
            fill_pct = float(mgr.get("fieldsFillPercent") or 0)
            skips_col = DANGER if skips >= 4 else (AMBER if skips > 0 else TEXT)
            fields_col = GOOD if fill_pct >= 80 else (TEXT if fill_pct >= 50 else WARN)

            _draw_grid_cell(draw, x0, r2_y, col3 - 10, L["lbl_tasks"], f"{t_comp} / {t_tot}", value_size=26)
            _draw_grid_cell(draw, x0 + col3, r2_y, col3 - 10, L["lbl_skips"], str(skips), value_size=28, value_color=skips_col)
            _draw_grid_cell(draw, x0 + col3 * 2, r2_y, col3 - 4, L["lbl_fields"], f"{fill_pct:.0f}%", value_size=28, value_color=fields_col)

        cur_y += bh + band_gap

    _draw_footer(draw, brand_name, period_label)
    return img


def render_loss_reasons_card(
    mgr: Dict[str, Any],
    *,
    brand_name: str,
    period_label: str,
    lang: str = "ru",
) -> Image.Image:
    L = _get_labels(lang)
    img, draw = _new_card()

    name_fnt = _font(34, True)
    _text(draw, PAD, 42, _ellipsize(draw, mgr.get("managerName", "—"), name_fnt, INNER_W), 34, TEXT, bold=True, anchor_y="m")
    _text(draw, PAD, 84, f"{L['loss_title']}  ·  {period_label}", 18, TEXT_MUTED, anchor_y="m")
    _line(draw, PAD, 112, CARD_W - PAD, 112, BORDER, 1.2)

    reasons: List[Dict[str, Any]] = mgr.get("topLossReasons") or []
    total_cnt = sum(int(r.get("count") or 0) for r in reasons) or 1
    max_cnt = max([int(r.get("count") or 0) for r in reasons] or [1])
    shown = reasons[:7]

    y = 148
    for lr in shown:
        cnt = int(lr.get("count") or 0)
        val_txt = _fmt_money(float(lr.get("lostValue") or 0))
        share = round((cnt / total_cnt) * 100, 1)
        reason_fnt = _font(20, True)
        right_txt = f"{cnt} {L['unit_pcs']} · {val_txt}"
        right_w = _measure_w(draw, right_txt, reason_fnt)
        _text(draw, PAD, y, _ellipsize(draw, lr.get("reason", "—"), reason_fnt, INNER_W - right_w - 20), 20, TEXT, bold=True)
        _text(draw, CARD_W - PAD, y, right_txt, 20, TEXT_SECONDARY, bold=True, align="right")

        _draw_progress_bar(draw, PAD, y + 34, INNER_W, 14, max(4.0, (cnt / max_cnt) * 100.0), RISK_BAR, TRACK)
        _text(draw, PAD, y + 58, f"{share:.0f}%", 17, TEXT_MUTED)
        y += 102

    rem = len(reasons) - len(shown)
    if rem > 0:
        _text(draw, PAD, y + 6, L["more_count"](rem), 18, TEXT_MUTED, bold=True)

    _draw_footer(draw, brand_name, period_label)
    return img


def _draw_radar_chart(
    draw: ImageDraw.ImageDraw,
    axes: List[Dict[str, Any]],
    *,
    cx: float,
    cy: float,
    radius: float,
    score: float,
    show_team_avg: bool,
) -> None:
    axes = axes[:8]
    n = len(axes)
    if n < 3:
        return

    # Concentric grid polygons
    for ring in (0.25, 0.5, 0.75, 1.0):
        pts = []
        for i in range(n):
            ang = -math.pi / 2 + (2 * math.pi * i) / n
            pts.append((cx + math.cos(ang) * radius * ring, cy + math.sin(ang) * radius * ring))
        px_pts = [(p[0] * SCALE, p[1] * SCALE) for p in pts]
        draw.polygon(px_pts, outline=BORDER_STRONG if ring == 1.0 else BORDER, width=max(1, int(SCALE)))

    # Radial spokes
    for i in range(n):
        ang = -math.pi / 2 + (2 * math.pi * i) / n
        _line(draw, cx, cy, cx + math.cos(ang) * radius, cy + math.sin(ang) * radius, BORDER, 1.0)

    # Team avg dashed overlay
    if show_team_avg:
        avg_pts = []
        has_any = False
        for i, ax in enumerate(axes):
            t_pct = ax.get("teamAvgPercent")
            if t_pct is not None:
                has_any = True
            frac = max(0.0, min(1.0, float(t_pct or 0) / 100.0))
            ang = -math.pi / 2 + (2 * math.pi * i) / n
            avg_pts.append((cx + math.cos(ang) * radius * frac, cy + math.sin(ang) * radius * frac))
        if has_any:
            _dashed_poly(draw, avg_pts, "#64748b", width=2.4, dash=7.0, gap=5.0)

    # Manager polygon
    _, bar_col, fill_rgba = _score_color(score)
    mgr_pts = []
    for i, ax in enumerate(axes):
        frac = max(0.0, min(1.0, float(ax.get("compliancePercent") or 0) / 100.0))
        ang = -math.pi / 2 + (2 * math.pi * i) / n
        mgr_pts.append((cx + math.cos(ang) * radius * frac, cy + math.sin(ang) * radius * frac))
    px_mgr = [(p[0] * SCALE, p[1] * SCALE) for p in mgr_pts]
    draw.polygon(px_mgr, fill=fill_rgba, outline=bar_col, width=max(2, int(2.6 * SCALE)))
    for px, py in mgr_pts:
        r = 4.5
        draw.ellipse(((px - r) * SCALE, (py - r) * SCALE, (px + r) * SCALE, (py + r) * SCALE), fill=bar_col, outline=BG, width=SCALE)

    # Axis labels
    lbl_fnt = _font(14, True)
    pct_fnt = _font(14, False)
    for i, ax in enumerate(axes):
        ang = -math.pi / 2 + (2 * math.pi * i) / n
        lx = cx + math.cos(ang) * (radius + 26)
        ly = cy + math.sin(ang) * (radius + 22)
        c = math.cos(ang)
        if c > 0.25:
            align = "left"
        elif c < -0.25:
            align = "right"
        else:
            align = "center"
        title = _ellipsize(draw, ax.get("ruleTitle") or "", lbl_fnt, 160)
        pct_val = f"{round(float(ax.get('compliancePercent') or 0))}%"
        _text(draw, lx, ly - 8, title, 14, TEXT_SECONDARY, bold=True, align=align, anchor_y="m")
        _text(draw, lx, ly + 10, pct_val, 14, TEXT_MUTED, bold=False, align=align, anchor_y="m")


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

    # Header
    score_block_w = 120 if want_qc else 0
    name_fnt = _font(32, True)
    _text(
        draw, PAD, 48,
        _ellipsize(draw, mgr.get("managerName", "—"), name_fnt, INNER_W - score_block_w - 16),
        32, TEXT, bold=True, anchor_y="m",
    )

    if want_qc:
        sc_txt_col, _, _ = _score_color(qc_score)
        _text(draw, CARD_W - PAD, 44, f"{qc_score:.0f}" if qc_score > 0 else "—", 46, sc_txt_col, bold=True, align="right", anchor_y="m")
        _text(draw, CARD_W - PAD, 80, L["qc_score_label"], 16, TEXT_MUTED, bold=True, align="right", anchor_y="m")

    pill_label = L["modules_pill"] if (want_qc and want_anom) else (L["qc_pill"] if want_qc else L["anom_title"])
    pill_col = GOOD if want_qc else DANGER
    _round_rect(draw, PAD, 84, 6, 18, 3, fill=pill_col)
    _text(draw, PAD + 14, 93, f"{pill_label}  ·  {period_label}", 17, TEXT_SECONDARY, bold=True, anchor_y="m")

    y = 124

    # Anomaly-only 2x2 grid
    if not want_qc and want_anom:
        gap = 18
        tw = (INNER_W - gap) / 2.0
        anom_deals = int(anom.get("anomalyDealsCount") or 0)
        fault = int(anom.get("managerFaultCount") or 0)
        stale = int(mgr.get("staleLeads") or 0)
        skips = int(mgr.get("stageSkipsCount") or 0)
        _draw_tile(draw, PAD, y + 18, tw, 178, L["lbl_anomalies"], str(anom_deals), RISK if anom_deals > 0 else GOOD, RISK_BAR if anom_deals > 0 else GOOD_BAR)
        _draw_tile(draw, PAD + tw + gap, y + 18, tw, 178, L["lbl_fault"], str(fault), RISK if fault > 0 else GOOD, RISK_BAR if fault > 0 else GOOD_BAR)
        _draw_tile(draw, PAD, y + 214, tw, 178, L["lbl_stale"], str(stale), WARN if stale > 0 else GOOD, WARN_BAR if stale > 0 else GOOD_BAR)
        _draw_tile(draw, PAD + tw + gap, y + 214, tw, 178, L["lbl_skips"], str(skips), WARN if skips > 0 else GOOD, WARN_BAR if skips > 0 else GOOD_BAR)
        _draw_footer(draw, brand_name, period_label)
        return img

    # QC Radar or Summary tiles
    anom_strip_h = 104 if want_anom else 0
    if len(rules) >= 3:
        box_h = 378 if want_anom else 424
        _round_rect(draw, PAD, y, INNER_W, box_h, 22, fill=SURFACE, outline=BORDER, width=1.25)
        rad = 94 if want_anom else 112
        _draw_radar_chart(
            draw, rules,
            cx=CARD_W / 2.0,
            cy=y + (box_h - 38) / 2.0 + 4,
            radius=rad,
            score=qc_score,
            show_team_avg=has_team_avg,
        )
        # Legend
        ly = y + box_h - 22
        _, bar_col, _ = _score_color(qc_score)
        leg_fnt = _font(15, True)
        leg1 = L["manager_legend"] if has_team_avg else _ellipsize(draw, mgr.get("managerName", ""), leg_fnt, 220)
        w1 = _measure_w(draw, leg1, leg_fnt) + 22
        w2 = (_measure_w(draw, L["team_avg_legend"], leg_fnt) + 38) if has_team_avg else 0
        total_lw = w1 + (28 + w2 if has_team_avg else 0)
        lx = CARD_W / 2.0 - total_lw / 2.0
        _round_rect(draw, lx, ly - 6, 12, 12, 3, fill=bar_col)
        _text(draw, lx + 18, ly, leg1, 15, TEXT_SECONDARY, bold=True, anchor_y="m")
        if has_team_avg:
            lx += w1 + 28
            _dashed_poly(draw, [(lx, ly), (lx + 24, ly)], "#64748b", width=2.4, dash=6, gap=4)
            _text(draw, lx + 32, ly, L["team_avg_legend"], 15, TEXT_MUTED, bold=True, anchor_y="m")
        y += box_h + 26
    elif 0 < len(rules) < 3:
        _round_rect(draw, PAD, y, INNER_W, 56, 16, fill=SURFACE, outline=BORDER, width=1.0)
        _text(draw, PAD + 20, y + 28, L["qc_min_rules"], 17, TEXT_MUTED, bold=True, anchor_y="m")
        y += 76
    else:
        gap = 16
        tw = (INNER_W - gap) / 2.0
        audited = int(calls.get("analyzedCalls") or 0)
        low_c = int(calls.get("lowScoreCalls") or 0)
        _draw_tile(draw, PAD, y, tw, 152, L["kpi_audited"], str(audited), TEXT)
        _draw_tile(draw, PAD + tw + gap, y, tw, 152, L["kpi_low_calls"], str(low_c), RISK if low_c > 0 else GOOD, RISK_BAR if low_c > 0 else GOOD_BAR)
        y += 180

    # Top 3 weakest rules (or top 3 mistakes if no rules)
    rules_max_y = CARD_H - 80 - anom_strip_h
    if rules:
        sorted_weak = sorted(rules, key=lambda r: float(r.get("compliancePercent") or 0))
        _text(draw, PAD, y, L["qc_weak_rules"], 17, TEXT_MUTED, bold=True)
        hidden = max(0, len(sorted_weak) - 3)
        if hidden > 0:
            _text(draw, CARD_W - PAD, y, L["more_count"](hidden), 16, TEXT_MUTED, bold=True, align="right")
        y += 32
        shown = sorted_weak[:3]
        step = max(58, min(72, int((rules_max_y - y) / max(1, len(shown)))))
        rule_fnt = _font(19, True)
        for ax in shown:
            pct = float(ax.get("compliancePercent") or 0)
            tc, bc, _ = _score_color(pct)
            _text(draw, PAD, y, _ellipsize(draw, ax.get("ruleTitle") or "—", rule_fnt, INNER_W - 90), 19, TEXT, bold=True)
            _text(draw, CARD_W - PAD, y, f"{round(pct)}%", 19, tc, bold=True, align="right")
            _draw_progress_bar(draw, PAD, y + 30, INNER_W, 12, pct, bc, TRACK, ax.get("teamAvgPercent"))
            y += step
    elif mistakes:
        _text(draw, PAD, y, L["qc_mistakes"], 17, TEXT_MUTED, bold=True)
        hidden = max(0, len(mistakes) - 3)
        if hidden > 0:
            _text(draw, CARD_W - PAD, y, L["more_count"](hidden), 16, TEXT_MUTED, bold=True, align="right")
        y += 32
        m_fnt = _font(19, True)
        for ms in mistakes[:3]:
            _text(draw, PAD, y, _ellipsize(draw, ms.get("mistake") or "—", m_fnt, INNER_W - 90), 19, TEXT, bold=True)
            _text(draw, CARD_W - PAD, y, f"×{int(ms.get('count') or 0)}", 19, RISK, bold=True, align="right")
            y += 50

    # Compact Anomaly Footer Strip
    if want_anom:
        strip_y = CARD_H - 166
        _line(draw, PAD, strip_y, CARD_W - PAD, strip_y, BORDER, 1.2)
        anom_deals = int(anom.get("anomalyDealsCount") or 0)
        fault = int(anom.get("managerFaultCount") or 0)
        stale = int(mgr.get("staleLeads") or 0)
        strip_items = [
            (L["lbl_anomalies"], str(anom_deals), RISK if anom_deals > 0 else TEXT),
            (L["lbl_fault"], str(fault), RISK if fault > 0 else TEXT),
            (L["lbl_stale"], str(stale), WARN if stale > 0 else TEXT_MUTED),
        ]
        col_w = INNER_W / 3.0
        for idx, (lbl, val, col) in enumerate(strip_items):
            cx = PAD + idx * col_w
            _text(draw, cx, strip_y + 18, val, 30, col, bold=True)
            _text(draw, cx, strip_y + 56, lbl, 16, TEXT_MUTED, bold=True)

    _draw_footer(draw, brand_name, period_label)
    return img


def _build_qc_continuation_items(mgr: Dict[str, Any]) -> List[Dict[str, Any]]:
    calls = mgr.get("calls") or {}
    rules = calls.get("rulesCompliance") or []
    mistakes = calls.get("topMistakes") or []
    items: List[Dict[str, Any]] = []
    if len(rules) > 3:
        sorted_weak = sorted(rules, key=lambda r: float(r.get("compliancePercent") or 0))
        for r in sorted_weak[3:]:
            items.append({"kind": "rule", "data": r})
        for m in mistakes:
            items.append({"kind": "mistake", "data": m})
    elif not rules and len(mistakes) > 3:
        for m in mistakes[3:]:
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
    p_fnt = _font(16, True)
    pw = _measure_w(draw, page_txt, p_fnt) + 28
    _round_rect(draw, CARD_W - PAD - pw, 32, pw, 32, 16, fill=SURFACE, outline=BORDER, width=1.0)
    _text(draw, CARD_W - PAD - pw / 2.0, 48, page_txt, 16, TEXT_MUTED, bold=True, align="center", anchor_y="m")

    name_fnt = _font(32, True)
    _text(draw, PAD, 48, _ellipsize(draw, mgr.get("managerName", "—"), name_fnt, INNER_W - pw - 16), 32, TEXT, bold=True, anchor_y="m")
    _text(draw, PAD, 86, f"{L['qc_rules_all']}  ·  {period_label}", 17, TEXT_MUTED, anchor_y="m")
    _line(draw, PAD, 112, CARD_W - PAD, 112, BORDER, 1.2)

    y = 144
    item_fnt = _font(19, True)
    for it in items_slice:
        if it["kind"] == "rule":
            r = it["data"]
            pct = float(r.get("compliancePercent") or 0)
            tc, bc, _ = _score_color(pct)
            _text(draw, PAD, y, _ellipsize(draw, r.get("ruleTitle") or "—", item_fnt, INNER_W - 96), 19, TEXT, bold=True)
            _text(draw, CARD_W - PAD, y, f"{round(pct)}%", 19, tc, bold=True, align="right")
            _draw_progress_bar(draw, PAD, y + 32, INNER_W, 12, pct, bc, TRACK, r.get("teamAvgPercent"))
            detail = f"{int(r.get('passedCount') or 0)} / {int(r.get('totalCount') or 0)}"
            _text(draw, PAD, y + 52, detail, 15, TEXT_MUTED)
            y += 120
        else:
            m = it["data"]
            _round_rect(draw, PAD, y - 4, INNER_W, 88, 16, fill=SURFACE, outline=BORDER, width=1.0)
            lines = _wrap_lines(draw, m.get("mistake") or "—", item_fnt, INNER_W - 110, max_lines=2)
            for li, line in enumerate(lines):
                _text(draw, PAD + 20, y + 18 + li * 26, line, 19, TEXT, bold=True)
            _text(draw, CARD_W - PAD - 20, y + 38, f"×{int(m.get('count') or 0)}", 22, RISK, bold=True, align="right", anchor_y="m")
            y += 108

    _draw_footer(draw, brand_name, period_label)
    return img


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
    Renders all enabled cards for a single manager and encodes them to PNG or JPG (quality 94).
    Caps total cards to 10 (Telegram sendMediaGroup limit).
    Returns list of (filename, image_bytes, mime_type).
    """
    lang = "uz" if settings.get("language") == "uz" else "ru"
    fmt = "jpg" if settings.get("format") == "jpg" else "png"
    inc_sales = bool(settings.get("include_sales", True))
    inc_calls = bool(settings.get("include_calls", True))
    inc_tasks = bool(settings.get("include_tasks", True))
    inc_loss = bool(settings.get("include_loss_reasons", False))
    inc_qc = bool(settings.get("include_qc", True))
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

    if want_qc:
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
