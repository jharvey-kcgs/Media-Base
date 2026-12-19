// screens/DataSettingsScreen.tsx
//
// Export/Import moved from pasteable text to a real backup file - a
// single JSON file with every cover photo embedded inside it as base64,
// not a .zip (a zip would mean the person has to unzip it themselves
// before restoring, which is exactly the extra friction this was meant
// to avoid). Base64 inflates file size by roughly a third over the raw
// photos, which is the accepted tradeoff for keeping this to one file
// with no unpacking step - not a problem for a local save or AirDrop,
// worth knowing if it ever needs to go through an email attachment
// limit on a very large library.

import React, { useEffect, useRef, useState } from 'react';
import { View, TouchableOpacity, StyleSheet, Alert, ScrollView, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import AppText from '../components/AppText';
import ScreenHeader from '../components/ScreenHeader';
import { useTheme } from '../lib/theme';
import { exportAllData, importAllData, deleteAllData, repairBrokenCoverReferences } from '../lib/storage';
import { fillMissingCovers, FillProgress } from '../lib/coverFill';
import { CATEGORY_LABELS } from '../types/models';

export default function DataSettingsScreen({ navigation }: any) {
  const { theme, refreshSettings } = useTheme();
  const [fillProgress, setFillProgress] = useState<FillProgress | null>(null);
  const cancelFill = useRef(false);

  // Leaving this screen mid-fill stops the run (what's already been
  // downloaded is kept - it's saved in small batches as it goes).
  useEffect(() => {
    return () => {
      cancelFill.current = true;
    };
  }, []);

  const handleExport = async () => {
    try {
      const fileUri = await exportAllData();
      const canShare = await Sharing.isAvailableAsync();
      if (!canShare) {
        Alert.alert('Sharing not available', 'Your device cannot share files right now.');
        return;
      }
      await Sharing.shareAsync(fileUri, {
        mimeType: 'application/json',
        dialogTitle: 'Save Media Base backup',
      });
    } catch (err: any) {
      console.warn('Media Base: export failed', err);
      Alert.alert('Export failed', err.message ?? 'Something went wrong building the backup file.');
    }
  };

  const handleImport = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: ['application/json', 'public.json', 'public.plain-text'],
      copyToCacheDirectory: true,
    }).catch((err: any) => {
      console.warn('Media Base: document picker threw', err);
      return null;
    });
    if (!result || result.canceled || !result.assets?.[0]?.uri) return;

    try {
      await importAllData(result.assets[0].uri);
      // importAllData writes the restored settings to disk correctly, but
      // the running app's ThemeProvider still holds whatever settings it
      // loaded at launch in memory - without this, the imported theme
      // color/dark mode/text size (and enabled Home categories, which
      // live in that same settings object) wouldn't visibly take effect
      // until the app was fully restarted.
      await refreshSettings();
      Alert.alert('Import complete', 'Your data has been restored.');
    } catch (err: any) {
      Alert.alert('Import failed', err.message ?? 'Something went wrong.');
    }
  };

  // Confirmed real need for this directly: entries added/restored before
  // importAllData()'s cross-device fix can carry a coverImage pointing
  // at a photo file that's genuinely gone - lost during an earlier,
  // pre-fix restore cycle, not something this can bring back. This is
  // cleanup (clearing the stale reference so the entry shows its normal
  // missing-cover placeholder, and so a fresh export stops tripping over
  // the same dead paths), explicitly not recovery - the confirmation
  // text says so plainly rather than implying photos will return.
  const handleRepair = () => {
    Alert.alert(
      'Fix broken cover photos?',
      "If any entry's cover photo file is missing (this can happen after restoring an older backup on a different device), this clears just that reference so the entry shows its normal empty-cover look instead of staying broken. This does not bring back a missing photo - you'd still need to re-add one by hand for anything you want a cover on again. Nothing else about your data changes.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Check and fix',
          onPress: async () => {
            try {
              const cleared = await repairBrokenCoverReferences();
              const categories = Object.keys(cleared);
              if (categories.length === 0) {
                Alert.alert('All clear', 'No broken cover photo references were found.');
                return;
              }
              const summary = categories.map((c) => `${CATEGORY_LABELS[c as keyof typeof CATEGORY_LABELS] ?? c}: ${cleared[c]}`).join('\n');
              Alert.alert('Fixed', `Cleared broken cover references:\n\n${summary}`);
            } catch (err: any) {
              console.warn('Media Base: repair failed', err);
              Alert.alert('Something went wrong', err.message ?? 'Please try again.');
            }
          },
        },
      ],
    );
  };

  // Re-fetches covers for entries that have none, from the same public
  // sources the add-entry lookups use (see lib/coverFill.ts). Never
  // replaces a cover that's already there.
  const handleFill = () => {
    Alert.alert(
      'Fill missing cover photos?',
      "Looks up every entry that has no cover photo and downloads one from the same sources used when adding entries (TMDb, Open Library, Google Books, Discogs, BoardGameGeek). It needs an internet connection and can take a few minutes for a large library - keep the app open on this screen. Entries that already have a cover are never changed, and anything it can't match confidently is left alone.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Fill covers',
          onPress: async () => {
            cancelFill.current = false;
            setFillProgress({ done: 0, total: 0, label: '' });
            try {
              const result = await fillMissingCovers({
                onProgress: setFillProgress,
                shouldCancel: () => cancelFill.current,
              });
              const label = (c: string) => CATEGORY_LABELS[c as keyof typeof CATEGORY_LABELS] ?? c;
              const filledLines = Object.keys(result.filled).map((c) => `${label(c)}: ${result.filled[c]}`);
              const missedLines = Object.keys(result.notFound).map((c) => `${label(c)}: ${result.notFound[c]}`);
              if (result.total === 0) {
                Alert.alert('Nothing to fill', 'Every entry already has a cover photo.');
                return;
              }
              let message = filledLines.length > 0 ? `Added covers:\n${filledLines.join('\n')}` : 'No covers could be added.';
              if (missedLines.length > 0) {
                message += `\n\nCouldn't find a confident match (add by hand if you want one):\n${missedLines.join('\n')}`;
              }
              if (result.networkProblem) {
                message += "\n\nStopped early - couldn't reach the internet. Check your connection and run it again to finish.";
              } else if (result.cancelled) {
                message += '\n\nStopped before finishing - run it again to continue where it left off.';
              }
              Alert.alert(result.networkProblem || result.cancelled ? 'Stopped' : 'Done', message);
            } catch (err: any) {
              console.warn('Media Base: cover fill failed', err);
              Alert.alert('Something went wrong', err.message ?? 'Please try again.');
            } finally {
              setFillProgress(null);
            }
          },
        },
      ],
    );
  };

  const handleDelete = () => {
    // Confirmed design: all-or-nothing wipe only, with a two-step confirmation.
    // The "fully close and reopen" note is a precaution requested directly,
    // not a workaround for anything specifically broken - every screen
    // already reloads its own data on focus, so this shouldn't be strictly
    // necessary, but it's a reasonable safety net for a fully irreversible
    // action regardless.
    Alert.alert(
      'Delete all data?',
      'This permanently removes every item you have tracked, including cover photos. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete everything',
          style: 'destructive',
          onPress: () => {
            Alert.alert(
              'Are you sure?',
              'Last chance - this cannot be undone. Fully close and reopen the app afterward.',
              [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Delete', style: 'destructive', onPress: async () => {
                    await deleteAllData();
                    // Same reason as the import fix above - deleteAllData
                    // wipes settings on disk too, but the running app needs
                    // to be told to reload them back to defaults.
                    await refreshSettings();
                  } },
              ],
            );
          },
        },
      ],
    );
  };

  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: theme.colors.background }]} edges={['left', 'right', 'bottom']}>
      <ScreenHeader title="Data" onBack={() => navigation.goBack()} backLabel="Settings" />

      <ScrollView contentContainerStyle={styles.content}>
        <TouchableOpacity
          onPress={handleExport}
          style={[styles.button, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
        >
          <AppText style={{ color: theme.colors.text, fontSize: 16 * theme.fontScale }}>Save Backup File</AppText>
        </TouchableOpacity>
        <AppText style={[styles.hint, { color: theme.colors.textMuted, fontSize: 12 * theme.fontScale }]}>
          One file with everything - your entries and their cover photos. Save it to Files, AirDrop it, or attach it
          to an email.
        </AppText>

        <TouchableOpacity
          onPress={handleImport}
          style={[styles.button, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface, marginTop: 24 }]}
        >
          <AppText style={{ color: theme.colors.text, fontSize: 16 * theme.fontScale }}>Choose Backup File</AppText>
        </TouchableOpacity>
        <AppText style={[styles.hint, { color: theme.colors.textMuted, fontSize: 12 * theme.fontScale }]}>
          Restores a Media Base backup file - overwrites anything currently in the app with what's in that file.
        </AppText>

        <TouchableOpacity
          onPress={handleRepair}
          style={[styles.button, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface, marginTop: 24 }]}
        >
          <AppText style={{ color: theme.colors.text, fontSize: 16 * theme.fontScale }}>Fix Broken Cover Photos</AppText>
        </TouchableOpacity>
        <AppText style={[styles.hint, { color: theme.colors.textMuted, fontSize: 12 * theme.fontScale }]}>
          Checks every entry for a cover photo file that's gone missing and clears just that reference. Doesn't
          bring back a missing photo - you'd still add one by hand for anything you want a cover on again.
        </AppText>

        <TouchableOpacity
          onPress={handleFill}
          disabled={fillProgress !== null}
          accessibilityState={{ disabled: fillProgress !== null }}
          style={[
            styles.button,
            { borderColor: theme.colors.border, backgroundColor: theme.colors.surface, marginTop: 24, opacity: fillProgress ? 0.6 : 1 },
          ]}
        >
          <AppText style={{ color: theme.colors.text, fontSize: 16 * theme.fontScale }}>Fill Missing Cover Photos</AppText>
        </TouchableOpacity>
        {fillProgress ? (
          <View style={styles.progressRow}>
            <ActivityIndicator color={theme.colors.accentReadable} />
            <AppText style={{ color: theme.colors.text, fontSize: 13 * theme.fontScale, marginLeft: 10, flex: 1 }}>
              {fillProgress.total > 0
                ? `Finding covers... ${fillProgress.done} of ${fillProgress.total}${fillProgress.label ? ` (${fillProgress.label})` : ''}`
                : 'Checking your entries...'}
            </AppText>
            <TouchableOpacity onPress={() => { cancelFill.current = true; }} accessibilityRole="button" accessibilityLabel="Stop filling covers">
              <AppText style={{ color: theme.colors.danger, fontSize: 13 * theme.fontScale }}>Stop</AppText>
            </TouchableOpacity>
          </View>
        ) : null}
        <AppText style={[styles.hint, { color: theme.colors.textMuted, fontSize: 12 * theme.fontScale }]}>
          Downloads a cover for every entry that doesn't have one, using what each entry already knows about itself
          (its TMDb match, ISBN, or title). Needs internet. Never replaces a cover that's already there.
        </AppText>

        <TouchableOpacity
          onPress={handleDelete}
          style={[styles.button, styles.dangerButton, { borderColor: theme.colors.danger }]}
        >
          <AppText style={{ color: theme.colors.danger, fontSize: 16 * theme.fontScale }}>Delete all data</AppText>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 20, paddingTop: 8 },
  hint: { marginTop: 8, marginHorizontal: 4 },
  progressRow: { flexDirection: 'row', alignItems: 'center', marginTop: 12, marginHorizontal: 4 },
  button: { borderWidth: 1, borderRadius: 8, paddingVertical: 14, alignItems: 'center' },
  dangerButton: { marginTop: 40, backgroundColor: 'transparent' },
});
