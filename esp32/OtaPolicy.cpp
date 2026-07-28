#include "OtaPolicy.h"

#include <ctype.h>
#include <stdlib.h>
#include <string.h>

namespace OtaPolicy {

bool secureEquals(const char* expected, const char* actual) {
  if (expected == nullptr || actual == nullptr) return false;
  const size_t leftLength = strlen(expected);
  const size_t rightLength = strlen(actual);
  unsigned difference = static_cast<unsigned>(leftLength ^ rightLength);
  const size_t length = leftLength > rightLength ? leftLength : rightLength;
  for (size_t i = 0; i < length; ++i) {
    const unsigned char left =
        i < leftLength ? static_cast<unsigned char>(tolower(expected[i])) : 0;
    const unsigned char right =
        i < rightLength ? static_cast<unsigned char>(tolower(actual[i])) : 0;
    difference |= left ^ right;
  }
  return difference == 0;
}

bool validImageSize(uint32_t expected, uint32_t contentLength,
                    uint32_t maximum, uint32_t freeSketchSpace) {
  return expected > 0 && expected <= maximum && contentLength == expected &&
         expected <= freeSketchSpace;
}

int compareSemver(const char* left, const char* right) {
  if (left == nullptr || right == nullptr) return 0;
  const char* leftCursor = left;
  const char* rightCursor = right;
  for (uint8_t part = 0; part < 3; ++part) {
    char* leftEnd = nullptr;
    char* rightEnd = nullptr;
    const unsigned long leftValue = strtoul(leftCursor, &leftEnd, 10);
    const unsigned long rightValue = strtoul(rightCursor, &rightEnd, 10);
    if (leftEnd == leftCursor || rightEnd == rightCursor) return 0;
    if (leftValue < rightValue) return -1;
    if (leftValue > rightValue) return 1;
    if (part < 2) {
      if (*leftEnd != '.' || *rightEnd != '.') return 0;
      leftCursor = leftEnd + 1;
      rightCursor = rightEnd + 1;
    }
  }
  return 0;
}

}  // namespace OtaPolicy
