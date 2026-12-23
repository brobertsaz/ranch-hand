import * as Location from 'expo-location';
import { Alert, Linking } from 'react-native';

// Says why there's no position when the answer isn't "wait for the sky", and offers the way to fix it.
// False when location is allowed and on, so the caller can say it's the GPS.
export async function explainLocationOff(consequence: string): Promise<boolean> {
  const [permission, services] = await Promise.all([
    Location.getForegroundPermissionsAsync().catch(() => null),
    Location.hasServicesEnabledAsync().catch(() => true),
  ]);
  if (permission && !permission.granted) {
    Alert.alert('Ranch Hand can’t see your location', `${consequence} In settings, open Permissions, then Location, and allow it with precise location on.`, [
      { text: 'Not now', style: 'cancel' },
      { text: 'Open settings', onPress: () => Linking.openSettings() },
    ]);
    return true;
  }
  if (!services) {
    Alert.alert('Location is off on this phone', `${consequence} Turn on Location in the phone’s settings, then try again.`);
    return true;
  }
  return false;
}
