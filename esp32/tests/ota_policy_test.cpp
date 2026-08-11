#include "../OtaPolicy.h"

#include <assert.h>

int main() {
  assert(OtaPolicy::secureEquals(
      "abcdef0123456789",
      "ABCDEF0123456789"));
  assert(!OtaPolicy::secureEquals("abcdef", "abcdee"));
  assert(OtaPolicy::validImageSize(100, 100, 200, 150));
  assert(!OtaPolicy::validImageSize(100, 99, 200, 150));
  assert(!OtaPolicy::validImageSize(201, 201, 200, 300));
  assert(OtaPolicy::compareSemver("2.1.0", "2.0.9") > 0);
  assert(OtaPolicy::compareSemver("2.1.0", "2.1.0") == 0);
  assert(OtaPolicy::compareSemver("1.9.9", "2.0.0") < 0);
  assert(OtaPolicy::compareSemver("2.1.0", "2.1.0-beta.2") > 0);
  assert(OtaPolicy::compareSemver("2.1.0-beta.10", "2.1.0-beta.2") > 0);
  assert(OtaPolicy::validSemver("2.1.0"));
  assert(OtaPolicy::validSemver("2.1.0-beta.1"));
  assert(!OtaPolicy::validSemver("2.1"));
  assert(!OtaPolicy::validSemver("2.1.0junk"));
  assert(!OtaPolicy::validSemver("02.1.0"));
  assert(OtaPolicy::validSha256(
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"));
  assert(!OtaPolicy::validSha256("not-a-checksum"));
  return 0;
}
