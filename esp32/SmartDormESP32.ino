#include <WiFi.h>
#include <HTTPClient.h>
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <DHT.h>
#include "secrets.h"

#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64
#define OLED_RESET -1

#define DHTPIN 4
#define DHTTYPE DHT11

Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, OLED_RESET);
DHT dht(DHTPIN, DHTTYPE);

const char* firmwareVersion = "1.2.0";
const unsigned long submissionIntervalMs = 5000;
const unsigned long requestTimeoutMs = 5000;
const int maxSubmitAttempts = 3;

void showMessage(const String& line1, const String& line2 = "") {
  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);

  display.setTextSize(1);
  display.setCursor(0, 0);
  display.println("Smart Dorm");

  display.setCursor(0, 22);
  display.println(line1);

  if (line2.length() > 0) {
    display.setCursor(0, 40);
    display.println(line2);
  }

  display.display();
}

void setup() {
  Serial.begin(115200);
  delay(1000);

  Wire.begin(21, 22);
  dht.begin();

  if (!display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {
    Serial.println("OLED FAILED");
    while (true) {
      delay(1000);
    }
  }

  Serial.println("OLED FOUND");

  showMessage("Connecting WiFi...");

  WiFi.begin(ssid, password);

  int attempts = 0;

  while (WiFi.status() != WL_CONNECTED && attempts < 30) {
    delay(500);
    Serial.print(".");
    attempts++;
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.println();
    Serial.println("WiFi connected");
    Serial.println(WiFi.localIP());

    showMessage("WiFi Connected", WiFi.localIP().toString());
    delay(1500);
  } else {
    Serial.println();
    Serial.println("WiFi connection failed");

    showMessage("WiFi Failed", "Check credentials");
    delay(2500);
  }
}

void loop() {
  float humidity = dht.readHumidity();
  float temperatureF = dht.readTemperature(true);

  if (isnan(humidity) || isnan(temperatureF)) {
    Serial.println("DHT11 read failed");
    showMessage("Sensor Error", "Check DHT11");
    delay(2000);
    return;
  }

  Serial.print("Temperature: ");
  Serial.print(temperatureF);
  Serial.print(" F | Humidity: ");
  Serial.print(humidity);
  Serial.println(" %");

  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);


  display.setTextSize(2);
  display.setCursor(0, 17);
  display.print(temperatureF, 1);
  display.println(" F");

  display.setCursor(0, 43);
  display.print(humidity, 0);
  display.println("% Hum");

  display.display();

  if (WiFi.status() == WL_CONNECTED) {
    // Light and noise remain explicit placeholders until physical sensors are added.
    const float simulatedLight = 0;
    const float simulatedNoise = 0;
    const String json =
      "{\"temperature\":" + String(temperatureF, 2) +
      ",\"humidity\":" + String(humidity, 2) +
      ",\"light\":" + String(simulatedLight, 0) +
      ",\"noise\":" + String(simulatedNoise, 0) +
      ",\"wifi_rssi\":" + String(WiFi.RSSI()) +
      ",\"uptime_seconds\":" + String(millis() / 1000UL) +
      ",\"firmware_version\":\"" + String(firmwareVersion) + "\"}";

    int responseCode = -1;
    for (int attempt = 0; attempt < maxSubmitAttempts; attempt++) {
      HTTPClient http;
      http.setTimeout(requestTimeoutMs);
      http.begin(serverUrl);
      http.addHeader("Content-Type", "application/json");
      http.addHeader("X-Device-API-Key", deviceApiKey);
      responseCode = http.POST(json);
      http.end();

      if (responseCode >= 200 && responseCode < 300) {
        break;
      }

      if (attempt < maxSubmitAttempts - 1) {
        const unsigned long backoffMs = 1000UL << attempt;
        delay(backoffMs);
      }
    }

    Serial.print("HTTP Response: ");
    Serial.println(responseCode);
  } else {
    Serial.println("WiFi disconnected. Reconnecting...");
    WiFi.reconnect();
  }

  delay(submissionIntervalMs);
}
