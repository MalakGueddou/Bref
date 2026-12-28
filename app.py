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


@app.route("/qr/<code>", methods=["GET"])
def generate_qr_code(code: str):
    """Génère l'image PNG du QR code pointant directement vers le lien court."""
    with closing(get_db()) as conn:
        row = conn.execute(
            "SELECT code FROM urls WHERE code = ?",
            (code,),
        ).fetchone()
        if row is None:
            abort(404, description="Ce lien court n'existe pas.")

    short_url = url_for("redirect_short_url", code=code, _external=True)

    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=10,
        border=2,
    )
    qr.add_data(short_url)
    qr.make(fit=True)
    img = qr.make_image(fill_color="#0E0D0C", back_color="#FFFFFF")

    buffer = io.BytesIO()
    img.save(buffer, format="PNG")
    buffer.seek(0)

    download = request.args.get("download") == "1"
    return send_file(
        buffer,
        mimetype="image/png",
        as_attachment=download,
        download_name=f"qr-{code}.png",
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