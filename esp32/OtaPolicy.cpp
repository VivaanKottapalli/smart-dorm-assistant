#include "OtaPolicy.h"

#include <ctype.h>
#include <stdlib.h>
#include <string.h>

namespace OtaPolicy {
namespace {
struct ParsedVersion {
  unsigned long parts[3] = {};
  const char* prerelease = nullptr;
};

bool parseNumber(const char*& cursor, unsigned long& output,
                 char expectedTerminator) {
  if (!isdigit(static_cast<unsigned char>(*cursor))) return false;
  if (*cursor == '0' && isdigit(static_cast<unsigned char>(cursor[1]))) {
    return false;
  }
  char* end = nullptr;
  output = strtoul(cursor, &end, 10);
  if (end == cursor || *end != expectedTerminator) return false;
  cursor = expectedTerminator == '\0' ? end : end + 1;
  return true;
}

bool validPrerelease(const char* value) {
  if (value == nullptr || *value == '\0') return false;
  const char* identifier = value;
  bool numeric = true;
  size_t length = 0;
  for (const char* cursor = value;; ++cursor) {
    const char byte = *cursor;
    if (byte == '.' || byte == '\0') {
      if (length == 0 || (numeric && length > 1 && identifier[0] == '0')) {
        return false;
      }
      if (byte == '\0') return true;
      identifier = cursor + 1;
      numeric = true;
      length = 0;
      continue;
    }
    if (!isalnum(static_cast<unsigned char>(byte)) && byte != '-') {
      return false;
    }
    if (!isdigit(static_cast<unsigned char>(byte))) numeric = false;
    ++length;
  }
}

bool parseVersion(const char* value, ParsedVersion& output) {
  if (value == nullptr || *value == '\0') return false;
  const char* cursor = value;
  if (!parseNumber(cursor, output.parts[0], '.')) return false;
  if (!parseNumber(cursor, output.parts[1], '.')) return false;

  if (!isdigit(static_cast<unsigned char>(*cursor))) return false;
  if (*cursor == '0' && isdigit(static_cast<unsigned char>(cursor[1]))) {
    return false;
  }
  char* coreEnd = nullptr;
  output.parts[2] = strtoul(cursor, &coreEnd, 10);
  if (coreEnd == cursor) return false;
  if (*coreEnd == '\0') return true;
  if (*coreEnd != '-' || !validPrerelease(coreEnd + 1)) return false;
  output.prerelease = coreEnd + 1;
  return true;
}

int compareIdentifier(const char* left, size_t leftLength, const char* right,
                      size_t rightLength) {
  bool leftNumeric = true;
  bool rightNumeric = true;
  for (size_t index = 0; index < leftLength; ++index) {
    if (!isdigit(static_cast<unsigned char>(left[index]))) leftNumeric = false;
  }
  for (size_t index = 0; index < rightLength; ++index) {
    if (!isdigit(static_cast<unsigned char>(right[index]))) {
      rightNumeric = false;
    }
  }
  if (leftNumeric != rightNumeric) return leftNumeric ? -1 : 1;
  if (leftNumeric && leftLength != rightLength) {
    return leftLength < rightLength ? -1 : 1;
  }
  const size_t shared = leftLength < rightLength ? leftLength : rightLength;
  const int lexical = strncmp(left, right, shared);
  if (lexical != 0) return lexical < 0 ? -1 : 1;
  if (leftLength == rightLength) return 0;
  return leftLength < rightLength ? -1 : 1;
}

int comparePrerelease(const char* left, const char* right) {
  if (left == nullptr || right == nullptr) {
    if (left == right) return 0;
    return left == nullptr ? 1 : -1;
  }
  const char* leftCursor = left;
  const char* rightCursor = right;
  while (true) {
    const char* leftEnd = strchr(leftCursor, '.');
    const char* rightEnd = strchr(rightCursor, '.');
    const size_t leftLength =
        leftEnd == nullptr ? strlen(leftCursor) : leftEnd - leftCursor;
    const size_t rightLength =
        rightEnd == nullptr ? strlen(rightCursor) : rightEnd - rightCursor;
    const int comparison =
        compareIdentifier(leftCursor, leftLength, rightCursor, rightLength);
    if (comparison != 0) return comparison;
    if (leftEnd == nullptr || rightEnd == nullptr) {
      if (leftEnd == rightEnd) return 0;
      return leftEnd == nullptr ? -1 : 1;
    }
    leftCursor = leftEnd + 1;
    rightCursor = rightEnd + 1;
  }
}
}  // namespace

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

bool validSemver(const char* value) {
  ParsedVersion parsed;
  return parseVersion(value, parsed);
}

bool validSha256(const char* value) {
  if (value == nullptr || strlen(value) != 64) return false;
  for (size_t index = 0; index < 64; ++index) {
    if (!isxdigit(static_cast<unsigned char>(value[index]))) return false;
  }
  return true;
}

int compareSemver(const char* left, const char* right) {
  ParsedVersion parsedLeft;
  ParsedVersion parsedRight;
  if (!parseVersion(left, parsedLeft) || !parseVersion(right, parsedRight)) {
    return 0;
  }
  for (uint8_t part = 0; part < 3; ++part) {
    if (parsedLeft.parts[part] < parsedRight.parts[part]) return -1;
    if (parsedLeft.parts[part] > parsedRight.parts[part]) return 1;
  }
  return comparePrerelease(parsedLeft.prerelease, parsedRight.prerelease);
}

}  // namespace OtaPolicy
