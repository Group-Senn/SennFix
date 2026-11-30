import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';

export const isNative = Capacitor.isNativePlatform();

// Vibración corta al tocar algo importante (solo en la app; en la web no hace nada)
export function tapFeedback() {
  if (isNative) Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
}
