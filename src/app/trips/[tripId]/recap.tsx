import ScreenHeader from '@/components/ui/screen-header';
import { useSafeBack } from '@/hooks/use-safe-back';
import ErrorState from '@/components/ui/error-state';
import ListSkeleton from '@/components/ui/list-skeleton';
import ExportButtons from '@/components/trip/export-buttons';
import RecapStorySheet from '@/components/trip/recap-story-sheet';
import TripRecap from '@/components/trip/trip-recap';
import { BrandColors, MaxContentWidth, Spacing } from '@/constants/theme';
import { fetchExpenses } from '@/services/Firebase/expenseService';
import { fetchItinerary } from '@/services/Firebase/itineraryService';
import { fetchSettlements } from '@/services/Firebase/settlementService';
import { fetchTrip } from '@/services/Firebase/tripService';
import { Expense, ItineraryItem, Settlement } from '@/types/expenses';
import { Trip, TripMember } from '@/types/trips';
import { shortName } from '@/utils/format';
import { useLocalSearchParams } from 'expo-router';
import { Share2, Sparkles } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, RefreshControl, Text, View } from 'react-native';
import { themedStyles } from '@/constants/themed-styles';

/**
 * The story of a finished trip, on a page of its own.
 *
 * Kept separate from the trip screen so it can be opened from a link and read
 * top to bottom, instead of sitting buried under the expense list.
 */
export default function TripRecapScreen() {
  const { tripId } = useLocalSearchParams<{ tripId: string }>();
  const goBack = useSafeBack(tripId ? `/trips/${tripId}` : '/dashboard');

  const [trip, setTrip] = useState<Trip | null>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [itinerary, setItinerary] = useState<ItineraryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [storyOpen, setStoryOpen] = useState(false);

  const load = useCallback(async () => {
    if (!tripId) {
      setError('This trip could not be found.');
      setLoading(false);
      return;
    }

    try {
      setError('');
      const [tripData, expenseData, settlementData, planData] = await Promise.all([
        fetchTrip(tripId),
        fetchExpenses(tripId),
        fetchSettlements(tripId),
        fetchItinerary(tripId),
      ]);
      if (tripData) setTrip(tripData);
      setExpenses(expenseData);
      setSettlements(settlementData);
      setItinerary(planData);
    } catch (err) {
      console.error('Failed to load the recap:', err);
      setError('Could not load this trip recap.');
    } finally {
      setLoading(false);
    }
  }, [tripId]);

  useEffect(() => {
    load();
  }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  const members: TripMember[] = useMemo(() => Object.values(trip?.members ?? {}), [trip]);
  const currency = trip?.currency || 'PHP';
  const hasRecapContent = expenses.length > 0 || itinerary.length > 0;

  return (
    <View style={styles.flex}>
      <ScreenHeader
        title="Trip recap"
        subtitle={trip ? shortName(trip.name) : undefined}
        onBack={goBack}
        right={
          trip && hasRecapContent ? (
            <Pressable
              onPress={() => setStoryOpen(true)}
              hitSlop={8}
              style={({ pressed }) => [styles.headerShare, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Share story image"
            >
              <Share2 size={18} color={BrandColors.primary} />
            </Pressable>
          ) : undefined
        }
      />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <View style={styles.container}>
          {loading ? (
            <ListSkeleton rows={4} rowHeight={90} />
          ) : error ? (
            <ErrorState message={error} onRetry={load} />
          ) : trip ? (
            <>
              {hasRecapContent && (
                <Pressable
                  style={({ pressed }) => [styles.storyCta, pressed && styles.pressed]}
                  onPress={() => setStoryOpen(true)}
                  accessibilityRole="button"
                >
                  <View style={styles.storyCtaIcon}>
                    <Sparkles size={18} color={BrandColors.base50} />
                  </View>
                  <View style={styles.storyCtaText}>
                    <Text style={styles.storyCtaTitle}>Share recap image</Text>
                    <Text style={styles.storyCtaHint}>
                      Turn your trip into a shareable card
                    </Text>
                  </View>
                  <Share2 size={16} color={BrandColors.onBrand} />
                </Pressable>
              )}

              <TripRecap
                trip={trip}
                members={members}
                expenses={expenses}
                settlements={settlements}
                itinerary={itinerary}
                currency={currency}
              />
              {/* The end of a trip is when people want it on paper. */}
              <ExportButtons
                data={{ tripName: trip.name, currency, members, expenses, settlements }}
              />
            </>
          ) : null}
        </View>
      </ScrollView>

      {trip && hasRecapContent && (
        <RecapStorySheet
          visible={storyOpen}
          onClose={() => setStoryOpen(false)}
          trip={trip}
          members={members}
          expenses={expenses}
          settlements={settlements}
          itinerary={itinerary}
          currency={currency}
        />
      )}
    </View>
  );
}

const styles = themedStyles(() => ({
  flex: {
    flex: 1,
    backgroundColor: BrandColors.background,
  },
  header: {
    paddingTop: 40,
    paddingHorizontal: 25,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  backWrapper: {
    position: 'absolute',
    left: 15,
    top: 34,
    zIndex: 1,
  },
  headerTitle: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 20,
    color: BrandColors.primary,
  },
  headerSub: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 12,
    color: BrandColors.secondary,
  },
  scrollContent: {
    paddingBottom: 60,
  },
  container: {
    paddingTop: Spacing.four,
    paddingHorizontal: 25,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  headerShare: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BrandColors.surfaceAlt,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  storyCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    backgroundColor: BrandColors.base50,
    borderRadius: 18,
    padding: Spacing.three,
  },
  storyCtaIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: BrandColors.onBrand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  storyCtaText: {
    flex: 1,
    gap: 2,
  },
  storyCtaTitle: {
    fontFamily: 'PlusJakartaSans-ExtraBold',
    fontSize: 15,
    color: BrandColors.onBrand,
  },
  storyCtaHint: {
    fontFamily: 'PlusJakartaSans-Medium',
    fontSize: 12,
    color: BrandColors.onBrand,
    opacity: 0.85,
  },
  pressed: {
    opacity: 0.8,
  },
}));
