#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>


// ==========================================
// WIFI CONFIGURATION
// ==========================================

const char* WIFI_SSID = "ren";

const char* WIFI_PASSWORD = "phantom1";


// ==========================================
// FLASK SERVER
// ==========================================

const char* SERVER =
    "http://10.214.210.162:5000";


// ==========================================
// PIN CONFIGURATION
// ==========================================

const int LDR_PINS[4] = {
    34,
    35,
    32,
    33
};

const int GAME_CONTROL_PIN = 27;

const int SHOOT_BUTTON_PIN = 26;

const int BUZZER_PIN = 23;


// ==========================================
// SENSOR CONFIGURATION
// ==========================================

const int LIGHT_THRESHOLD = 1000;


// ==========================================
// GAME CONFIGURATION
// ==========================================

// CHANGED: 5000 milliseconds -> 10000 milliseconds

const unsigned long SHOT_TIME = 10000;

const unsigned long SENSOR_INTERVAL = 300;

const unsigned long STATE_INTERVAL = 500;

const unsigned long DEBOUNCE_TIME = 250;


// ==========================================
// VARIABLES
// ==========================================

int sensorReadings[4];

bool sensorReady[4];

bool previousSensorReady[4];

bool gameMode = false;

bool shotActive = false;

int goldenIndex = -1;

unsigned long shotStartTime = 0;

unsigned long lastSensorUpdate = 0;

unsigned long lastStateUpdate = 0;

unsigned long lastShootButtonTime = 0;

unsigned long lastControlButtonTime = 0;


// ==========================================
// WIFI CONNECTION
// ==========================================

void connectWiFi() {

    Serial.println();

    Serial.print("Connecting to WiFi: ");

    Serial.println(WIFI_SSID);

    WiFi.begin(
        WIFI_SSID,
        WIFI_PASSWORD
    );

    while (WiFi.status() != WL_CONNECTED) {

        delay(500);

        Serial.print(".");
    }

    Serial.println();

    Serial.println("WiFi Connected!");

    Serial.print("ESP32 IP Address: ");

    Serial.println(WiFi.localIP());
}


// ==========================================
// POST REQUEST
// ==========================================

String postRequest(
    String endpoint,
    String payload
) {

    if (WiFi.status() != WL_CONNECTED) {

        connectWiFi();
    }

    HTTPClient http;

    String url =
        String(SERVER) + endpoint;

    http.begin(url);

    http.addHeader(
        "Content-Type",
        "application/json"
    );

    int httpCode =
        http.POST(payload);

    String response = "";

    if (httpCode > 0) {

        response =
            http.getString();

        Serial.print("HTTP POST: ");

        Serial.println(endpoint);

        Serial.print("HTTP Code: ");

        Serial.println(httpCode);

    } else {

        Serial.print("HTTP Error: ");

        Serial.println(
            http.errorToString(httpCode)
        );
    }

    http.end();

    return response;
}


// ==========================================
// GET REQUEST
// ==========================================

String getRequest(
    String endpoint
) {

    if (WiFi.status() != WL_CONNECTED) {

        connectWiFi();
    }

    HTTPClient http;

    String url =
        String(SERVER) + endpoint;

    http.begin(url);

    int httpCode =
        http.GET();

    String response = "";

    if (httpCode > 0) {

        response =
            http.getString();

    } else {

        Serial.println("GET Request Failed");
    }

    http.end();

    return response;
}


// ==========================================
// READ LDR SENSORS
// ==========================================

void readSensors() {

    for (int i = 0; i < 4; i++) {

        sensorReadings[i] =
            analogRead(LDR_PINS[i]);

        // Balloon blocking light = READY

        sensorReady[i] =
            sensorReadings[i] > LIGHT_THRESHOLD;

        Serial.print("LDR ");

        Serial.print(i + 1);

        Serial.print(": ");

        Serial.print(sensorReadings[i]);

        Serial.print(" | READY: ");

        if (sensorReady[i]) {

            Serial.println("YES");

        } else {

            Serial.println("NO");
        }
    }
}


// ==========================================
// SEND SENSOR DATA
// ==========================================

void sendSensorData() {

    StaticJsonDocument<300> doc;

    JsonArray readings =
        doc.createNestedArray("readings");

    JsonArray ready =
        doc.createNestedArray("ready");

    for (int i = 0; i < 4; i++) {

        readings.add(
            sensorReadings[i]
        );

        ready.add(
            sensorReady[i]
        );
    }

    String payload;

    serializeJson(
        doc,
        payload
    );

    postRequest(
        "/api/sensors",
        payload
    );
}


// ==========================================
// GET GAME STATE
// ==========================================

void getGameState() {

    String response =
        getRequest("/api/state");

    if (response.length() == 0) {

        return;
    }

    StaticJsonDocument<1000> doc;

    DeserializationError error =
        deserializeJson(
            doc,
            response
        );

    if (error) {

        Serial.println(
            "JSON Parsing Error"
        );

        return;
    }

    String mode =
        doc["mode"].as<String>();

    gameMode =
        mode == "PLAYING";

    goldenIndex =
        doc["golden_index"];

    shotActive =
        doc["shot_active"];

    Serial.print("MODE: ");

    Serial.println(mode);

    Serial.print("GOLDEN INDEX: ");

    Serial.println(goldenIndex);

    Serial.print("SHOT ACTIVE: ");

    Serial.println(
        shotActive ? "YES" : "NO"
    );
}


// ==========================================
// SHOOT BUTTON
// ==========================================

void handleShootButton() {

    bool pressed =
        digitalRead(SHOOT_BUTTON_PIN) == LOW;

    if (!pressed) {

        return;
    }

    if (
        millis() - lastShootButtonTime
        < DEBOUNCE_TIME
    ) {

        return;
    }

    lastShootButtonTime =
        millis();

    if (!gameMode) {

        Serial.println(
            "Game is not active."
        );

        return;
    }

    if (shotActive) {

        Serial.println(
            "Shot already active."
        );

        return;
    }

    Serial.println("SHOOT!");

    tone(
        BUZZER_PIN,
        1000,
        100
    );

    String response =
        postRequest(
            "/api/shoot",
            "{}"
        );

    // Only activate local timer if
    // the server accepted the shot.

    StaticJsonDocument<300> doc;

    DeserializationError error =
        deserializeJson(
            doc,
            response
        );

    if (!error && doc["success"] == true) {

        shotActive = true;

        shotStartTime =
            millis();

        // CHANGED: 5 seconds -> 10 seconds

        Serial.println(
            "10 SECOND SHOT STARTED"
        );
    }
}


// ==========================================
// SHOT TIMER
// ==========================================

void handleShotTimer() {

    if (!shotActive) {

        return;
    }

    if (
        millis() - shotStartTime
        >= SHOT_TIME
    ) {

        Serial.println("MISS!");

        shotActive = false;

        postRequest(
            "/api/miss",
            "{}"
        );

        tone(
            BUZZER_PIN,
            300,
            500
        );

        getGameState();
    }
}


// ==========================================
// DETECT BALLOON POP
// ==========================================

void detectBalloonPop() {

    if (!gameMode) {

        return;
    }

    for (int i = 0; i < 4; i++) {

        // Balloon was READY
        // and became NOT READY.

        if (
            previousSensorReady[i]
            &&
            !sensorReady[i]
        ) {

            Serial.print(
                "BALLOON POPPED: "
            );

            Serial.println(i + 1);

            StaticJsonDocument<100> doc;

            doc["index"] = i;

            String payload;

            serializeJson(
                doc,
                payload
            );

            String response =
                postRequest(
                    "/api/pop",
                    payload
                );

            Serial.println(response);

            tone(
                BUZZER_PIN,
                1500,
                200
            );

            delay(50);

            // Update state immediately
            // after a balloon pop.

            getGameState();
        }

        previousSensorReady[i] =
            sensorReady[i];
    }
}


// ==========================================
// GAME CONTROL BUTTON
// ==========================================

void handleGameControlButton() {

    bool pressed =
        digitalRead(GAME_CONTROL_PIN)
        == LOW;

    if (!pressed) {

        return;
    }

    if (
        millis() - lastControlButtonTime
        < DEBOUNCE_TIME
    ) {

        return;
    }

    lastControlButtonTime =
        millis();

    Serial.println(
        "GAME CONTROL BUTTON PRESSED"
    );

    postRequest(
        "/api/reset",
        "{}"
    );

    gameMode = false;

    shotActive = false;

    goldenIndex = -1;

    tone(
        BUZZER_PIN,
        800,
        200
    );

    Serial.println(
        "RETURNED TO SETUP MODE"
    );
}


// ==========================================
// SETUP
// ==========================================

void setup() {

    Serial.begin(115200);

    // LDR INPUTS

    for (int i = 0; i < 4; i++) {

        pinMode(
            LDR_PINS[i],
            INPUT
        );
    }

    // BUTTONS

    pinMode(
        GAME_CONTROL_PIN,
        INPUT_PULLUP
    );

    pinMode(
        SHOOT_BUTTON_PIN,
        INPUT_PULLUP
    );

    // BUZZER

    pinMode(
        BUZZER_PIN,
        OUTPUT
    );

    // WIFI

    connectWiFi();

    Serial.println();

    Serial.println(
        "SAVE THE GOLDEN BALLOON"
    );

    Serial.println(
        "ESP32 READY"
    );

    readSensors();

    for (int i = 0; i < 4; i++) {

        previousSensorReady[i] =
            sensorReady[i];
    }
}


// ==========================================
// LOOP
// ==========================================

void loop() {

    // SENSOR READING

    if (
        millis() - lastSensorUpdate
        >= SENSOR_INTERVAL
    ) {

        lastSensorUpdate =
            millis();

        readSensors();

        sendSensorData();

        detectBalloonPop();
    }

    // SERVER STATE

    if (
        millis() - lastStateUpdate
        >= STATE_INTERVAL
    ) {

        lastStateUpdate =
            millis();

        getGameState();
    }

    // SHOOT BUTTON

    handleShootButton();

    // SHOT TIMER

    //handleShotTimer();

    // GAME CONTROL BUTTON

    handleGameControlButton();

    delay(10);
}