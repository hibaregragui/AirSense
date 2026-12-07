// Creates a user in MySQL (or changes the password of an existing one).   Usage:
//   node create-user.js <username> <password>
// Example:
//   node create-user.js amin MonMotDePasse
import { pool } from "./db.js";
import { hashPassword } from "./auth.js";

// Your tables. Only created if they do not exist yet.
const SQL_UTILISATEURS = `CREATE TABLE IF NOT EXISTS utilisateurs (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  nom_utilisateur VARCHAR(100) NOT NULL UNIQUE,
  mot_de_passe VARCHAR(255) NOT NULL,
  date_creation DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

const SQL_CONNEXIONS = `CREATE TABLE IF NOT EXISTS connexions (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  utilisateur_id INT UNSIGNED NOT NULL,
  date_connexion DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  adresse_ip VARCHAR(45) DEFAULT NULL,
  statut ENUM('succes', 'echec') NOT NULL DEFAULT 'succes',
  PRIMARY KEY (id),
  KEY idx_utilisateur_id (utilisateur_id),
  CONSTRAINT fk_connexions_utilisateur FOREIGN KEY (utilisateur_id) REFERENCES utilisateurs (id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

const [username, password] = process.argv.slice(2);

if (!username || !password || password.length < 6) {
  console.log("Usage: node create-user.js <username> <password (6+ characters)>");
  process.exit(1);
}

// MySQL checks the CREATE privilege even for "CREATE TABLE IF NOT EXISTS" on an existing table,
// so first look whether the table is there (only needs SELECT).
async function tableExists(name) {
  try {
    await pool.query(`SELECT 1 FROM ${name} LIMIT 1`);
    return true;
  } catch (e) {
    if (e.code === "ER_NO_SUCH_TABLE") return false;
    throw e;
  }
}

try {
  for (const [name, sql] of [["utilisateurs", SQL_UTILISATEURS], ["connexions", SQL_CONNEXIONS]]) {
    if (await tableExists(name)) continue;
    try {
      await pool.query(sql);
      console.log(`Table "${name}" created.`);
    } catch (e) {
      console.error(`Table "${name}" does not exist and could not be created (${e.message}).\n` +
                    `Create it in phpMyAdmin (SQL tab) with:\n\n${sql};\n`);
      process.exit(1);
    }
  }
  const hash = await hashPassword(password);
  const [r] = await pool.execute(
    `INSERT INTO utilisateurs (nom_utilisateur, mot_de_passe) VALUES (?, ?)
     ON DUPLICATE KEY UPDATE mot_de_passe = VALUES(mot_de_passe)`,
    [username.trim(), hash]);
  console.log(r.affectedRows === 1 ? `OK: user "${username}" created.` : `OK: password of "${username}" updated.`);
} catch (e) {
  if (e.code === "ER_TABLEACCESS_DENIED_ERROR") {
    console.error(`MySQL permission problem: ${e.message}\n` +
      "Run this in phpMyAdmin (SQL tab, logged in as root):\n\n" +
      "GRANT SELECT, INSERT, UPDATE ON airsense.utilisateurs TO 'airsense_app'@'localhost';\n" +
      "GRANT SELECT, INSERT ON airsense.connexions TO 'airsense_app'@'localhost';\n" +
      "FLUSH PRIVILEGES;\n");
  } else {
    console.error("MySQL error:", e.message);
  }
  process.exitCode = 1;
} finally {
  await pool.end();
}
