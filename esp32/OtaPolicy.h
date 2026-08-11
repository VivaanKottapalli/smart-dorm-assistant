#pragma once

#include <stddef.h>
#include <stdint.h>

namespace OtaPolicy {

bool secureEquals(const char* expected, const char* actual);
bool validImageSize(uint32_t expected, uint32_t contentLength,
                    uint32_t maximum, uint32_t freeSketchSpace);
bool validSemver(const char* value);
bool validSha256(const char* value);
int compareSemver(const char* left, const char* right);

}  // namespace OtaPolicy
