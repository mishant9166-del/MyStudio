const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const dbPath = path.resolve(__dirname, 'techris_admin.db');
const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error('Error opening database', err.message);
    } else {
        console.log('Connected to the SQLite database.');
        db.run(`CREATE TABLE IF NOT EXISTS licenses (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id TEXT,
            device_id TEXT UNIQUE,
            status TEXT DEFAULT 'ACTIVE',
            expiry_date TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`, (err) => {
            if (err) console.error('Error creating licenses table', err.message);
            else console.log('Licenses table ready.');
        });

        db.run(`CREATE TABLE IF NOT EXISTS settings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            admin_email TEXT DEFAULT 'admin@mystudio.com',
            default_license_days INTEGER DEFAULT 365,
            app_name TEXT DEFAULT 'MyStudio'
        )`, (err) => {
            if (err) console.error('Error creating settings table', err.message);
            else {
                console.log('Settings table ready.');
                db.get("SELECT COUNT(*) as count FROM settings", (err, row) => {
                    if (row && row.count === 0) {
                        db.run("INSERT INTO settings (admin_email) VALUES ('admin@mystudio.com')");
                    }
                });
            }
        });
    }
});

module.exports = db;
