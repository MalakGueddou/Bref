"""Application web de raccourcissement d'URL avec Flask, SQLite et qrcode."""

from __future__ import annotations

import io
import os
import secrets
import sqlite3
import string
from contextlib import closing
from pathlib import Path
from urllib.parse import urlparse

import qrcode
from PIL import Image, ImageDraw, ImageFont
from flask import (
    Flask,
    abort,
    jsonify,
    redirect,
    render_template,
    request,
    send_file,
    url_for,
)
from werkzeug.exceptions import HTTPException

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "database.db"
CODE_ALPHABET = string.ascii_letters + string.digits
CODE_LENGTH = 6
MAX_URL_LENGTH = 2048

app = Flask(__name__)


def get_db() -> sqlite3.Connection:
    """Ouvre une connexion SQLite avec accès aux colonnes par nom."""
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    """Crée la table SQLite si elle n'existe pas encore."""
    with closing(get_db()) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS urls (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                code TEXT NOT NULL UNIQUE,
                original_url TEXT NOT NULL,
                clicks INTEGER NOT NULL DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        conn.commit()


def validate_url(raw_url: str) -> tuple[bool, str, str | None]:
    """Valide et normalise une URL (protocoles http:// et https:// uniquement)."""
    cleaned = (raw_url or "").strip()
    if not cleaned:
        return False, "", "Veuillez saisir une URL longue."
    if len(cleaned) > MAX_URL_LENGTH:
        return False, "", "L'URL dépasse la longueur maximale autorisée."

    if "://" not in cleaned:
        cleaned = f"https://{cleaned}"

    parsed = urlparse(cleaned)
    if parsed.scheme.lower() not in ("http", "https"):
        return False, "", "Seules les URL http:// et https:// sont autorisées."
    if not parsed.hostname or ("." not in parsed.hostname and parsed.hostname != "localhost"):
        return False, "", "Nom de domaine invalide (ex. https://exemple.fr/page)."

    return True, cleaned, None


def generate_unique_code(conn: sqlite3.Connection, length: int = CODE_LENGTH) -> str:
    """Génère un code court unique absent de la base SQLite."""
    for _ in range(20):
        candidate = "".join(secrets.choice(CODE_ALPHABET) for _ in range(length))
        exists = conn.execute(
            "SELECT 1 FROM urls WHERE code = ? LIMIT 1", (candidate,)
        ).fetchone()
        if exists is None:
            return candidate
    raise RuntimeError("Impossible de générer un code court unique.")


def serialize_row(row: sqlite3.Row) -> dict[str, object]:
    """Convertit une ligne SQLite en dictionnaire JSON."""
    code = str(row["code"])
    return {
        "id": int(row["id"]),
        "code": code,
        "originalUrl": str(row["original_url"]),
        "shortUrl": url_for("redirect_short_url", code=code, _external=True),
        "clicks": int(row["clicks"]),
        "createdAt": str(row["created_at"]),
    }


@app.route("/", methods=["GET"])
def index():
    """Page principale : formulaire, lien actif avec QR code et tableau des clics."""
    with closing(get_db()) as conn:
        rows = conn.execute(
            "SELECT id, code, original_url, clicks, created_at FROM urls ORDER BY id DESC"
        ).fetchall()
    links = [serialize_row(row) for row in rows]
    total_clicks = sum(int(link["clicks"]) for link in links)
    return render_template("index.html", links=links, total_clicks=total_clicks)


@app.route("/api/links", methods=["GET"])
def list_links():
    """Retourne tous les liens raccourcis et leur nombre de clics."""
    with closing(get_db()) as conn:
        rows = conn.execute(
            "SELECT id, code, original_url, clicks, created_at FROM urls ORDER BY id DESC"
        ).fetchall()
    links = [serialize_row(row) for row in rows]
    return jsonify({"links": links})


@app.route("/api/shorten", methods=["POST"])
def shorten_url():
    """Crée un lien court unique dans SQLite à partir d'une URL longue."""
    payload = request.get_json(silent=True) or {}
    raw_url = str(payload.get("url", ""))
    is_valid, normalized_url, error = validate_url(raw_url)
    if not is_valid:
        return jsonify({"error": error}), 422

    with closing(get_db()) as conn:
        code = generate_unique_code(conn)
        cursor = conn.execute(
            "INSERT INTO urls (code, original_url, clicks) VALUES (?, ?, 0)",
            (code, normalized_url),
        )
        conn.commit()
        row = conn.execute(
            "SELECT id, code, original_url, clicks, created_at FROM urls WHERE id = ?",
            (cursor.lastrowid,),
        ).fetchone()

    return jsonify({"link": serialize_row(row)}), 201


@app.route("/api/links/<code>", methods=["DELETE"])
def delete_link(code: str):
    """Supprime un lien court de la base SQLite."""
    with closing(get_db()) as conn:
        cursor = conn.execute("DELETE FROM urls WHERE code = ?", (code,))
        conn.commit()
        if cursor.rowcount == 0:
            abort(404, description="Ce lien court n'existe pas.")
    return jsonify({"deleted": True, "code": code})


@app.route("/r/<code>", methods=["GET"])
def redirect_short_url(code: str):
    """Incrémente le compteur de clics puis redirige automatiquement vers l'URL originale."""
    with closing(get_db()) as conn:
        row = conn.execute(
            "SELECT id, original_url FROM urls WHERE code = ?",
            (code,),
        ).fetchone()
        if row is None:
            abort(404, description="Ce lien court n'existe pas.")

        target_url = str(row["original_url"])
        parsed = urlparse(target_url)
        if parsed.scheme.lower() not in ("http", "https"):
            abort(400, description="URL de destination invalide.")

        conn.execute(
            "UPDATE urls SET clicks = clicks + 1 WHERE id = ?",
            (row["id"],),
        )
        conn.commit()

    return redirect(target_url, code=302)


def _load_font(candidates: list[str], size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    """Charge la première police disponible sur le système (Windows, macOS, Linux)."""
    for font_path in candidates:
        if os.path.exists(font_path):
            try:
                return ImageFont.truetype(font_path, size)
            except OSError:
                continue
    return ImageFont.load_default()


def _truncate_text(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.ImageFont, max_width: int) -> str:
    """Tronque un texte proprement avec '…' s'il dépasse la largeur maximale."""
    if draw.textlength(text, font=font) <= max_width:
        return text
    trimmed = text
    while trimmed and draw.textlength(trimmed + "…", font=font) > max_width:
        trimmed = trimmed[:-1]
    return (trimmed + "…") if trimmed else text


def build_qr_card_image(
    qr_img: Image.Image,
    code: str,
    short_url: str,
    original_url: str,
) -> Image.Image:
    """Compose une carte PNG élégante 'Billet d'Accès' autour du QR code."""
    width, height = 900, 1240
    ivory = "#FAF8F4"
    velvet = "#0E0D0C"
    velvet_border = "#2B2620"
    brass = "#D6BE93"
    brass_line = "#4D4334"
    brass_frame = "#8B7654"
    stone = "#B4ACA0"
    muted = "#9C9488"

    serif_fonts = [
        "C:/Windows/Fonts/georgiab.ttf",
        "C:/Windows/Fonts/georgia.ttf",
        "/System/Library/Fonts/Supplemental/Georgia Bold.ttf",
        "/System/Library/Fonts/Supplemental/Georgia.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf",
    ]
    mono_fonts = [
        "C:/Windows/Fonts/consolab.ttf",
        "C:/Windows/Fonts/consola.ttf",
        "/System/Library/Fonts/Menlo.ttc",
        "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationMono-Bold.ttf",
    ]
    sans_fonts = [
        "C:/Windows/Fonts/segoeui.ttf",
        "C:/Windows/Fonts/arial.ttf",
        "/System/Library/Fonts/Helvetica.ttc",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    ]

    font_brand = _load_font(serif_fonts, 60)
    font_proto = _load_font(mono_fonts, 18)
    font_label = _load_font(sans_fonts, 19)
    font_code = _load_font(mono_fonts, 48)
    font_url = _load_font(sans_fonts, 21)
    font_footer = _load_font(sans_fonts, 17)

    canvas = Image.new("RGB", (width, height), ivory)
    draw = ImageDraw.Draw(canvas)

    # Carte principale velours noir + cadre intérieur fin en or champagne
    card_box = [48, 48, width - 48, height - 48]
    draw.rounded_rectangle(card_box, radius=36, fill=velvet, outline=velvet_border, width=2)
    draw.rounded_rectangle([72, 72, width - 72, height - 72], radius=24, outline=brass_line, width=2)

    # En-tête éditorial : marque "Bref" et mention HTTP 302
    draw.text((118, 108), "Bref", font=font_brand, fill=ivory)
    proto_text = "HTTP 302"
    proto_w = draw.textlength(proto_text, font=font_proto)
    draw.text((width - 118 - proto_w, 134), proto_text, font=font_proto, fill=brass)

    # Ligne de séparation fine avec losange champagne centré
    div_y = 204
    cx = width // 2
    draw.line([(118, div_y), (cx - 22, div_y)], fill=brass_line, width=2)
    draw.line([(cx + 22, div_y), (width - 118, div_y)], fill=brass_line, width=2)
    draw.polygon([(cx, div_y - 8), (cx + 8, div_y), (cx, div_y + 8), (cx - 8, div_y)], fill=brass)

    # Sous-titre au-dessus du QR code
    eyebrow = "Carte d'accès  ·  QR code"
    eyebrow_w = draw.textlength(eyebrow, font=font_label)
    draw.text((cx - eyebrow_w / 2, 244), eyebrow, font=font_label, fill=stone)

    # Cadre blanc du QR code centré avec fine bordure champagne
    plate_size = 520
    plate_x = (width - plate_size) // 2
    plate_y = 294
    draw.rounded_rectangle(
        [plate_x - 3, plate_y - 3, plate_x + plate_size + 3, plate_y + plate_size + 3],
        radius=30,
        outline=brass_frame,
        width=2,
    )
    draw.rounded_rectangle(
        [plate_x, plate_y, plate_x + plate_size, plate_y + plate_size],
        radius=27,
        fill="#FFFFFF",
    )

    qr_target_size = 468
    nearest = getattr(Image, "Resampling", Image).NEAREST
    qr_resized = qr_img.convert("RGB").resize((qr_target_size, qr_target_size), nearest)
    qr_pos = (plate_x + (plate_size - qr_target_size) // 2, plate_y + (plate_size - qr_target_size) // 2)
    canvas.paste(qr_resized, qr_pos)

    # Perforation en pointillés + encoches latérales façon billet
    perf_y = 876
    for x in range(118, width - 118, 22):
        draw.line([(x, perf_y), (min(x + 11, width - 118), perf_y)], fill=brass_line, width=2)
    notch_r = 16
    draw.ellipse([48 - notch_r, perf_y - notch_r, 48 + notch_r, perf_y + notch_r], fill=ivory)
    draw.ellipse(
        [width - 48 - notch_r, perf_y - notch_r, width - 48 + notch_r, perf_y + notch_r],
        fill=ivory,
    )

    # Bloc inférieur : code court, destination et consigne de scan
    addr_label = "Adresse raccourcie"
    addr_w = draw.textlength(addr_label, font=font_label)
    draw.text((cx - addr_w / 2, 926), addr_label, font=font_label, fill=brass)

    short_label = f"/r/{code}"
    short_w = draw.textlength(short_label, font=font_code)
    draw.text((cx - short_w / 2, 964), short_label, font=font_code, fill="#FFFFFF")

    display_dest = original_url.replace("https://", "").replace("http://", "") or short_url
    display_dest = _truncate_text(draw, display_dest, font_url, 640)
    dest_w = draw.textlength(display_dest, font=font_url)
    draw.text((cx - dest_w / 2, 1034), display_dest, font=font_url, fill=stone)

    footer_text = "Scannez pour accéder au lien"
    footer_w = draw.textlength(footer_text, font=font_footer)
    draw.text((cx - footer_w / 2, 1096), footer_text, font=font_footer, fill=muted)

    return canvas


@app.route("/qr/<code>", methods=["GET"])
def generate_qr_code(code: str):
    """Génère le QR code PNG : simple à l'écran, ou sur carte élégante au téléchargement."""
    with closing(get_db()) as conn:
        row = conn.execute(
            "SELECT code, original_url FROM urls WHERE code = ?",
            (code,),
        ).fetchone()
        if row is None:
            abort(404, description="Ce lien court n'existe pas.")

    short_url = url_for("redirect_short_url", code=code, _external=True)

    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=12,
        border=2,
    )
    qr.add_data(short_url)
    qr.make(fit=True)
    qr_img = qr.make_image(fill_color="#0E0D0C", back_color="#FFFFFF").get_image()

    download = request.args.get("download") == "1"
    if download:
        output_img = build_qr_card_image(
            qr_img=qr_img,
            code=code,
            short_url=short_url,
            original_url=str(row["original_url"]),
        )
        filename = f"bref-carte-{code}.png"
    else:
        output_img = qr_img
        filename = f"qr-{code}.png"

    buffer = io.BytesIO()
    output_img.save(buffer, format="PNG")
    buffer.seek(0)

    return send_file(
        buffer,
        mimetype="image/png",
        as_attachment=download,
        download_name=filename,
    )


@app.errorhandler(HTTPException)
def handle_http_error(error: HTTPException):
    """Utilise Werkzeug pour renvoyer des erreurs HTTP propres en JSON ou HTML."""
    if request.path.startswith("/api/"):
        return jsonify({"error": error.description}), error.code
    return render_template("error.html", code=error.code, message=error.description), error.code


init_db()

if __name__ == "__main__":
    debug_mode = os.environ.get("FLASK_DEBUG", "0") == "1"
    port = int(os.environ.get("PORT", "5000"))
    app.run(host="127.0.0.1", port=port, debug=debug_mode)
