AIRSENSE - how to run
=====================
1. Start XAMPP (MySQL only is needed) and make sure the tables exist in the `airsense` database:
   mesures, alertes, ventilateur_etats, utilisateurs, connexions.
2. In this folder:   npm install
3. Add a user (phpMyAdmin > airsense > SQL tab):
     INSERT INTO utilisateurs (nom_utilisateur, mot_de_passe) VALUES ('amin', SHA2('MonMotDePasse', 256));
   (or:  node create-user.js amin MonMotDePasse)
4. Start the bridge:   npm start
5. Open  https://localhost:8080  (accept the certificate warning once) and log in.

Settings to check at the top of scriptDBMonitor.js: certificate paths, MQTT address / user / password,
REFERENCE_SIZE (readings the monitor learns from; the monitor needs at least 53, 17280 = 24 h).
MySQL settings are in db.js.
