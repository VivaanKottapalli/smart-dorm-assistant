#pragma once

#include <Arduino.h>
#include <Preferences.h>

#include "DeviceState.h"

class OtaManager {
 public:
  bool begin();
  void tick(const DeviceSnapshot& snapshot);
  bool inProgress() const { return inProgress_; }

 private:
  struct PendingUpdate {
    uint32_t id = 0;
    uint32_t fileSize = 0;
    char version[20] = "";
    char sha256[65] = "";
    char hardware[65] = "";
    char minimumCurrentVersion[20] = "";
    char downloadUrl[260] = "";
  };

  bool checkPending(PendingUpdate& update, bool& hasUpdate);
  bool pollPrimaryAlert();
  bool downloadAndInstall(const PendingUpdate& update);
  bool reportStatus(uint32_t updateId, const char* state, int progress,
                    const char* failureCode, const char* message,
                    const char* installedVersion = nullptr);
  bool reportDeferredResult();
  void deferFailure(uint32_t updateId, const char* code, const char* message);
  void clearDeferredResult();
  String apiBaseUrl() const;

  Preferences preferences_;
  uint32_t lastCheckMs_ = 0;
  uint32_t lastAlertCheckMs_ = 0;
  bool ready_ = false;
  volatile bool inProgress_ = false;
};
