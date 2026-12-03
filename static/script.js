
// ==========================================
// SAVE THE GOLDEN BALLOON
// DEMO MODE + HARDWARE MODE
// ==========================================


// ==========================================
// ARCADE SOUND SYSTEM
// ==========================================

let audioContext = null;

function initAudio() {
    if (!audioContext) {
        audioContext = new (
            window.AudioContext ||
            window.webkitAudioContext
        )();
    }

    if (audioContext.state === "suspended") {
        audioContext.resume();
    }
}

function playTone(
    frequency,
    duration,
    type = "square",
    volume = 0.1,
    delay = 0
) {
    initAudio();

    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();

    oscillator.type = type;
    oscillator.frequency.value = frequency;

    gain.gain.setValueAtTime(
        volume,
        audioContext.currentTime + delay
    );

    gain.gain.exponentialRampToValueAtTime(
        0.001,
        audioContext.currentTime + delay + duration
    );

    oscillator.connect(gain);
    gain.connect(audioContext.destination);

    oscillator.start(audioContext.currentTime + delay);
    oscillator.stop(
        audioContext.currentTime + delay + duration
    );
}


// ==========================================
// SOUND EFFECTS
// ==========================================

function soundGameStart() {
    playTone(440, 0.15, "square", 0.08, 0);
    playTone(660, 0.15, "square", 0.08, 0.15);
    playTone(880, 0.30, "square", 0.08, 0.30);
}

function soundShoot() {
    playTone(900, 0.08, "sawtooth", 0.08);
    playTone(500, 0.10, "sawtooth", 0.05, 0.05);
}

function soundPop() {
    playTone(700, 0.08, "square", 0.10);
    playTone(1000, 0.12, "square", 0.08, 0.05);
    playTone(1300, 0.10, "square", 0.05, 0.10);
}

function soundMiss() {
    playTone(300, 0.15, "sawtooth", 0.08);
    playTone(200, 0.20, "sawtooth", 0.08, 0.15);
}

function soundGoldenBalloon() {
    playTone(700, 0.20, "sawtooth", 0.10);
    playTone(500, 0.20, "sawtooth", 0.10, 0.20);
    playTone(300, 0.40, "sawtooth", 0.10, 0.40);
}

function soundWin() {
    playTone(523, 0.15, "square", 0.08, 0);
    playTone(659, 0.15, "square", 0.08, 0.15);
    playTone(784, 0.15, "square", 0.08, 0.30);
    playTone(1046, 0.40, "square", 0.08, 0.45);
}

function soundGameOver() {
    playTone(400, 0.25, "sawtooth", 0.08, 0);
    playTone(300, 0.25, "sawtooth", 0.08, 0.25);
    playTone(200, 0.50, "sawtooth", 0.08, 0.50);
}


// ==========================================
// ANIMATIONS
// ==========================================

function triggerScreenShake() {
    const screen = document.getElementById("gameScreen");

    if (!screen) return;

    screen.classList.remove("shake");
    void screen.offsetWidth;
    screen.classList.add("shake");

    setTimeout(() => {
        screen.classList.remove("shake");
    }, 500);
}

function triggerBalloonPop(index) {
    const balloon = document.getElementById(`balloon${index}`);

    if (!balloon) return;

    balloon.classList.remove("pop-animation");
    void balloon.offsetWidth;
    balloon.classList.add("pop-animation");

    setTimeout(() => {
        balloon.classList.remove("pop-animation");
    }, 500);
}

function triggerResultAnimation() {
    const screen = document.getElementById("resultScreen");

    if (!screen) return;

    screen.classList.remove("result-animation");
    void screen.offsetWidth;
    screen.classList.add("result-animation");

    setTimeout(() => {
        screen.classList.remove("result-animation");
    }, 1000);
}


// ==========================================
// GLOBAL VARIABLES
// ==========================================

let currentPlayer = null;
let lastMode = "";
let lastShotActive = false;
let timerInterval = null;
let timerValue = 10;

let previousScore = 0;
let previousMisses = 0;
let previousBalloons = [];
let previousResult = "";


// ==========================================
// SCREEN MANAGEMENT
// ==========================================

function showScreen(id) {
    document.querySelectorAll(".screen").forEach(screen => {
        screen.classList.remove("active");
    });

    const target = document.getElementById(id);

    if (target) {
        target.classList.add("active");
    }
}


// ==========================================
// API HELPER
// ==========================================

async function api(url, method = "GET", data = null) {
    const options = {
        method: method,
        headers: {
            "Content-Type": "application/json"
        }
    };

    if (data !== null) {
        options.body = JSON.stringify(data);
    }

    const response = await fetch(url, options);

    const result = await response.json();

    if (!response.ok && result.success === undefined) {
        throw new Error(result.message || "Request failed.");
    }

    return result;
}


// ==========================================
// DEMO MODE / HARDWARE MODE
// ==========================================

async function setDemoMode(enabled) {
    try {
        const data = await api(
            "/api/demo-mode",
            "POST",
            { enabled: enabled }
        );

        if (!data.success) {
            alert(data.message);
            return;
        }

        const message = document.getElementById("modeMessage");

        if (message) {
            message.textContent = enabled
                ? "🎮 Demo Mode Enabled. Simulated sensors are READY."
                : "🔌 Hardware Mode Enabled. Waiting for ESP32.";
        }

        await updateDashboard();

    } catch (error) {
        console.error("Mode error:", error);
        alert(error.message || "Unable to change system mode.");
    }
}


// ==========================================
// SHOOT BUTTON
// ==========================================

async function shoot() {
    const button = document.getElementById("shootButton");

    if (!button || button.disabled) return;

    button.disabled = true;
    button.textContent = "🎯 SHOOTING...";

    try {
        const data = await api("/api/shoot", "POST");

        if (!data.success) {
            document.getElementById("gameMessage").textContent =
                data.message || "Unable to shoot.";

            await updateDashboard();
            return;
        }

        soundShoot();

        document.getElementById("gameMessage").textContent =
            "🎯 Shoot! You have 10 seconds!";

        await updateDashboard();

    } catch (error) {
        console.error("Shoot error:", error);

        document.getElementById("gameMessage").textContent =
            "Unable to start shot.";

        await updateDashboard();
    }
}


// ==========================================
// DEMO BALLOON CLICK
// ==========================================

async function demoPop(index) {
    try {
        const state = await api("/api/state");

        // Only allow manual balloon clicking in Demo Mode.
        if (!state.demo_mode) {
            return;
        }

        if (state.mode !== "PLAYING") {
            return;
        }

        if (!state.shot_active) {
            document.getElementById("gameMessage").textContent =
                "Press SHOOT before selecting a balloon.";
            return;
        }

        const data = await api(
            "/api/pop",
            "POST",
            { index: index }
        );

        if (!data.success) {
            document.getElementById("gameMessage").textContent =
                data.message || "Unable to pop balloon.";
        }

        await updateDashboard();

    } catch (error) {
        console.error("Demo pop error:", error);
    }
}


// ==========================================
// DASHBOARD UPDATE
// ==========================================

async function updateDashboard() {
    try {
        const state = await api("/api/state");

        // --------------------------------------
        // MODE BADGE
        // --------------------------------------

        const modeBadge = document.getElementById("modeBadge");

        if (modeBadge) {
            modeBadge.textContent = state.demo_mode
                ? "DEMO MODE"
                : "HARDWARE MODE";

            modeBadge.className = state.demo_mode
                ? "mode-badge demo-badge"
                : "mode-badge";
        }

        // --------------------------------------
        // MODE MESSAGE
        // --------------------------------------

        const modeMessage = document.getElementById("modeMessage");

        if (modeMessage) {
            modeMessage.textContent = state.demo_mode
                ? "🎮 Demo Mode is active. Sensor readings are simulated."
                : "🔌 Hardware Mode is active. Waiting for ESP32 readings.";
        }

        // --------------------------------------
        // SENSOR STATUS
        // --------------------------------------

        state.sensors.forEach((ready, index) => {
            const card = document.getElementById(`sensor${index}`);
            const status = document.getElementById(`status${index}`);
            const reading = document.getElementById(`reading${index}`);

            if (!card || !status || !reading) return;

            if (ready) {
                card.classList.add("ready");
                status.textContent = state.demo_mode
                    ? "READY (DEMO)"
                    : "READY";
            } else {
                card.classList.remove("ready");
                status.textContent = "NOT READY";
            }

            reading.textContent =
                `Reading: ${state.sensor_readings[index]}`;
        });

        // --------------------------------------
        // SETUP MESSAGE
        // --------------------------------------

        const allReady = state.sensors.every(Boolean);

        const continueButton =
            document.getElementById("continueButton");

        if (continueButton) {
            continueButton.disabled = !allReady;
        }

        const setupMessage =
            document.getElementById("setupMessage");

        if (setupMessage) {
            if (allReady && state.demo_mode) {
                setupMessage.textContent =
                    "🎮 All simulated sensors are READY!";
            } else if (allReady) {
                setupMessage.textContent =
                    "✅ All hardware sensors are READY!";
            } else {
                setupMessage.textContent =
                    "⚠️ Waiting for all sensors...";
            }
        }

        // --------------------------------------
        // MODE CHANGE
        // --------------------------------------

        if (state.mode !== lastMode) {
            lastMode = state.mode;

            if (state.mode === "SETUP") {
                showScreen("setupScreen");
            } else if (state.mode === "PLAYING") {
                showScreen("gameScreen");
            } else if (state.mode === "RESULT") {
                showScreen("resultScreen");
                stopDisplayTimer();
            }
        }

        // --------------------------------------
        // PLAYER
        // --------------------------------------

        if (state.player) {
            currentPlayer = state.player;

            const playerElement =
                document.getElementById("currentPlayer");

            if (playerElement) {
                playerElement.textContent =
                    `Player: ${state.player.name}`;
            }
        }

        // --------------------------------------
        // GAME STATS
        // --------------------------------------

        const scoreElement = document.getElementById("score");
        const missesElement = document.getElementById("misses");
        const gameMessage = document.getElementById("gameMessage");

        if (scoreElement) {
            scoreElement.textContent = state.score;
        }

        if (missesElement) {
            missesElement.textContent =
                `${state.misses} / 2`;
        }

        if (gameMessage) {
            gameMessage.textContent = state.message;
        }

        // --------------------------------------
        // GAME MODE MESSAGE
        // --------------------------------------

        const hardwareMessage =
            document.getElementById("hardwareMessage");

        if (hardwareMessage) {
            hardwareMessage.textContent = state.demo_mode
                ? "Demo Mode: Press SHOOT, then click a balloon."
                : "Hardware Mode: Use your ESP32 shooting setup.";
        }

        // --------------------------------------
        // SHOOT BUTTON
        // --------------------------------------

        const shootButton =
            document.getElementById("shootButton");

        if (shootButton) {
            if (
                state.mode === "PLAYING" &&
                !state.shot_active
            ) {
                shootButton.disabled = false;
                shootButton.textContent = "🎯 SHOOT";
            } else {
                shootButton.disabled = true;
                shootButton.textContent = state.shot_active
                    ? "🎯 SHOT ACTIVE..."
                    : "🎯 SHOOT";
            }
        }

        // --------------------------------------
        // BALLOONS
        // --------------------------------------

        state.balloons_popped.forEach((popped, index) => {
            const balloon =
                document.getElementById(`balloon${index}`);

            if (!balloon) return;

            if (popped && !previousBalloons[index]) {
                triggerBalloonPop(index);

                const message =
                    String(state.message || "").toLowerCase();

                if (message.includes("golden")) {
                    soundGoldenBalloon();
                    triggerScreenShake();
                } else {
                    soundPop();
                }
            }

            if (popped) {
                balloon.textContent = "💥";
                balloon.classList.add("popped");
            } else {
                balloon.textContent = "🎈";
                balloon.classList.remove("popped");
            }
        });

        // --------------------------------------
        // MISS DETECTION
        // --------------------------------------

        if (state.misses > previousMisses) {
            soundMiss();
            triggerScreenShake();
        }

        // --------------------------------------
        // SCORE ANIMATION
        // --------------------------------------

        if (state.score > previousScore && scoreElement) {
            scoreElement.classList.remove("score-animation");
            void scoreElement.offsetWidth;
            scoreElement.classList.add("score-animation");
        }

        // --------------------------------------
        // RESULT SCREEN
        // --------------------------------------

        if (state.mode === "RESULT") {
            const resultTitle =
                document.getElementById("resultTitle");

            const resultMessage =
                document.getElementById("resultMessage");

            const finalScore =
                document.getElementById("finalScore");

            const finalMisses =
                document.getElementById("finalMisses");

            if (resultTitle) {
                resultTitle.textContent =
                    state.result === "WIN"
                        ? "🏆 YOU WIN!"
                        : "💀 YOU LOSE!";
            }

            if (resultMessage) {
                resultMessage.textContent = state.message;
            }

            if (finalScore) {
                finalScore.textContent = state.score;
            }

            if (finalMisses) {
                finalMisses.textContent = state.misses;
            }

            if (state.result && state.result !== previousResult) {
                if (state.result === "WIN") {
                    soundWin();
                } else {
                    soundGameOver();
                }

                triggerResultAnimation();
                triggerScreenShake();
            }
        }

        // --------------------------------------
        // TIMER DISPLAY
        // --------------------------------------

        if (state.shot_active && !lastShotActive) {
            startDisplayTimer();
        }

        if (!state.shot_active && lastShotActive) {
            stopDisplayTimer();
        }

        lastShotActive = state.shot_active;

        // --------------------------------------
        // SAVE PREVIOUS STATE
        // --------------------------------------

        previousScore = state.score;
        previousMisses = state.misses;
        previousBalloons = [...state.balloons_popped];
        previousResult = state.result || "";

    } catch (error) {
        console.error("Dashboard update error:", error);
    }
}


// ==========================================
// DISPLAY TIMER
// ==========================================

function startDisplayTimer() {
    stopDisplayTimer();

    timerValue = 10;

    const timerElement = document.getElementById("timer");

    if (timerElement) {
        timerElement.textContent = timerValue;
    }

    timerInterval = setInterval(() => {
        if (timerValue > 0) {
            timerValue--;
        }

        if (timerElement) {
            timerElement.textContent = timerValue;
        }

        if (timerValue <= 0) {
            stopDisplayTimer();
        }

    }, 1000);
}

function stopDisplayTimer() {
    if (timerInterval) {
        clearInterval(timerInterval);
        timerInterval = null;
    }
}


// ==========================================
// REGISTRATION
// ==========================================

function goToRegistration() {
    showScreen("registrationScreen");
}

document.getElementById("registrationForm")
    .addEventListener("submit", async function(event) {

        event.preventDefault();

        const name =
            document.getElementById("playerName").value.trim();

        if (!name) {
            alert("Please enter your Code Name.");
            return;
        }

        try {
            const data = await api(
                "/api/register",
                "POST",
                { name: name }
            );

            if (!data.success) {
                alert(data.message);
                return;
            }

            currentPlayer = data.player;

            document.getElementById("welcomeName").textContent =
                `Welcome, ${currentPlayer.name}!`;

            showScreen("readyScreen");

        } catch (error) {
            console.error("Registration error:", error);
            alert(error.message || "Registration error.");
        }
    });


// ==========================================
// START GAME
// ==========================================

async function startGame() {
    try {
        const data = await api(
            "/api/start_game",
            "POST"
        );

        if (!data.success) {
            alert(data.message);
            return;
        }

        previousScore = 0;
        previousMisses = 0;
        previousBalloons = [];
        previousResult = "";
        lastShotActive = false;

        timerValue = 10;

        const timerElement =
            document.getElementById("timer");

        if (timerElement) {
            timerElement.textContent = 10;
        }

        soundGameStart();

        await updateDashboard();

        showScreen("gameScreen");

    } catch (error) {
        console.error("Start game error:", error);
        alert(error.message || "Unable to start game.");
    }
}


// ==========================================
// RETURN TO SETUP
// ==========================================

async function returnToSetup() {
    try {
        await api("/api/reset", "POST");

        currentPlayer = null;
        lastMode = "";
        lastShotActive = false;

        previousScore = 0;
        previousMisses = 0;
        previousBalloons = [];
        previousResult = "";

        stopDisplayTimer();

        timerValue = 10;

        const timerElement =
            document.getElementById("timer");

        if (timerElement) {
            timerElement.textContent = 10;
        }

        document.getElementById("registrationForm").reset();

        await updateDashboard();
        await loadLeaderboard();

        showScreen("setupScreen");

    } catch (error) {
        console.error("Reset error:", error);
    }
}


// ==========================================
// LEADERBOARD
// ==========================================

async function loadLeaderboard() {
    try {
        const results = await api("/api/results");

        const tbody =
            document.getElementById("leaderboardBody");

        if (!tbody) return;

        tbody.innerHTML = "";

        results.forEach((result, index) => {
            const row = document.createElement("tr");

            row.innerHTML = `
                <td>${index + 1}</td>
                <td>${escapeHTML(result.name)}</td>
                <td>${Number(result.score)}</td>
                <td>${Number(result.misses)}</td>
                <td>${escapeHTML(result.result)}</td>
            `;

            tbody.appendChild(row);
        });

    } catch (error) {
        console.error("Leaderboard error:", error);
    }
}


// ==========================================
// HTML ESCAPING
// ==========================================

function escapeHTML(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
}


// ==========================================
// INITIALIZATION
// ==========================================

updateDashboard();
loadLeaderboard();

setInterval(updateDashboard, 500);
setInterval(loadLeaderboard, 3000);
