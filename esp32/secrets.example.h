#pragma once

// Copy this file to secrets.h for local builds. secrets.h is ignored by Git.
//
// New monitors do not need per-user Wi-Fi credentials or device API keys in
// firmware. Leave these three values empty so the captive portal starts on
// first boot. The browser-created one-time setup code lets the ESP32 obtain
// and store its own permanent credential without exposing that key to a user.
const char* ssid = "";
const char* password = "";
const char* deviceApiKey = "";

// This is deployment configuration, not a user or device secret. A production
// image should compile the HTTPS Smart Dorm API origin and its root CA once.
// Local developers may replace the private address for their workstation.
const char* serverUrl = "http://YOUR_COMPUTER_LAN_IP:8010/api/device/readings";
