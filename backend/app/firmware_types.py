from enum import StrEnum


class FirmwareChannel(StrEnum):
    STABLE = "stable"
    BETA = "beta"


class FirmwareUpdateState(StrEnum):
    IDLE = "IDLE"
    UPDATE_AVAILABLE = "UPDATE_AVAILABLE"
    REQUESTED = "REQUESTED"
    DOWNLOADING = "DOWNLOADING"
    VERIFYING = "VERIFYING"
    INSTALLING = "INSTALLING"
    REBOOTING = "REBOOTING"
    SUCCESS = "SUCCESS"
    FAILED = "FAILED"


TERMINAL_UPDATE_STATES = {
    FirmwareUpdateState.SUCCESS,
    FirmwareUpdateState.FAILED,
}


ALLOWED_UPDATE_TRANSITIONS = {
    FirmwareUpdateState.REQUESTED: {
        FirmwareUpdateState.DOWNLOADING,
        FirmwareUpdateState.FAILED,
    },
    FirmwareUpdateState.DOWNLOADING: {
        FirmwareUpdateState.VERIFYING,
        FirmwareUpdateState.FAILED,
    },
    FirmwareUpdateState.VERIFYING: {
        FirmwareUpdateState.INSTALLING,
        FirmwareUpdateState.FAILED,
    },
    FirmwareUpdateState.INSTALLING: {
        FirmwareUpdateState.REBOOTING,
        FirmwareUpdateState.FAILED,
    },
    FirmwareUpdateState.REBOOTING: {
        FirmwareUpdateState.SUCCESS,
        FirmwareUpdateState.FAILED,
    },
}
