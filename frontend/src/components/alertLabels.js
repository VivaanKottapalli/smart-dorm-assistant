export const ALERT_LABELS = {
  HIGH_TEMPERATURE: 'High temperature',
  LOW_TEMPERATURE: 'Low temperature',
  HIGH_HUMIDITY: 'High humidity',
  LOW_HUMIDITY: 'Low humidity',
  HIGH_NOISE: 'High noise',
  LIGHT_OUTSIDE_RANGE: 'Light outside preferred range',
  LOW_ENVIRONMENT_SCORE: 'Low environment score',
  DEVICE_OFFLINE: 'Device offline',
  REPEATED_UPLOAD_FAILURE: 'Repeated upload failure',
  FIRMWARE_UPDATE_AVAILABLE: 'Firmware update available'
}

export function alertLabel(alertType) {
  return ALERT_LABELS[alertType] || alertType
}
