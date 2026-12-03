
from flask import Flask, render_template, request, jsonify
import sqlite3
import random
from pathlib import Path
from datetime import datetime

app = Flask(__name__)

DB_PATH = Path(__file__).with_name("game.db")


# ==========================================
# DATABASE
# ==========================================

def db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    with db() as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS players (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                student_number TEXT NOT NULL UNIQUE,
                created_at TEXT NOT NULL
            )
        """)

        conn.execute("""
            CREATE TABLE IF NOT EXISTS results (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                player_id INTEGER NOT NULL,
                score INTEGER NOT NULL,
                misses INTEGER NOT NULL,
                result TEXT NOT NULL,
                played_at TEXT NOT NULL,
                FOREIGN KEY(player_id) REFERENCES players(id)
            )
        """)


# ==========================================
# GAME CONFIGURATION
# ==========================================

NUM_BALLOONS = 4
REQUIRED_SCORE = 3
MAX_MISSES = 2
SHOT_TIME = 10

DEMO_READINGS = [850, 860, 840, 855]


# ==========================================
# GAME STATE
# ==========================================

game_state = {
    "mode": "SETUP",

    "demo_mode": False,

    "sensors": [False] * NUM_BALLOONS,

    "sensor_readings": [4095] * NUM_BALLOONS,

    "player": None,

    "golden_index": -1,

    "score": 0,

    "misses": 0,

    "shot_active": False,

    "shot_start_time": None,

    "balloons_popped": [False] * NUM_BALLOONS,

    "result": None,

    "message": "Waiting for sensors..."
}


# ==========================================
# DATABASE RESULT SAVING
# ==========================================

def save_result(result):
    player = game_state["player"]

    if not player:
        return

    with db() as conn:
        conn.execute("""
            INSERT INTO results (
                player_id,
                score,
                misses,
                result,
                played_at
            )
            VALUES (?, ?, ?, ?, ?)
        """, (
            player["id"],
            game_state["score"],
            game_state["misses"],
            result,
            datetime.now().isoformat(timespec="seconds")
        ))


# ==========================================
# FINISH GAME
# ==========================================

def finish_game(result, message):
    if game_state["mode"] == "RESULT":
        return

    game_state["mode"] = "RESULT"
    game_state["shot_active"] = False
    game_state["shot_start_time"] = None
    game_state["result"] = result
    game_state["message"] = message

    save_result(result)


# ==========================================
# SHOT TIMER
# ==========================================

def expire_shot():
    if not game_state["shot_active"]:
        return

    started = game_state["shot_start_time"]

    if started is None:
        return

    elapsed = datetime.now().timestamp() - started

    if elapsed >= SHOT_TIME:
        game_state["shot_active"] = False
        game_state["shot_start_time"] = None
        game_state["misses"] += 1

        if game_state["misses"] >= MAX_MISSES:
            finish_game(
                "LOSE",
                "You reached 2 misses!"
            )
        else:
            game_state["message"] = "Time's up! MISS!"


# ==========================================
# RESET GAME STATE
# ==========================================

def reset_game_state():
    game_state["mode"] = "SETUP"
    game_state["player"] = None
    game_state["golden_index"] = -1
    game_state["score"] = 0
    game_state["misses"] = 0
    game_state["shot_active"] = False
    game_state["shot_start_time"] = None
    game_state["balloons_popped"] = [False] * NUM_BALLOONS
    game_state["result"] = None

    if game_state["demo_mode"]:
        game_state["sensors"] = [True] * NUM_BALLOONS
        game_state["sensor_readings"] = DEMO_READINGS.copy()
        game_state["message"] = "Demo sensors are READY!"
    else:
        game_state["sensors"] = [False] * NUM_BALLOONS
        game_state["sensor_readings"] = [4095] * NUM_BALLOONS
        game_state["message"] = "Waiting for real sensors..."


# ==========================================
# HOME PAGE
# ==========================================

@app.route("/")
def index():
    with db() as conn:
        results = conn.execute("""
            SELECT
                results.*,
                players.name
            FROM results
            JOIN players
                ON players.id = results.player_id
            ORDER BY
                results.score DESC,
                results.misses ASC,
                results.played_at DESC
        """).fetchall()

    return render_template(
        "index.html",
        results=results
    )


# ==========================================
# DEMO MODE / HARDWARE MODE
# ==========================================

@app.route("/api/demo-mode", methods=["POST"])
def set_demo_mode():
    data = request.get_json(silent=True) or {}

    enabled = bool(data.get("enabled", False))

    if game_state["mode"] != "SETUP":
        return jsonify({
            "success": False,
            "message": "Return to setup before changing modes."
        }), 400

    game_state["demo_mode"] = enabled

    if enabled:
        game_state["sensors"] = [True] * NUM_BALLOONS
        game_state["sensor_readings"] = DEMO_READINGS.copy()
        game_state["message"] = "Demo sensors are READY!"
    else:
        game_state["sensors"] = [False] * NUM_BALLOONS
        game_state["sensor_readings"] = [4095] * NUM_BALLOONS
        game_state["message"] = "Waiting for real ESP32 sensors..."

    return jsonify({
        "success": True,
        "demo_mode": enabled,
        "message": game_state["message"]
    })


# ==========================================
# CURRENT STATE
# ==========================================

@app.route("/api/state")
def get_state():
    expire_shot()
    return jsonify(game_state)


# ==========================================
# SENSOR DATA FROM ESP32
# ==========================================

@app.route("/api/sensors", methods=["POST"])
def sensor_update():
    if game_state["demo_mode"]:
        return jsonify({
            "success": False,
            "message": "Hardware readings are disabled in Demo Mode."
        }), 403

    data = request.get_json(silent=True)

    if not data:
        return jsonify({
            "success": False,
            "message": "Invalid JSON."
        }), 400

    readings = data.get("readings", [])
    ready = data.get("ready", [])

    if (
        not isinstance(readings, list)
        or not isinstance(ready, list)
        or len(readings) != NUM_BALLOONS
        or len(ready) != NUM_BALLOONS
    ):
        return jsonify({
            "success": False,
            "message": "Four sensor values are required."
        }), 400

    game_state["sensor_readings"] = readings
    game_state["sensors"] = [bool(value) for value in ready]

    if game_state["mode"] == "SETUP":
        if all(game_state["sensors"]):
            game_state["message"] = "All sensors READY!"
        else:
            game_state["message"] = "Waiting for all sensors..."

    return jsonify({
        "success": True
    })


# ==========================================
# PLAYER REGISTRATION
# CODE NAME ONLY
# ==========================================

@app.route("/api/register", methods=["POST"])
def register():
    data = request.get_json(silent=True)

    if not data:
        return jsonify({
            "success": False,
            "message": "Invalid request."
        }), 400

    name = str(data.get("name", "")).strip()

    if not name:
        return jsonify({
            "success": False,
            "message": "Code Name is required."
        }), 400

    if len(name) > 30:
        return jsonify({
            "success": False,
            "message": "Code Name must be 30 characters or less."
        }), 400

    if game_state["mode"] != "SETUP":
        return jsonify({
            "success": False,
            "message": "System is not in setup mode."
        }), 400

    if not all(game_state["sensors"]):
        return jsonify({
            "success": False,
            "message": "All sensors must be READY first."
        }), 400

    # Internal compatibility value for the existing database.
    # This is not displayed to the player.

    legacy_value = (
        "CODE-" +
        datetime.now().strftime("%Y%m%d%H%M%S%f")
    )

    try:
        with db() as conn:
            cursor = conn.execute("""
                INSERT INTO players (
                    name,
                    student_number,
                    created_at
                )
                VALUES (?, ?, ?)
            """, (
                name,
                legacy_value,
                datetime.now().isoformat(timespec="seconds")
            ))

            player_id = cursor.lastrowid

        game_state["player"] = {
            "id": player_id,
            "name": name
        }

        return jsonify({
            "success": True,
            "message": "Registration successful!",
            "player": game_state["player"]
        })

    except sqlite3.IntegrityError:
        return jsonify({
            "success": False,
            "message": "Unable to register player."
        }), 409


# ==========================================
# START GAME
# ==========================================

@app.route("/api/start_game", methods=["POST"])
def start_game():
    if game_state["mode"] != "SETUP":
        return jsonify({
            "success": False,
            "message": "Game is not in setup mode."
        }), 400

    if not all(game_state["sensors"]):
        return jsonify({
            "success": False,
            "message": "All sensors must be READY."
        }), 400

    if not game_state["player"]:
        return jsonify({
            "success": False,
            "message": "Player has not registered."
        }), 400

    game_state["mode"] = "PLAYING"
    game_state["golden_index"] = random.randint(
        0,
        NUM_BALLOONS - 1
    )
    game_state["score"] = 0
    game_state["misses"] = 0
    game_state["shot_active"] = False
    game_state["shot_start_time"] = None
    game_state["balloons_popped"] = [False] * NUM_BALLOONS
    game_state["result"] = None
    game_state["message"] = "Game started! Press SHOOT."

    return jsonify({
        "success": True,
        "message": "Game started!"
    })


# ==========================================
# SHOOT BUTTON
# ==========================================

@app.route("/api/shoot", methods=["POST"])
def shoot():
    expire_shot()

    if game_state["mode"] != "PLAYING":
        return jsonify({
            "success": False,
            "message": "Game is not active."
        }), 400

    if game_state["shot_active"]:
        return jsonify({
            "success": False,
            "message": "Shot already active."
        }), 400

    game_state["shot_active"] = True
    game_state["shot_start_time"] = datetime.now().timestamp()
    game_state["message"] = "Shoot! You have 10 seconds."

    return jsonify({
        "success": True,
        "shot_time": SHOT_TIME
    })


# ==========================================
# POP BALLOON
# ==========================================

@app.route("/api/pop", methods=["POST"])
def pop():
    expire_shot()

    data = request.get_json(silent=True)

    if not data:
        return jsonify({
            "success": False,
            "message": "Invalid request."
        }), 400

    try:
        index = int(data.get("index", -1))
    except (ValueError, TypeError):
        return jsonify({
            "success": False,
            "message": "Invalid balloon index."
        }), 400

    if index < 0 or index >= NUM_BALLOONS:
        return jsonify({
            "success": False,
            "message": "Invalid balloon."
        }), 400

    if game_state["mode"] != "PLAYING":
        return jsonify({
            "success": False,
            "message": "Game is not active."
        }), 400

    if not game_state["shot_active"]:
        return jsonify({
            "success": False,
            "message": "Press SHOOT before selecting a balloon."
        }), 400

    if game_state["balloons_popped"][index]:
        return jsonify({
            "success": False,
            "message": "Balloon already popped."
        }), 400

    # Mark balloon as popped.
    game_state["balloons_popped"][index] = True

    # Check Golden Balloon.
    if index == game_state["golden_index"]:
        finish_game(
            "LOSE",
            "You popped the Golden Balloon!"
        )

        return jsonify({
            "success": True,
            "type": "GOLDEN",
            "result": "LOSE"
        })

    # Safe balloon.
    game_state["shot_active"] = False
    game_state["shot_start_time"] = None
    game_state["score"] += 1
    game_state["message"] = "Safe balloon popped! +1"

    if game_state["score"] >= REQUIRED_SCORE:
        finish_game(
            "WIN",
            "Congratulations! You popped 3 safe balloons!"
        )

    return jsonify({
        "success": True,
        "type": "SAFE",
        "score": game_state["score"],
        "result": game_state["result"]
    })


# ==========================================
# MISS
# ==========================================

@app.route("/api/miss", methods=["POST"])
def miss():
    expire_shot()

    if game_state["mode"] != "PLAYING":
        return jsonify({
            "success": False,
            "message": "Game is not active."
        }), 400

    if not game_state["shot_active"]:
        return jsonify({
            "success": False,
            "message": "No active shot."
        }), 400

    game_state["shot_active"] = False
    game_state["shot_start_time"] = None
    game_state["misses"] += 1

    if game_state["misses"] >= MAX_MISSES:
        finish_game(
            "LOSE",
            "You reached 2 misses!"
        )
    else:
        game_state["message"] = "Miss!"

    return jsonify({
        "success": True,
        "misses": game_state["misses"],
        "result": game_state["result"]
    })


# ==========================================
# RESET
# ==========================================

@app.route("/api/reset", methods=["POST"])
def reset():
    reset_game_state()

    return jsonify({
        "success": True,
        "message": "Game reset."
    })


# ==========================================
# LEADERBOARD
# ==========================================

@app.route("/api/results")
def get_results():
    with db() as conn:
        results = conn.execute("""
            SELECT
                results.id,
                results.score,
                results.misses,
                results.result,
                results.played_at,
                players.name
            FROM results
            JOIN players
                ON players.id = results.player_id
            ORDER BY
                results.score DESC,
                results.misses ASC,
                results.played_at DESC
        """).fetchall()

    return jsonify([
        dict(row) for row in results
    ])


# ==========================================
# RUN SERVER
# ==========================================

if __name__ == "__main__":
    init_db()

    print("=" * 45)
    print("SAVE THE GOLDEN BALLOON")
    print("Flask Server Running!")
    print("Demo Mode and Hardware Mode Available")
    print("Open: http://127.0.0.1:5000")
    print("=" * 45)

    app.run(
        host="0.0.0.0",
        port=5000,
        debug=True,
        use_reloader=False
    )
