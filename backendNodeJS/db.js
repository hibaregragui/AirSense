// MySQL connection (XAMPP). Shared by the bridge and create-user.js
import mysql from "mysql2/promise";

export const pool = mysql.createPool({
  host: "127.0.0.1",
  port: 3307,
  user: "airsense_app",
  password: "motdepasse",
  database: "airsense",
  connectionLimit: 5,
});
