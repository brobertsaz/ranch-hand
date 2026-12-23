import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Location from 'expo-location';
import { useNetworkState } from 'expo-network';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppButton from '../components/AppButton';
import Icon from '../components/Icon';
import { createObservation, getState, KINDS, liveWaypoints, newId, normalizeTag, setState, type Kind, type PlaceChoice, type Waypoint } from '../db';
import { buzzSuccess, buzzTap } from '../haptics';
import { clockParts, formatDistance } from '../format';
import { composeNote, initialStatus, nearestPlace, nextPlaceName, PLACE_KIND, WAYPOINT_INFO } from '../kinds';
import { locate, ROUGH_METERS, WRONG_PASTURE_METERS, type Located } from '../locate';
import { explainLocationOff } from '../locationHelp';
import { keepPhoto, photoFile, shrinkPhoto } from '../photoFiles';
import { tagHint } from '../tags';
import { colors, fonts, palette, radius, sync, textSize, touch } from '../theme';
import TagScreen, { type Fix, type PlaceMode } from './TagScreen';
import { useNow } from '../useNow';

// requestClose: Android's back button, which the map's Modal hears, goes through the same cancel as the X
export type CaptureHandle = { requestClose: () => void };

type Props = { memberId: string; onDone: (saved: boolean) => void; ref?: Ref<CaptureHandle> };

// When Save has to ask the sky again, it waits this long, not locate's full 20 s: the hand is standing there
const SAVE_LOCATE_MS = 10_000;

// A fix older than this when the shutter goes is taken again
const FIX_FRESH_MS = 10_000;

// sync_state key for the kind this phone logged last
const LAST_KIND = 'last_kind';

export default function CaptureScreen({ memberId, onDone, ref }: Props) {
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  // The locate in flight, if any, so Save can wait for it instead of starting a second one
  const locating = useRef<Promise<Located | null> | null>(null);
  const shooting = useRef(false);
  const [fix, setFix] = useState<Fix>('pending');
  // The fix on screen is the phone's last known position, not a fresh one
  const [staleFix, setStaleFix] = useState(false);
  const [step, setStep] = useState<'camera' | 'tag'>('camera');
  const [photo, setPhoto] = useState<{ id: string; uri: string } | null>(null);
  // Starts on whatever this phone logged last (a ride checking water logs water after water). Never a guess on
  // a first log: with nothing picked, the pin can't drop as the wrong kind.
  const [kind, setKind] = useState<Kind | null>(null);
  const [tagNumber, setTagNumber] = useState('');
  const [picks, setPicks] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [waypoints, setWaypoints] = useState<Waypoint[]>([]);
  // "Logged 3 times before": this animal has a history, worth knowing before riding off
  const [tagSeen, setTagSeen] = useState<string | null>(null);
  useEffect(() => {
    let stale = false;
    tagHint(tagNumber).then((text) => !stale && setTagSeen(text));
    return () => {
      stale = true;
    };
  }, [tagNumber]);
  // null: let the app decide (join a place nearby, else save a new one)
  const [placeMode, setPlaceMode] = useState<PlaceMode | null>(null);

  useEffect(() => {
    liveWaypoints().then(setWaypoints);
    getState(LAST_KIND)
      .then((last) => {
        // Only if nothing's been tapped in the meantime
        if (last && (KINDS as readonly string[]).includes(last)) setKind((current) => current ?? (last as Kind));
      })
      .catch(() => {});
  }, []);

  const placeKind = kind ? PLACE_KIND[kind] : null;
  const nearby = placeKind && fix && fix !== 'pending' ? nearestPlace(waypoints, placeKind, [fix.coords.longitude, fix.coords.latitude]) : null;
  const newPlaceName = placeKind ? nextPlaceName(waypoints, placeKind) : '';
  const mode: PlaceMode = placeMode ?? (nearby ? 'existing' : 'new');

  // Worked out from the position being saved, not the one on screen: Save can wait for a fix, and a check made
  // at Creek tank before GPS came in must still find Creek tank instead of adding a second place there.
  async function placeChoice({ coords }: Location.LocationObject): Promise<PlaceChoice> {
    if (!placeKind || placeMode === 'none') return null;
    const places = await liveWaypoints();
    const near = nearestPlace(places, placeKind, [coords.longitude, coords.latitude]);
    if (near && placeMode !== 'new') return { waypointId: near.waypoint.id };
    return { create: { kind: placeKind, name: nextPlaceName(places, placeKind) } };
  }

  // One locate at a time. Each call is a fresh try, so "try again" really does try again.
  function findFix(timeoutMs?: number): Promise<Located | null> {
    const request = Location.requestForegroundPermissionsAsync()
      .then(({ granted }) => (granted ? locate(timeoutMs) : null))
      .catch(() => null)
      .then((found) => {
        if (locating.current === request) {
          locating.current = null;
          setFix(found?.fix ?? null);
          setStaleFix(found?.stale ?? false);
        }
        return found;
      });
    locating.current = request;
    return request;
  }

  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain) requestPermission();
  }, [permission, requestPermission]);

  // Ask for a fix as soon as the camera opens, so it's ready by the time the form is filled in
  useEffect(() => {
    findFix();
  }, []);

  async function shoot() {
    // A second tap while the first photo is still being written would leave an orphaned file
    if (shooting.current) return;
    shooting.current = true;
    try {
      // Taken near full quality and compressed once, when it's shrunk: two lossy passes would smear the tag
      const picture = await camera.current?.takePictureAsync({ quality: 0.9 });
      if (!picture) return;
      // The pin goes where the photo was taken. The camera may have been open for a while on the way here.
      if (!locating.current && (!fix || fix === 'pending' || Date.now() - fix.timestamp > FIX_FRESH_MS)) findFix(SAVE_LOCATE_MS);
      const id = newId();
      const file = await keepPhoto(await shrinkPhoto(picture.uri), id);
      buzzTap();
      setPhoto({ id, uri: file.uri });
      setStep('tag');
    } catch {
      Alert.alert("Couldn't take the photo", 'Try again, or log it without a photo.');
    } finally {
      shooting.current = false;
    }
  }

  function discardPhoto() {
    if (!photo) return;
    const file = photoFile(photo.id);
    if (file.exists) file.delete();
    setPhoto(null);
  }

  function retake() {
    discardPhoto();
    setStep('camera');
  }

  function cancel() {
    discardPhoto();
    onDone(false);
  }

  // The X and Android's back button both come here. A photo already taken is only thrown away on purpose.
  function requestClose() {
    if (saving) return;
    if (!photo) return cancel();
    Alert.alert('Discard this photo?', "It hasn't been saved yet.", [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: cancel },
    ]);
  }

  useImperativeHandle(ref, () => ({ requestClose }));

  // The locate in flight, else the fix already on screen, else a fresh try. locate itself falls back to the
  // last known position, but only a recent and accurate one.
  async function fixForSave(): Promise<Location.LocationObject | null> {
    if (!locating.current && fix && fix !== 'pending') return fix;
    const waited = locating.current ? await locating.current : null;
    return (waited ?? (await findFix(SAVE_LOCATE_MS)))?.fix ?? null;
  }

  async function save() {
    if (saving || !kind) return;
    setSaving(true);
    try {
      const result = await fixForSave();
      if (!result) {
        // Nothing is thrown away: the photo and the form stay up for another try
        if (await explainLocationOff("This isn't saved yet, and your photo and notes are still here.")) return;
        Alert.alert(
          'No GPS fix',
          "The phone can't tell where you are right now, so this isn't saved yet. Your photo and notes are still here. Step into the open and tap Drop the pin again.",
        );
        return;
      }
      const accuracy = result.coords.accuracy ?? 0;
      if (accuracy > WRONG_PASTURE_METERS && !(await saveRoughSpot(accuracy))) return;
      await createObservation(
        {
          kind,
          latitude: result.coords.latitude,
          longitude: result.coords.longitude,
          accuracy: result.coords.accuracy,
          // eslint-disable-next-line react-hooks/purity -- save runs on the Save tap, never during render
          observed_at: Date.now(),
          // Tag numbers only mean something on an animal
          tag_number: kind === 'sick_animal' ? normalizeTag(tagNumber) : null,
          note: composeNote(picks, note),
          status: initialStatus(kind, picks),
        },
        photo?.id ?? null,
        memberId,
        await placeChoice(result),
      );
      buzzSuccess();
      // The next log starts here. Losing this is harmless, so it never holds up the save.
      setState(LAST_KIND, kind).catch(() => {});
      onDone(true);
    } catch {
      Alert.alert("Couldn't save", "The phone couldn't write this pin down. Your photo and notes are still here: tap Drop the pin again. If it keeps failing, check the phone isn't out of storage.");
    } finally {
      setSaving(false);
    }
  }

  // Resolves true to save anyway. Trying again drops the bad fix, so the next Save asks the sky afresh.
  function saveRoughSpot(accuracy: number): Promise<boolean> {
    return new Promise((resolve) =>
      Alert.alert(
        'This spot is a rough guess',
        `Your phone only knows where you are to within ${formatDistance(accuracy)}, so the pin could land in the wrong pasture. Step into the open, or check that precise location is on for Ranch Hand.`,
        [
          { text: 'Save anyway', onPress: () => resolve(true) },
          { text: 'Try again', onPress: () => { findFix(SAVE_LOCATE_MS); resolve(false); } },
        ],
        { cancelable: true, onDismiss: () => resolve(false) },
      ),
    );
  }

  if (step === 'tag') {
    return (
      <TagScreen
        photoUri={photo?.uri ?? null}
        fix={fix}
        staleFix={staleFix}
        kind={kind}
        onKind={(next) => {
          // Each kind has its own list, so picks from the last one don't carry over
          if (next !== kind) {
            setPicks([]);
            setPlaceMode(null);
          }
          setKind(next);
        }}
        place={
          placeKind
            ? {
                label: WAYPOINT_INFO[placeKind].label,
                nearby: nearby ? { name: nearby.waypoint.name, distance: formatDistance(nearby.meters) } : null,
                newName: newPlaceName,
                locating: fix === 'pending',
                mode,
                onMode: setPlaceMode,
              }
            : null
        }
        picks={picks}
        onTogglePick={(pick) => setPicks((current) => (current.includes(pick) ? current.filter((p) => p !== pick) : [...current, pick]))}
        tagNumber={tagNumber}
        onTagNumber={setTagNumber}
        tagHint={tagSeen}
        note={note}
        onNote={setNote}
        saving={saving}
        onSave={save}
        onCancel={requestClose}
        onRetake={retake}
      />
    );
  }

  if (!permission?.granted) {
    return (
      <View style={styles.permission}>
        <StatusBar style="light" />
        <Icon name="camera" size={40} color={colors.chromeText} />
        <Text style={styles.permissionText}>Ranch Hand needs the camera to photograph the ear tag.</Text>
        {/* Once the phone has been told no for good, asking again does nothing; only its settings can undo that */}
        {permission && !permission.canAskAgain ? (
          <AppButton title="Open phone settings" onPress={() => Linking.openSettings()} />
        ) : (
          <AppButton title="Allow camera" onPress={requestPermission} />
        )}
        <AppButton title="Log without a photo" variant="chrome" onPress={() => setStep('tag')} />
        <AppButton title="Cancel" variant="chrome" onPress={cancel} />
      </View>
    );
  }

  return <CameraStep camera={camera} fix={fix} staleFix={staleFix} onShoot={shoot} onSkip={() => setStep('tag')} onClose={requestClose} />;
}

type CameraStepProps = {
  camera: React.RefObject<CameraView | null>;
  fix: Fix;
  staleFix: boolean;
  onShoot: () => void;
  onSkip: () => void;
  onClose: () => void;
};

// Mockup 2 · Snap the tag
function CameraStep({ camera, fix, staleFix, onShoot, onSkip, onClose }: CameraStepProps) {
  const insets = useSafeAreaInsets();
  const network = useNetworkState();
  const online = Boolean(network.isInternetReachable ?? network.isConnected);
  const clock = clockParts(useNow(15_000));

  const gps =
    fix === 'pending'
      ? { label: 'Finding GPS…', color: sync.pending }
      : fix
        ? staleFix || (fix.coords.accuracy ?? 0) > ROUGH_METERS
          ? { label: `${staleFix ? 'Last known' : 'Rough GPS'} ±${Math.round(fix.coords.accuracy ?? 0)} m`, color: sync.pending }
          : { label: `GPS ±${Math.round(fix.coords.accuracy ?? 0)} m`, color: sync.synced }
        : { label: 'No GPS', color: sync.failed };

  return (
    <View style={styles.camera}>
      <StatusBar style="light" />
      <CameraView ref={camera} style={StyleSheet.absoluteFill} facing="back" />

      <View style={styles.frame} pointerEvents="none">
        <View style={[styles.corner, styles.topLeft]} />
        <View style={[styles.corner, styles.topRight]} />
        <View style={[styles.corner, styles.bottomLeft]} />
        <View style={[styles.corner, styles.bottomRight]} />
      </View>

      <View style={[styles.topRow, { top: insets.top + 8 }]}>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close camera" style={styles.close}>
          <Icon name="close" size={22} color={colors.chromeText} strokeWidth={2.4} />
        </Pressable>
        <View style={styles.pills}>
          <View style={styles.pill}>
            <View style={[styles.dot, { backgroundColor: gps.color }]} />
            <Text style={styles.pillText}>{gps.label}</Text>
          </View>
          <View style={styles.pill}>
            {online ? <View style={[styles.dot, { backgroundColor: sync.synced }]} /> : <Icon name="cloudOff" size={16} color={palette.harvest} strokeWidth={2.4} />}
            <Text style={styles.pillText}>{online ? 'Signal' : 'No signal'}</Text>
          </View>
        </View>
      </View>

      <View style={[styles.hintRow, { bottom: SHUTTER_BAR + insets.bottom + 24 }]} pointerEvents="none">
        <Text style={styles.hint}>Get the ear tag in frame</Text>
      </View>

      <View style={[styles.shutterBar, { height: SHUTTER_BAR + insets.bottom, paddingBottom: insets.bottom }]}>
        <Pressable onPress={onSkip} accessibilityRole="button" style={styles.skip}>
          <Text style={styles.skipText}>No photo</Text>
        </Pressable>
        <Pressable onPress={onShoot} accessibilityRole="button" accessibilityLabel="Take photo" style={styles.shutter}>
          <View style={styles.shutterInner} />
        </Pressable>
        <View style={styles.clock} accessibilityLabel={`Time ${clock.time} ${clock.caption}`}>
          <Text style={styles.clockTime}>{clock.time}</Text>
          <Text style={styles.clockCaption}>{clock.caption}</Text>
        </View>
      </View>
    </View>
  );
}

const SHUTTER_BAR = 136;
const FRAME = 160;
const CORNER = 28;

const styles = StyleSheet.create({
  permission: { flex: 1, backgroundColor: colors.chrome, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 32 },
  permissionText: { color: colors.chromeText, fontSize: 17, lineHeight: 24, textAlign: 'center', marginBottom: 8 },
  camera: { flex: 1, backgroundColor: colors.chrome },
  frame: { position: 'absolute', alignSelf: 'center', top: '36%', width: FRAME, height: FRAME },
  corner: { position: 'absolute', width: CORNER, height: CORNER, borderColor: palette.white },
  topLeft: { left: 0, top: 0, borderLeftWidth: 4, borderTopWidth: 4, borderTopLeftRadius: 8 },
  topRight: { right: 0, top: 0, borderRightWidth: 4, borderTopWidth: 4, borderTopRightRadius: 8 },
  bottomLeft: { left: 0, bottom: 0, borderLeftWidth: 4, borderBottomWidth: 4, borderBottomLeftRadius: 8 },
  bottomRight: { right: 0, bottom: 0, borderRightWidth: 4, borderBottomWidth: 4, borderBottomRightRadius: 8 },
  topRow: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  close: { width: touch.round, height: touch.round, borderRadius: touch.round / 2, backgroundColor: colors.chromeScrim, alignItems: 'center', justifyContent: 'center' },
  pills: { flexDirection: 'row', gap: 8 },
  // Read-only status, not buttons; minHeight so large text grows the pill instead of clipping it
  pill: { minHeight: 40, paddingVertical: 6, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: colors.chromeScrim, flexDirection: 'row', alignItems: 'center', gap: 7 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  pillText: { color: colors.chromeText, fontSize: textSize.meta, fontWeight: '700' },
  hintRow: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  hint: {
    backgroundColor: colors.chromeScrim, color: colors.chromeText, borderRadius: radius.pill, overflow: 'hidden',
    paddingVertical: 10, paddingHorizontal: 18, fontFamily: fonts.display, fontSize: 20,
  },
  shutterBar: {
    position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: colors.chrome,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24,
  },
  skip: { minWidth: 88, minHeight: touch.min, justifyContent: 'center' },
  skipText: { color: colors.chromeText, fontSize: 16, fontWeight: '700' },
  shutter: {
    width: touch.shutter, height: touch.shutter, borderRadius: touch.shutter / 2, borderWidth: 5,
    borderColor: palette.canvas, padding: 5, backgroundColor: colors.chrome,
  },
  shutterInner: { flex: 1, borderRadius: touch.shutter / 2, backgroundColor: palette.trail },
  clock: { minWidth: 88, alignItems: 'flex-end' },
  clockTime: { fontFamily: fonts.display, fontSize: 22, color: colors.chromeText, textAlign: 'center' },
  clockCaption: { fontSize: textSize.meta, color: colors.chromeTextMuted, textAlign: 'center' },
});
