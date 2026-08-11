#include "HttpTransport.h"

#include "ProvisioningPolicy.h"

namespace HttpTransport {

bool isPrivateHttpUrl(const String& url) {
  return ProvisioningPolicy::isPrivateHttpUrl(url.c_str());
}

bool begin(HTTPClient& http, WiFiClient& plain,
           NetworkClientSecure& secure, const String& url,
           uint32_t timeoutMs, const char* rootCa,
           bool allowPrivateHttp) {
  http.setConnectTimeout(timeoutMs);
  http.setTimeout(timeoutMs);
  http.setFollowRedirects(HTTPC_DISABLE_FOLLOW_REDIRECTS);
  if (url.startsWith("https://")) {
    if (rootCa == nullptr || rootCa[0] == '\0') return false;
    secure.setCACert(rootCa);
    secure.setHandshakeTimeout((timeoutMs + 999UL) / 1000UL);
    return http.begin(secure, url);
  }
  if (!allowPrivateHttp || !isPrivateHttpUrl(url)) return false;
  return http.begin(plain, url);
}

}  // namespace HttpTransport
