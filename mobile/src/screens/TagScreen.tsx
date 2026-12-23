import type * as Location from 'expo-location';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Image, Keyboard, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppButton from '../components/AppButton';
import Icon from '../components/Icon';
import { KINDS, type Kind } from '../db';
import { CONDITIONS, KIND_INFO } from '../kinds';
import { buzzTap } from '../haptics';
import { ROUGH_METERS } from '../locate';
import { colors, fonts, palette, radius, space, sync, textSize, touch } from '../theme';

// 'pending' until the first fix comes back; null if none arrived in time
export type Fix = Location.LocationObject | null | 'pending';

// existing: the place nearby; new: save this spot as a new place; none: don't tie it to a place
export type PlaceMode = 'existing' | 'new' | 'none';

type PlaceProps = {
  label: string; // "Water"
  nearby: { name: string; distance: string } | null;
  newName: string; // "Water 3"
  locating: boolean;
  mode: PlaceMode;
  onMode: (mode: PlaceMode) => void;
};

type Props = {
  photoUri: string | null;
  fix: Fix;
  // The fix is the phone's last known position (recent, but not fresh)
  staleFix?: boolean;
  // null on a first log, until the hand picks one
  kind: Kind | null;
  onKind: (kind: Kind) => void;
  place: PlaceProps | null;
  picks: string[];
  onTogglePick: (pick: string) => void;
  tagNumber: string;
  onTagNumber: (value: string) => void;
  note: string;
  onNote: (value: string) => void;
  // "Seen 3 times, last 2 days ago", when this tag has been logged before
  tagHint?: string | null;
  saving: boolean;
  onSave: () => void;
  onCancel: () => void;
  // Missing when the pin already exists: its photo and its spot are what they are
  onRetake?: () => void;
  // Set when fixing a pin that's already logged, not dropping a new one
  editing?: { where: string; onDelete?: () => void };
};

// Mockup 3 · Tag it & save. Also how a pin logged wrong is put right (see EditObservationScreen).
export default function TagScreen(props: Props) {
  const { photoUri, fix, staleFix = false, kind, onKind, place, picks, onTogglePick, tagNumber, onTagNumber, note, onNote, tagHint = null, saving, onSave, onCancel, onRetake, editing } = props;
  const conditions = kind ? CONDITIONS[kind] : null;
  const insets = useSafeAreaInsets();
  // Most tags are numbers, and the number pad's keys are the ones a gloved thumb can hit. ABC is for "Y123".
  const [letters, setLetters] = useState(() => /[^0-9]/.test(tagNumber));

  // The keyboard takes half the screen, so the photo shrinks and the caption goes while someone is typing
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const subs = [Keyboard.addListener('keyboardDidShow', () => setTyping(true)), Keyboard.addListener('keyboardDidHide', () => setTyping(false))];
    return () => subs.forEach((sub) => sub.remove());
  }, []);

  const rough = !!fix && fix !== 'pending' && (staleFix || (fix.coords.accuracy ?? 0) > ROUGH_METERS);
  const where = editing
    ? { label: editing.where, color: sync.synced }
    : fix === 'pending'
      ? { label: 'Finding GPS…', color: sync.pending }
      : fix
        ? {
            // Accuracy is what a hand can act on; the raw lat/long is on the pin once it's saved
            label: `${staleFix ? 'Last known spot' : rough ? 'Rough spot' : 'Spot found'} · ±${Math.round(fix.coords.accuracy ?? 0)} m`,
            color: rough ? sync.pending : sync.synced,
          }
        : { label: 'No GPS fix yet', color: sync.failed };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior="padding">
      <StatusBar style="light" />
      {/* Without a photo there's nothing to look at up here, so it shrinks and the kind tiles stay in view */}
      <View style={[styles.strip, { height: (photoUri && !typing ? 210 : NO_PHOTO_STRIP) + insets.top }]}>
        {photoUri ? <Image source={{ uri: photoUri }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityLabel="Photo you just took" /> : null}
        <View style={[styles.stripControls, { top: insets.top + 8 }]}>
          <Pressable onPress={onCancel} accessibilityRole="button" accessibilityLabel="Cancel" style={styles.roundButton}>
            <Icon name="close" size={20} color={colors.chromeText} strokeWidth={2.4} />
          </Pressable>
          {onRetake && (
            <Pressable onPress={onRetake} accessibilityRole="button" accessibilityLabel={photoUri ? 'Retake the photo' : 'Add a photo'} style={styles.retake}>
              <Text style={styles.retakeText}>{photoUri ? 'Retake' : 'Add photo'}</Text>
            </Pressable>
          )}
        </View>
        <View style={styles.coords}>
          <View style={[styles.dot, { backgroundColor: where.color }]} />
          <Text style={styles.coordsText}>{where.label}</Text>
        </View>
      </View>

      <ScrollView style={styles.form} contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
        <Text style={styles.heading} accessibilityRole="header">{editing ? 'Fix this pin' : 'What did you see?'}</Text>
        <View style={styles.kinds}>
          {KINDS.map((k) => {
            const info = KIND_INFO[k];
            const on = k === kind;
            return (
              <Pressable
                key={k}
                onPress={() => {
                  buzzTap();
                  onKind(k);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                style={[styles.kind, on && styles.kindOn]}
              >
                <Icon name={info.icon} size={26} color={on ? palette.white : info.tint} strokeWidth={2.2} />
                <Text style={[styles.kindText, on && styles.kindTextOn]}>{info.label}</Text>
              </Pressable>
            );
          })}
        </View>

        {/* First, because it's what the next hand looks the animal up by, and it stays clear of the keyboard here */}
        {kind === 'sick_animal' && (
          <View style={styles.tagField}>
            <View style={styles.tagLabelRow}>
              <Text style={styles.label} nativeID="tagLabel">Tag #</Text>
              {/* A visible key, and hitSlop out to the full 56 a gloved thumb needs */}
              <Pressable
                onPress={() => setLetters((on) => !on)}
                accessibilityRole="button"
                accessibilityLabel={letters ? 'Switch to the number pad' : 'Switch to letters, for a tag like Y123'}
                hitSlop={{ top: 14, bottom: 8, left: 14, right: 14 }}
                style={({ pressed }) => [styles.keysButton, pressed && styles.keysPressed]}
              >
                <Text style={styles.keys}>{letters ? '123' : 'ABC'}</Text>
              </Pressable>
            </View>
            <TextInput
              accessibilityLabelledBy="tagLabel"
              style={styles.tagInput}
              value={tagNumber}
              // Kept in capitals so "y123" and "Y123" are one animal in the tag's history
              onChangeText={(text) => onTagNumber(text.toUpperCase())}
              keyboardType={letters ? 'default' : 'number-pad'}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={40}
              placeholder="—"
              placeholderTextColor={colors.placeholder}
            />
          </View>
        )}
        {kind === 'sick_animal' && tagHint ? <Text style={styles.tagHint}>{tagHint}</Text> : null}

        {conditions && <Text style={styles.subheading} accessibilityRole="header">{conditions.prompt}</Text>}
        {conditions && <View style={styles.picks}>
          {conditions.options.map((option) => {
            const on = picks.includes(option);
            return (
              <Pressable
                key={option}
                onPress={() => onTogglePick(option)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                style={[styles.pick, on && styles.pickOn]}
              >
                <View style={[styles.box, on && styles.boxOn]}>
                  {on && <Icon name="check" size={16} color={palette.white} strokeWidth={3} />}
                </View>
                <Text style={[styles.pickText, on && styles.pickTextOn]}>{option}</Text>
              </Pressable>
            );
          })}
        </View>}

        {place && <PlacePicker {...place} />}

        <View style={styles.fields}>
          <View style={styles.noteField}>
            <View style={styles.labelRow}>
              <Text style={styles.labelQuiet} nativeID="noteLabel">
                Anything else? <Text style={styles.optional}>optional</Text>
              </Text>
            </View>
            <TextInput
              accessibilityLabelledBy="noteLabel"
              style={styles.noteInput}
              value={note}
              onChangeText={onNote}
              placeholder="By the creek…"
              placeholderTextColor={colors.placeholder}
            />
          </View>
        </View>
        {editing?.onDelete && (
          <Pressable onPress={editing.onDelete} accessibilityRole="button" accessibilityLabel="Delete this pin for the whole crew" style={styles.delete}>
            <Icon name="trash" size={18} color={sync.failed} strokeWidth={2.2} />
            <Text style={styles.deleteText}>Delete this pin</Text>
          </Pressable>
        )}
      </ScrollView>

      <View style={[styles.saveBar, { paddingBottom: insets.bottom + space.lg }]}>
        <AppButton
          size="large"
          title={!kind ? 'Pick what you saw' : editing ? 'Save changes' : saving ? 'Waiting for GPS…' : 'Drop the pin'}
          onPress={onSave}
          disabled={saving || !kind}
          icon={saving || !kind ? undefined : <Icon name="check" size={26} color={palette.white} strokeWidth={2.8} />}
        />
        {!typing && <Text style={styles.caption}>
          {editing ? 'Changed on this phone now. The crew sees it when you’re back in range.' : 'Saved on this phone now. Sends to the crew when you’re back in range.'}
        </Text>}
      </View>
    </KeyboardAvoidingView>
  );
}

// Feed, water and gate checks belong to a place that stays put
function PlacePicker({ label, nearby, newName, locating, mode, onMode }: PlaceProps) {
  const lower = label.toLowerCase();
  const options: { mode: PlaceMode; title: string; detail: string }[] = nearby
    ? [
        { mode: 'existing', title: nearby.name, detail: `${nearby.distance} away. Adds this check to its history.` },
        { mode: 'new', title: `A different ${lower} spot`, detail: `Saves here as ${newName}.` },
      ]
    : [{ mode: 'new', title: `Save this spot as ${newName}`, detail: 'So the crew can find it again with Take me there.' }];

  return (
    <View style={styles.placeSection}>
      <Text style={styles.subheading} accessibilityRole="header">Which {lower} spot?</Text>
      {locating ? (
        <Text style={styles.placeDetail}>Finding nearby places…</Text>
      ) : (
        options.map((option) => {
          const on = mode === option.mode;
          return (
            <Pressable
              key={option.mode}
              // With only one option, tapping it again unticks it: log this check without a place
              onPress={() => onMode(on && !nearby ? 'none' : option.mode)}
              accessibilityRole={nearby ? 'radio' : 'checkbox'}
              accessibilityState={nearby ? { selected: on } : { checked: on }}
              style={[styles.place, on && styles.pickOn]}
            >
              <View style={[nearby ? styles.radio : styles.box, on && styles.boxOn]}>
                {on && (nearby ? <View style={styles.radioDot} /> : <Icon name="check" size={16} color={palette.white} strokeWidth={3} />)}
              </View>
              <View style={styles.placeText}>
                <Text style={[styles.pickText, on && styles.pickTextOn]}>{option.title}</Text>
                <Text style={[styles.placeDetail, on && styles.placeDetailOn]}>{option.detail}</Text>
              </View>
            </Pressable>
          );
        })
      )}
    </View>
  );
}

// Tall enough for the close and Add photo buttons over the GPS line
const NO_PHOTO_STRIP = 124;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  strip: { backgroundColor: colors.chrome },
  stripControls: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', justifyContent: 'space-between' },
  roundButton: { width: touch.round, height: touch.round, borderRadius: touch.round / 2, backgroundColor: colors.chromeScrim, alignItems: 'center', justifyContent: 'center' },
  retake: { height: touch.round, paddingHorizontal: 18, borderRadius: radius.pill, backgroundColor: colors.chromeScrim, justifyContent: 'center' },
  retakeText: { color: colors.chromeText, fontSize: 15, fontWeight: '700' },
  coords: {
    position: 'absolute', left: 12, bottom: 12, flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: colors.chromeScrim, borderRadius: radius.pill, paddingVertical: 6, paddingHorizontal: 12,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  coordsText: { color: colors.chromeText, fontSize: textSize.meta, fontWeight: '600' },
  form: { flex: 1 },
  formContent: { paddingHorizontal: space.lg, paddingTop: 20, paddingBottom: space.lg, gap: 18 },
  heading: { fontFamily: fonts.displayBlack, fontSize: 34, lineHeight: 36, color: colors.text, marginBottom: -8 },
  kinds: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  kind: {
    flexBasis: '31%', flexGrow: 1, minHeight: 84, paddingVertical: 8, paddingHorizontal: 4, borderRadius: 12, borderWidth: 1, borderColor: colors.border,
    backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', gap: 6,
  },
  kindOn: { backgroundColor: colors.primary, borderWidth: 3, borderColor: colors.chrome },
  kindText: { textAlign: 'center', fontFamily: fonts.display, fontSize: 19, color: colors.text },
  kindTextOn: { fontWeight: '800', color: colors.primaryText },
  subheading: { fontFamily: fonts.display, fontSize: 24, lineHeight: 26, color: colors.text, marginBottom: -8 },
  picks: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  // Two to a row and 56 tall: big enough for a gloved thumb
  pick: {
    flexBasis: '48%', flexGrow: 1, minHeight: 56, borderRadius: 12, borderWidth: 1, borderColor: colors.border,
    backgroundColor: colors.surface, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12,
  },
  pickOn: { backgroundColor: colors.secondary, borderColor: colors.secondary },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: colors.input, alignItems: 'center', justifyContent: 'center' },
  boxOn: { borderColor: palette.white },
  pickText: { flex: 1, fontFamily: fonts.display, fontSize: 20, color: colors.text },
  pickTextOn: { color: colors.secondaryText },
  placeSection: { gap: space.sm },
  place: {
    minHeight: 64, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
    flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 10,
  },
  placeText: { flex: 1, gap: 2 },
  placeDetail: { fontSize: 14, color: colors.textMuted },
  placeDetailOn: { color: 'rgba(255, 255, 255, 0.85)' },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: colors.input, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: palette.white },
  fields: { flexDirection: 'row', gap: 10 },
  tagField: { gap: 6 },
  noteField: { flex: 1, gap: 6 },
  label: { fontSize: textSize.meta, fontWeight: '700', color: colors.text },
  // The optional field reads one step down from Tag #
  labelQuiet: { fontSize: textSize.meta, fontWeight: '600', color: colors.textMuted },
  tagLabelRow: { minHeight: 34, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  labelRow: { justifyContent: 'center' },
  keysButton: { minHeight: 34, minWidth: 48, paddingHorizontal: 10, borderRadius: radius.md, borderWidth: 2, borderColor: colors.primaryInk, alignItems: 'center', justifyContent: 'center' },
  keysPressed: { opacity: 0.6 },
  keys: { fontSize: textSize.meta, fontWeight: '800', letterSpacing: 0.8, color: colors.primaryInk },
  tagHint: { fontSize: 14, fontWeight: '600', color: colors.textMuted, marginTop: -10 },
  delete: { minHeight: touch.min, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  deleteText: { fontSize: 16, fontWeight: '700', color: sync.failed },
  optional: { fontWeight: '500', color: colors.textMuted },
  tagInput: {
    height: 56, borderRadius: 10, borderWidth: 2, borderColor: colors.chrome, backgroundColor: colors.surface,
    paddingHorizontal: 14, fontFamily: fonts.display, fontSize: 30, color: colors.text,
  },
  noteInput: {
    height: 56, borderRadius: 10, borderWidth: 1, borderColor: colors.input, backgroundColor: colors.surface,
    paddingHorizontal: 14, fontSize: 17, color: colors.text,
  },
  saveBar: {
    paddingTop: 14, paddingHorizontal: space.lg, gap: 10, backgroundColor: colors.background,
    borderTopWidth: 1, borderTopColor: colors.hairline,
  },
  caption: { textAlign: 'center', fontSize: 14, color: colors.textMuted },
});
