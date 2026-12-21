import PrimaryButton from '@/components/Button/primary-button';
import RecapStoryCard, { STORY_HEIGHT, STORY_WIDTH } from '@/components/trip/recap-story-card';
import BottomSheet from '@/components/ui/bottom-sheet';
import { themedStyles } from '@/constants/themed-styles';
import { BrandColors, Spacing } from '@/constants/theme';
import { resolveStorageUrl } from '@/services/Supabase/storageLinks';
import { Expense, ItineraryItem, Settlement } from '@/types/expenses';
import { Trip, TripMember } from '@/types/trips';
import { categoryLabel } from '@/utils/balance';
import { formatDay, formatMoney } from '@/utils/money';
import { buildStoryRecapModel, StoryTheme } from '@/utils/recapStory';
import { decode, encode } from 'base64-arraybuffer';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Download } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import type Svg from 'react-native-svg';

interface RecapStorySheetProps {
  visible: boolean;
  onClose: () => void;
  trip: Trip;
  members: TripMember[];
  expenses: Expense[];
  settlements: Settlement[];
  itinerary: ItineraryItem[];
  currency: string;
}

const THEMES: { key: StoryTheme; label: string; swatch: string; ring: string }[] = [
  { key: 'midnight', label: 'Midnight Gold', swatch: '#14120D', ring: '#FEBB1B' },
  { key: 'boarding', label: 'Boarding Pass', swatch: '#F6F1E5', ring: '#FEBB1B' },
  { key: 'sunset', label: 'Sunset Wrapped', swatch: '#FF7A45', ring: '#4A246D' },
];

const safeFileSlug = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'trip';

const PREVIEW_W = 216;
const PREVIEW_H = Math.round((PREVIEW_W * STORY_HEIGHT) / STORY_WIDTH);
const AVATAR_INLINE_PX = 140;

/**
 * Loads a participant avatar as a compact inline `data:` URI so the SVG preview
 * and exported 1080×1920 PNG render real photos across Web, iOS, and Android
 * without tainting the browser canvas.
 */
async function fetchAvatarDataUri(rawUrl: string, tripId: string): Promise<string | null> {
  const resolved = await resolveStorageUrl(rawUrl, { tripId }).catch(() => rawUrl);
  if (!resolved) return null;
  if (resolved.startsWith('data:image/')) return resolved;

  const response = await fetch(resolved);
  if (!response.ok) return null;

  if (Platform.OS === 'web' && typeof document !== 'undefined' && typeof URL !== 'undefined') {
    try {
      const blob = await response.blob();
      if (blob.type && !blob.type.startsWith('image/')) return null;
      const objectUrl = URL.createObjectURL(blob);
      try {
        const dataUri = await new Promise<string | null>((resolve) => {
          const img = new window.Image();
          img.onload = () => {
            try {
              const canvas = document.createElement('canvas');
              canvas.width = AVATAR_INLINE_PX;
              canvas.height = AVATAR_INLINE_PX;
              const ctx = canvas.getContext('2d');
              if (!ctx) {
                resolve(null);
                return;
              }
              const side = Math.min(img.naturalWidth || AVATAR_INLINE_PX, img.naturalHeight || AVATAR_INLINE_PX);
              const sx = ((img.naturalWidth || side) - side) / 2;
              const sy = ((img.naturalHeight || side) - side) / 2;
              ctx.drawImage(img, sx, sy, side, side, 0, 0, AVATAR_INLINE_PX, AVATAR_INLINE_PX);
              resolve(canvas.toDataURL('image/jpeg', 0.85));
            } catch {
              resolve(null);
            }
          };
          img.onerror = () => resolve(null);
          img.src = objectUrl;
        });
        if (dataUri) return dataUri;
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
      const fallbackBuf = await blob.arrayBuffer();
      const mime = (blob.type || 'image/jpeg').split(';')[0].trim();
      return `data:${mime};base64,${encode(fallbackBuf)}`;
    } catch {
      return null;
    }
  }

  const buffer = await response.arrayBuffer();
  const mime = (response.headers.get('content-type') || 'image/jpeg').split(';')[0].trim();
  if (!mime.startsWith('image/')) return null;
  return `data:${mime};base64,${encode(buffer)}`;
}

/**
 * Lets users customize and export a crisp 1080×1920 9:16 PNG recap card for
 * Instagram Stories, Messenger MyDay, or saving to their camera roll.
 */
export default function RecapStorySheet({
  visible,
  onClose,
  trip,
  members,
  expenses,
  settlements,
  itinerary,
  currency,
}: RecapStorySheetProps) {
  const svgRef = useRef<Svg | null>(null);
  const [theme, setTheme] = useState<StoryTheme>('midnight');
  const [showAmounts, setShowAmounts] = useState(true);
  const [showCrew, setShowCrew] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [avatarDataUris, setAvatarDataUris] = useState<Record<string, string>>({});

  const model = useMemo(
    () =>
      buildStoryRecapModel({
        trip,
        members,
        expenses,
        settlements,
        planCount: itinerary.length,
        showAmounts,
        showCrew,
        formatMoney: (amount) => formatMoney(amount, currency),
        formatDay,
        categoryLabel,
      }),
    [trip, members, expenses, settlements, itinerary.length, showAmounts, showCrew, currency],
  );

  const crewPhotosKey = useMemo(
    () => model.crew.map((member) => `${member.id}:${member.photoURL ?? ''}`).join('|'),
    [model.crew],
  );

  useEffect(() => {
    if (!visible) return;
    const targets = model.crew.filter((member) => Boolean(member.photoURL));
    if (targets.length === 0) return;

    let active = true;
    Promise.all(
      targets.map(async (member) => {
        const uri = await fetchAvatarDataUri(member.photoURL!, trip.id).catch(() => null);
        return [member.id, uri] as const;
      }),
    ).then((entries) => {
      if (!active) return;
      const next: Record<string, string> = {};
      for (const [id, uri] of entries) {
        if (uri) next[id] = uri;
      }
      setAvatarDataUris(next);
    });

    return () => {
      active = false;
    };
    // crewPhotosKey captures the exact visible member IDs and photo URLs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, crewPhotosKey, trip.id]);

  const renderPngBase64 = (): Promise<string> =>
    new Promise((resolve, reject) => {
      const node = svgRef.current as
        | (Svg & {
            toDataURL?: (
              cb: (data: string) => void,
              opts?: { width: number; height: number },
            ) => void;
          })
        | null;
      if (!node || typeof node.toDataURL !== 'function') {
        reject(new Error('Story preview is still loading. Please try again.'));
        return;
      }
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('Export timed out. Please try again.'));
        }
      }, 10000);

      try {
        node.toDataURL(
          (data: string) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (!data) {
              reject(new Error('Could not generate the story image.'));
              return;
            }
            resolve(data.replace(/^data:image\/png;base64,/, ''));
          },
          { width: STORY_WIDTH, height: STORY_HEIGHT },
        );
      } catch (err) {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      }
    });

  const handleExport = async (mode: 'share' | 'download' = 'share') => {
    if (exporting) return;
    setExporting(true);
    setError('');
    setNotice('');

    try {
      const base64 = await renderPngBase64();
      const bytes = new Uint8Array(decode(base64));
      const fileName = `tripsplit-${safeFileSlug(trip.name)}-${theme}-story.png`;

      if (Platform.OS === 'web') {
        const blob = new Blob([bytes], { type: 'image/png' });
        const nav = typeof navigator !== 'undefined' ? navigator : undefined;
        const WebFile = typeof window !== 'undefined' ? window.File : undefined;

        if (mode === 'share' && nav && WebFile && typeof nav.canShare === 'function') {
          const shareFile = new WebFile([blob], fileName, { type: 'image/png' });
          if (nav.canShare({ files: [shareFile] })) {
            try {
              await nav.share({
                files: [shareFile],
                title: `${trip.name} — TripSplit Recap`,
              });
              setNotice('Ready to post to your Story!');
              return;
            } catch (shareErr: any) {
              if (shareErr?.name === 'AbortError') return;
              // Fall through to direct download if browser share fails.
            }
          }
        }

        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = fileName;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setNotice('Recap image saved.');
        return;
      }

      const file = new File(Paths.cache, fileName);
      if (file.exists) file.delete();
      file.create();
      file.write(bytes);

      await Sharing.shareAsync(file.uri, {
        mimeType: 'image/png',
        UTI: 'public.png',
        dialogTitle: 'Share trip recap story',
      });
    } catch (err: any) {
      console.error('Story image export failed:', err);
      setError(err?.message || 'Could not export the story image. Please try again.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <BottomSheet
      visible={visible}
      title="Share recap image"
      onClose={() => {
        if (!exporting) onClose();
      }}
      footer={
        <View style={styles.footer}>
          {!!error && <Text style={styles.error}>{error}</Text>}
          {!!notice && !error && <Text style={styles.notice}>{notice}</Text>}
          <PrimaryButton
            title={exporting ? 'Preparing image…' : 'Share or save image'}
            onPress={() => void handleExport('share')}
            buttonColor={BrandColors.base50}
            textColor={BrandColors.onBrand}
            borderColor={BrandColors.base50}
            borderWidth={0}
            disabled={exporting}
          />
          {Platform.OS === 'web' && (
            <Pressable
              style={({ pressed }) => [styles.downloadLink, pressed && styles.pressed]}
              onPress={() => void handleExport('download')}
              disabled={exporting}
              accessibilityRole="button"
            >
              <Download size={14} color={BrandColors.secondary} />
              <Text style={styles.downloadLinkText}>Download image</Text>
            </Pressable>
          )}
        </View>
      }
    >
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        {/* Story Preview */}
        <View style={styles.previewWrap}>
          <View style={styles.previewFrame}>
            <RecapStoryCard
              ref={svgRef}
              model={model}
              theme={theme}
              showAmounts={showAmounts}
              showCrew={showCrew}
              avatarDataUris={avatarDataUris}
              width={PREVIEW_W}
              height={PREVIEW_H}
            />
          </View>
          <Text style={styles.previewCaption}>Ready to save or post to your stories</Text>
        </View>

        {/* Style selector */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Style</Text>
          <View style={styles.themeRow}>
            {THEMES.map((item) => {
              const active = theme === item.key;
              return (
                <Pressable
                  key={item.key}
                  onPress={() => setTheme(item.key)}
                  style={[styles.themeChip, active && styles.themeChipActive]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                >
                  <View
                    style={[
                      styles.swatch,
                      { backgroundColor: item.swatch, borderColor: item.ring },
                    ]}
                  />
                  <Text
                    style={[styles.themeText, active && styles.themeTextActive]}
                    numberOfLines={1}
                  >
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Flex / privacy toggles */}
        <View style={styles.toggleCard}>
          <View style={styles.toggleRow}>
            <View style={styles.toggleInfo}>
              <Text style={styles.toggleTitle}>Show exact amounts</Text>
              <Text style={styles.toggleHint}>
                Turn off to hide amounts before sharing
              </Text>
            </View>
            <Switch
              value={showAmounts}
              onValueChange={setShowAmounts}
              trackColor={{ false: BrandColors.border, true: BrandColors.base400 }}
              thumbColor={showAmounts ? BrandColors.base50 : BrandColors.background}
              {...({ activeThumbColor: BrandColors.base50 } as object)}
            />
          </View>

          <View style={styles.divider} />

          <View style={styles.toggleRow}>
            <View style={styles.toggleInfo}>
              <Text style={styles.toggleTitle}>Show trip members</Text>
              <Text style={styles.toggleHint}>
                Include member photos and top payer
              </Text>
            </View>
            <Switch
              value={showCrew}
              onValueChange={setShowCrew}
              trackColor={{ false: BrandColors.border, true: BrandColors.base400 }}
              thumbColor={showCrew ? BrandColors.base50 : BrandColors.background}
              {...({ activeThumbColor: BrandColors.base50 } as object)}
            />
          </View>
        </View>
      </ScrollView>
    </BottomSheet>
  );
}

const styles = themedStyles(() => ({
  scroll: {
    gap: Spacing.three,
    paddingBottom: Spacing.three,
  },
  previewWrap: {
    alignItems: 'center',
    gap: Spacing.two,
  },
  previewFrame: {
    width: PREVIEW_W,
    height: PREVIEW_H,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: '#0C0C0F',
    borderWidth: 2,
    borderColor: BrandColors.border,
  },
  previewCaption: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 11,
    color: BrandColors.secondary,
    textAlign: 'center',
  },
  section: {
    gap: Spacing.two,
  },
  sectionLabel: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 12,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    color: BrandColors.secondary,
  },
  themeRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  themeChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: BrandColors.border,
    backgroundColor: BrandColors.surfaceAlt,
  },
  themeChipActive: {
    borderColor: BrandColors.base50,
    backgroundColor: BrandColors.background,
  },
  swatch: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    flexShrink: 0,
  },
  themeText: {
    fontFamily: 'PlusJakartaSans-SemiBold',
    fontSize: 11,
    color: BrandColors.secondary,
    flexShrink: 1,
  },
  themeTextActive: {
    color: BrandColors.primary,
    fontFamily: 'PlusJakartaSans-Bold',
  },
  toggleCard: {
    backgroundColor: BrandColors.surfaceAlt,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 14,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    gap: Spacing.two,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: 2,
  },
  toggleInfo: {
    flex: 1,
    gap: 2,
  },
  toggleTitle: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 13,
    color: BrandColors.primary,
  },
  toggleHint: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 11,
    color: BrandColors.secondary,
  },
  divider: {
    height: 1,
    backgroundColor: BrandColors.border,
  },
  footer: {
    gap: Spacing.two,
  },
  downloadLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 6,
  },
  downloadLinkText: {
    fontFamily: 'PlusJakartaSans-Medium',
    fontSize: 12,
    color: BrandColors.secondary,
  },
  error: {
    fontFamily: 'PlusJakartaSans-Medium',
    fontSize: 12,
    color: BrandColors.error,
    textAlign: 'center',
  },
  notice: {
    fontFamily: 'PlusJakartaSans-Medium',
    fontSize: 12,
    color: BrandColors.success,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.72,
  },
}));
