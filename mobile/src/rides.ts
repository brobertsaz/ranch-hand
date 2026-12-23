import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { Alert } from 'react-native';

import { db, getState, newId, setState, transaction, write } from './db';
import { distanceMeters, type LngLat } from './format';
import { palette } from './theme';

// Ride tracking runs as a background task so it keeps recording with the phone in a pocket.
// Each fix lands in ride_points; Stop folds them into one rides row that syncs to the crew.
const RIDE_TASK = 'ranch-hand-ride';
const ACTIVE_KEY = 'active_ride';
const BACKGROUND_ASKED_KEY = 'background_location_asked';

// Fixes worse than this are noise under trees and in draws; they'd zig-zag the track
const MAX_ACCURACY_METERS = 40;

export type ActiveRide = { id: string; startedAt: number };

// A fix every 10 m or 5 s: plenty for a horseback track, light on the battery.
// Android keeps it running through a foreground service, which has to show a notification.
const RIDE_UPDATES: Location.LocationTaskOptions = {
  accuracy: Location.Accuracy.High,
  distanceInterval: 10,
  timeInterval: 5000,
  pausesUpdatesAutomatically: false,
  activityType: Location.ActivityType.OtherNavigation,
  showsBackgroundLocationIndicator: true,
  foregroundService: {
    notificationTitle: 'Recording your ride',
    notificationBody: 'Ranch Hand is tracking where you ride. Hold Stop on the map to finish.',
    notificationColor: palette.trail,
  },
};

// Must be defined at module load, before the app renders, so Android can wake the task headless
TaskManager.defineTask<{ locations: Location.LocationObject[] }>(RIDE_TASK, async ({ data, error }) => {
  if (error || !data) return;
  const active = await activeRide();
  if (!active) return;
  const good = data.locations.filter((fix) => (fix.coords.accuracy ?? Infinity) <= MAX_ACCURACY_METERS);
  if (good.length === 0) return;
  // In the write line like every other write, so a fix can't land inside a sync's transaction and be rolled back with it
  await write(async (conn) => {
    for (const fix of good) {
      await conn.runAsync(
        'INSERT INTO ride_points (ride_id, latitude, longitude, accuracy, recorded_at) VALUES (?, ?, ?, ?, ?)',
        active.id, fix.coords.latitude, fix.coords.longitude, fix.coords.accuracy, fix.timestamp,
      );
    }
  });
});

export async function activeRide(): Promise<ActiveRide | null> {
  const json = await getState(ACTIVE_KEY);
  return json ? (JSON.parse(json) as ActiveRide) : null;
}

// "Allow all the time" keeps recording if Android stops the app; without it the notification keeps it alive, so
// a no is fine. Said in our words before the phone asks (Google Play requires that), and only once: a hand who
// said no isn't asked again on every ride.
async function askForBackground(): Promise<void> {
  try {
    const { granted, canAskAgain } = await Location.getBackgroundPermissionsAsync();
    if (granted || !canAskAgain || (await getState(BACKGROUND_ASKED_KEY))) return;
    const yes = await new Promise<boolean>((resolve) =>
      Alert.alert(
        'Keep recording in your pocket?',
        'Ranch Hand collects your location to draw your ride, even when the app is closed or not in use. It only does this between Start and Stop, and the finished ride is shared with your crew. If your phone asks, pick "Allow all the time".',
        [
          { text: 'Not now', style: 'cancel', onPress: () => resolve(false) },
          { text: 'Continue', onPress: () => resolve(true) },
        ],
        { cancelable: false },
      ),
    );
    await setState(BACKGROUND_ASKED_KEY, 'yes');
    if (yes) await Location.requestBackgroundPermissionsAsync();
  } catch {
    // The ride still records with the app open or its notification up
  }
}

export async function startRide(): Promise<ActiveRide> {
  const foreground = await Location.requestForegroundPermissionsAsync();
  if (!foreground.granted) throw new Error('Ranch Hand needs Location to record a ride.');
  await askForBackground();

  const ride = { id: newId(), startedAt: Date.now() };
  // Saved first so the task's very first fixes have a ride to belong to, then taken back if recording
  // never started. Otherwise the app would show a ride that records nothing.
  await setState(ACTIVE_KEY, JSON.stringify(ride));
  try {
    await Location.startLocationUpdatesAsync(RIDE_TASK, RIDE_UPDATES);
  } catch (error) {
    await write((conn) => conn.runAsync('DELETE FROM sync_state WHERE key = ?', ACTIVE_KEY));
    throw error;
  }
  return ride;
}

// After a reboot or force-stop the task is gone but the ride isn't; pick recording back up.
// Throws when it can't, so the map can say the ride on screen isn't recording.
export async function resumeRideIfNeeded(): Promise<void> {
  const active = await activeRide();
  if (!active || (await Location.hasStartedLocationUpdatesAsync(RIDE_TASK))) return;
  const { granted } = await Location.getForegroundPermissionsAsync();
  if (!granted) throw new Error('Ranch Hand needs Location to record a ride.');
  await Location.startLocationUpdatesAsync(RIDE_TASK, RIDE_UPDATES);
}

export async function ridePoints(rideId: string): Promise<LngLat[]> {
  const rows = await db().getAllAsync<{ longitude: number; latitude: number }>(
    'SELECT longitude, latitude FROM ride_points WHERE ride_id = ? ORDER BY recorded_at',
    rideId,
  );
  return rows.map((r) => [r.longitude, r.latitude]);
}

// The newest kept fix, for the sheet's GPS reading
export async function lastFix(rideId: string): Promise<{ accuracy: number; at: number } | null> {
  const row = await db().getFirstAsync<{ accuracy: number; recorded_at: number }>(
    'SELECT accuracy, recorded_at FROM ride_points WHERE ride_id = ? ORDER BY recorded_at DESC LIMIT 1',
    rideId,
  );
  return row ? { accuracy: row.accuracy, at: row.recorded_at } : null;
}

export function trackDistance(track: LngLat[]): number {
  let meters = 0;
  for (let i = 1; i < track.length; i++) meters += distanceMeters(track[i - 1], track[i]);
  return meters;
}

// Returns null when there's nothing worth keeping (fewer than two good fixes)
export async function stopRide(memberId: string): Promise<{ id: string; distance: number } | null> {
  if (await TaskManager.isTaskRegisteredAsync(RIDE_TASK)) await Location.stopLocationUpdatesAsync(RIDE_TASK);
  const active = await activeRide();
  if (!active) return null;

  const track = await ridePoints(active.id);
  const distance = trackDistance(track);
  await transaction(async (conn) => {
    if (track.length >= 2) {
      await conn.runAsync(
        `INSERT INTO rides (id, member_id, started_at, ended_at, distance_meters, track, _status) VALUES (?, ?, ?, ?, ?, ?, 'created')`,
        active.id, memberId, active.startedAt, Date.now(), distance, JSON.stringify(track),
      );
    }
    await conn.runAsync('DELETE FROM ride_points WHERE ride_id = ?', active.id);
    await conn.runAsync('DELETE FROM sync_state WHERE key = ?', ACTIVE_KEY);
  });
  return track.length >= 2 ? { id: active.id, distance } : null;
}
