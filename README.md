# Bref — Raccourcisseur d'URL (Python & Flask)

Application web réalisée avec Python, Flask et SQLite permettant de raccourcir des URLs, suivre les clics et générer des QR codes téléchargeables sur une carte élégante.

## Technologies utilisées

- **Python** : langage principal
- **Flask** : serveur web et routes de redirection
- **SQLite** : base de données locale (`database.db`)
- **HTML5 / CSS3** : interface utilisateur (`templates/` et `static/style.css`)
- **JavaScript** : interactions dynamiques (`static/app.js`)
- **qrcode & Pillow** : génération et export du QR code en carte PNG
- **Werkzeug** : gestion propre des erreurs HTTP

## Fonctionnalités

1. **Liens courts uniques** : saisissez une URL longue pour obtenir un code unique stocké dans SQLite.
2. **Redirection automatique** : accéder à `/r/<code>` redirige (`HTTP 302`) vers l'URL d'origine.
3. **Compteur de clics** : le total des clics s'incrémente automatiquement à chaque redirection.
4. **QR code élégant** : aperçu sur la page (`/qr/<code>`) et téléchargement sur carte PNG (`/qr/<code>?download=1`).

## Lancer le projet en local

1. Cloner le dépôt : `git clone https://github.com/MalakGueddou/Bref.git`
2. Ouvrir le dossier : `cd Bref`
3. Créer et activer l'environnement virtuel : `python -m venv venv` puis `source venv/Scripts/activate` (Windows Git Bash)
4. Installer les dépendances : `pip install -r requirements.txt`
5. Démarrer le serveur : `python app.py`
6. Ouvrir `http://127.0.0.1:5000` dans le navigateur.
