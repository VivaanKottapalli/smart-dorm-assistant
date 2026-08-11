#pragma once

#include <HTTPClient.h>
#include <NetworkClientSecure.h>
#include <WiFiClient.h>

namespace HttpTransport {

bool isPrivateHttpUrl(const String& url);
bool begin(HTTPClient& http, WiFiClient& plain,
           NetworkClientSecure& secure, const String& url,
           uint32_t timeoutMs, const char* rootCa,
           bool allowPrivateHttp);

}  // namespace HttpTransport
