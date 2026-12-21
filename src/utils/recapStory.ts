/**
 * Pure view-model builder for the 9:16 Trip Recap Story export image.
 *
 * Kept free of React/Expo imports so all layout limits, category rollups,
 * privacy modes (hiding exact amounts / crew names), and edge cases are
 * directly unit-testable with `node --test`.
 */

export type StoryTheme = 'midnight' | 'boarding' | 'sunset';

export interface StoryMemberLike {
  id: string;
  fullname?: string;
  photoURL?: string;
}

export interface StoryExpenseLike {
  id: string;
  title: string;
  amount: number;
  category?: string;
  spentOn: string;
  paidBy?: Record<string, number>;
  shares?: Record<string, number>;
}

export interface StorySettlementLike {
  from: string;
  to: string;
  amount: number;
  status?: string;
}

export interface StoryTripLike {
  name: string;
  startDate?: string;
  endDate?: string;
}

export interface StoryCrewBadge {
  id: string;
  firstName: string;
  initial: string;
  photoURL?: string;
  bg: string;
  fg: string;
}

export interface StoryCategorySlice {
  key: string;
  label: string;
  amount: number;
  amountText: string;
  pct: number;
  color: string;
}

export interface StoryHighlightCard {
  kicker: string;
  emoji: string;
  accent: string;
  title: string;
  sub: string;
}

export interface StoryRecapModel {
  tripTitle: string;
  tripTitleUpper: string;
  dateRange: string;
  days: number | null;
  memberCount: number;
  expenseCount: number;
  planCount: number;
  totalSpentText: string;
  perPersonText: string;
  balanced: boolean;
  statusLabel: string;
  crew: StoryCrewBadge[];
  extraCrew: number;
  crewSummary: string;
  heroKicker: string;
  heroValue: string;
  heroMeta: string;
  categories: StoryCategorySlice[];
  highlights: StoryHighlightCard[];
}

export interface BuildStoryInput {
  trip: StoryTripLike;
  members: StoryMemberLike[];
  expenses: StoryExpenseLike[];
  settlements: StorySettlementLike[];
  planCount: number;
  showAmounts: boolean;
  showCrew: boolean;
  formatMoney: (amount: number) => string;
  formatDay: (day: string) => string;
  categoryLabel: (key: string) => string;
}

const CREW_PALETTE: { bg: string; fg: string }[] = [
  { bg: '#FEBB1B', fg: '#1A1A1A' },
  { bg: '#4CC27F', fg: '#0B2416' },
  { bg: '#6AA6F5', fg: '#0C1E38' },
  { bg: '#B794F4', fg: '#1E1136' },
  { bg: '#F07171', fg: '#2E0E0E' },
];

const CATEGORY_COLORS: Record<string, string> = {
  food: '#FEBB1B',
  grocery: '#34D399',
  snacks: '#F6AD55',
  drinks: '#F687B3',
  stay: '#9B87F5',
  rent: '#A78BFA',
  activity: '#4CC27F',
  tickets: '#2DD4BF',
  games: '#38B2AC',
  transport: '#4EA1FF',
  flight: '#60A5FA',
  fuel: '#63B3ED',
  shopping: '#F07171',
  souvenir: '#FB7185',
  other: '#9CA3AF',
};

const FALLBACK_SLICE_COLORS = [
  '#FEBB1B',
  '#34D399',
  '#4EA1FF',
  '#F07171',
  '#9B87F5',
  '#F6AD55',
  '#F687B3',
  '#2DD4BF',
];

export const clipText = (text: string, maxChars: number): string => {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;
  return clean.slice(0, Math.max(1, maxChars - 1)).trimEnd() + '…';
};

const cents = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};

const countsSettlement = (s: StorySettlementLike) =>
  !['pending', 'declined', 'rejected'].includes(String(s.status ?? ''));

const dayCountBetween = (start?: string, end?: string): number | null => {
  if (!start || !end) return null;
  const a = Date.parse(`${start}T00:00:00Z`);
  const b = Date.parse(`${end}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const days = Math.round((b - a) / 86_400_000) + 1;
  return days > 0 ? days : null;
};

/** Builds a clean, overflow-safe data model ready to paint onto a 1080×1920 story card. */
export function buildStoryRecapModel(input: BuildStoryInput): StoryRecapModel {
  const {
    trip,
    members,
    expenses,
    settlements,
    planCount,
    showAmounts,
    showCrew,
    formatMoney,
    formatDay,
    categoryLabel,
  } = input;

  const totalCents = expenses.reduce((sum, e) => sum + cents(e.amount), 0);
  const totalSpent = totalCents / 100;
  const memberCount = Math.max(1, members.length);
  const perPerson = totalSpent / memberCount;
  const days = dayCountBetween(trip.startDate, trip.endDate);

  // Format date range cleanly in uppercase for editorial kickers.
  const dateRange = (() => {
    if (!trip.startDate) return 'TRIP RECAP';
    const startLabel = formatDay(trip.startDate);
    if (trip.endDate && trip.endDate !== trip.startDate) {
      return `${startLabel} – ${formatDay(trip.endDate)}`.toUpperCase();
    }
    return startLabel.toUpperCase();
  })();

  // Who paid upfront for expenses (not settlements) and exact net balances to know if squared up.
  const paidByMember = new Map<string, number>();
  const netByMember = new Map<string, number>();
  members.forEach((m) => netByMember.set(m.id, 0));

  for (const expense of expenses) {
    for (const [id, amt] of Object.entries(expense.paidBy ?? {})) {
      const c = cents(amt);
      paidByMember.set(id, (paidByMember.get(id) ?? 0) + c);
      netByMember.set(id, (netByMember.get(id) ?? 0) + c);
    }
    for (const [id, amt] of Object.entries(expense.shares ?? {})) {
      const c = cents(amt);
      netByMember.set(id, (netByMember.get(id) ?? 0) - c);
    }
  }
  for (const s of settlements) {
    if (!countsSettlement(s)) continue;
    const c = cents(s.amount);
    netByMember.set(s.from, (netByMember.get(s.from) ?? 0) + c);
    netByMember.set(s.to, (netByMember.get(s.to) ?? 0) - c);
  }

  let unsettledCents = 0;
  for (const net of netByMember.values()) {
    if (net > 0) unsettledCents += net;
  }
  const balanced = unsettledCents <= 1;

  // Crew badges (up to 5 avatars shown).
  const firstNameOf = (id: string) => {
    const found = members.find((m) => m.id === id)?.fullname?.trim();
    return found ? found.split(/\s+/)[0] : 'Someone';
  };
  const crewAll: StoryCrewBadge[] = members.map((m, idx) => {
    const first = m.fullname?.trim().split(/\s+/)[0] || 'Friend';
    const colors = CREW_PALETTE[idx % CREW_PALETTE.length];
    return {
      id: m.id,
      firstName: clipText(first, 10),
      initial: first.charAt(0).toUpperCase() || '?',
      photoURL: m.photoURL || undefined,
      bg: colors.bg,
      fg: colors.fg,
    };
  });
  const crew = crewAll.slice(0, 5);
  const extraCrew = Math.max(0, crewAll.length - crew.length);

  // Category slices (top 3 + bundled Other when > 4, percentages normalized to sum to 100).
  const byCategory = new Map<string, number>();
  for (const expense of expenses) {
    const key = expense.category || 'other';
    byCategory.set(key, (byCategory.get(key) ?? 0) + cents(expense.amount));
  }
  const sortedCats = Array.from(byCategory.entries())
    .filter(([, c]) => c > 0)
    .sort((a, b) => b[1] - a[1]);

  let groupedCats = sortedCats;
  if (sortedCats.length > 4) {
    const top3 = sortedCats.slice(0, 3);
    const restCents = sortedCats.slice(3).reduce((sum, [, c]) => sum + c, 0);
    groupedCats = [...top3, ['other', restCents]];
  }

  const rawPcts = groupedCats.map(([, c]) =>
    totalCents > 0 ? Math.max(1, Math.round((c / totalCents) * 100)) : 0,
  );
  if (rawPcts.length > 0 && totalCents > 0) {
    const diff = 100 - rawPcts.reduce((a, b) => a + b, 0);
    rawPcts[0] = Math.max(1, rawPcts[0] + diff);
  }

  const usedColors = new Set<string>();
  const categories: StoryCategorySlice[] = groupedCats.map(([key, c], idx) => {
    const preferred = CATEGORY_COLORS[key];
    const color =
      preferred && !usedColors.has(preferred)
        ? preferred
        : (FALLBACK_SLICE_COLORS.find((swatch) => !usedColors.has(swatch)) ??
          FALLBACK_SLICE_COLORS[idx % FALLBACK_SLICE_COLORS.length]);
    usedColors.add(color);
    return {
      key,
      label: clipText(categoryLabel(key), 14),
      amount: c / 100,
      amountText: formatMoney(c / 100),
      pct: rawPcts[idx] ?? 0,
      color,
    };
  });

  // Highlights (4 bento cards, always populated cleanly).
  const topPayerEntry = Array.from(paidByMember.entries()).sort((a, b) => b[1] - a[1])[0];
  const topPayerPct =
    topPayerEntry && totalCents > 0 ? Math.round((topPayerEntry[1] / totalCents) * 100) : 0;

  const biggestExpense = [...expenses].sort((a, b) => cents(b.amount) - cents(a.amount))[0] ?? null;

  const spendByDay = new Map<string, { cents: number; count: number }>();
  for (const e of expenses) {
    const prev = spendByDay.get(e.spentOn) ?? { cents: 0, count: 0 };
    spendByDay.set(e.spentOn, { cents: prev.cents + cents(e.amount), count: prev.count + 1 });
  }
  const busiestDay = Array.from(spendByDay.entries()).sort((a, b) => b[1].cents - a[1].cents)[0];

  const sponsorCard: StoryHighlightCard = topPayerEntry && topPayerEntry[1] > 0
    ? {
        kicker: 'THE SPONSOR',
        emoji: '★',
        accent: '#FEBB1B',
        title: showCrew ? clipText(firstNameOf(topPayerEntry[0]), 14) : 'Group MVP',
        sub: showAmounts
          ? `${formatMoney(topPayerEntry[1] / 100)} upfront`
          : `${topPayerPct}% of bills paid`,
      }
    : {
        kicker: 'THE SQUAD',
        emoji: '★',
        accent: '#FEBB1B',
        title: `${memberCount} ${memberCount === 1 ? 'Traveler' : 'Friends'}`,
        sub: days ? `${days} ${days === 1 ? 'day' : 'days'} together` : 'Memories locked in',
      };

  const splurgeCard: StoryHighlightCard = biggestExpense
    ? {
        kicker: 'BIGGEST SPLURGE',
        emoji: '◆',
        accent: '#9B87F5',
        title: clipText(biggestExpense.title, 18),
        sub: showAmounts
          ? formatMoney(biggestExpense.amount)
          : `Top ${categoryLabel(biggestExpense.category || 'other').toLowerCase()}`,
      }
    : {
        kicker: 'PLANS MADE',
        emoji: '◆',
        accent: '#9B87F5',
        title: `${planCount} ${planCount === 1 ? 'Plan' : 'Plans'}`,
        sub: 'Itinerary checked off',
      };

  const dayCard: StoryHighlightCard = busiestDay
    ? {
        kicker: 'WILDEST DAY',
        emoji: '▲',
        accent: '#FF7A59',
        title: clipText(formatDay(busiestDay[0]).replace(/,\s*\d{4}$/, ''), 14),
        sub: showAmounts
          ? `${formatMoney(busiestDay[1].cents / 100)} spent`
          : `${busiestDay[1].count} ${busiestDay[1].count === 1 ? 'expense' : 'expenses'} logged`,
      }
    : {
        kicker: 'EXPENSES',
        emoji: '▲',
        accent: '#FF7A59',
        title: `${expenses.length} Logged`,
        sub: 'Split with zero hassle',
      };

  const statusCard: StoryHighlightCard = balanced
    ? {
        kicker: 'CREW STATUS',
        emoji: '✓',
        accent: '#4CC27F',
        title: 'All Squared Up',
        sub: `${memberCount} of ${memberCount} settled`,
      }
    : {
        kicker: 'CREW STATUS',
        emoji: '●',
        accent: '#F5A75E',
        title: 'Settling Up',
        sub: showAmounts ? `${formatMoney(unsettledCents / 100)} left` : 'Almost squared up',
      };

  const totalSpentText = formatMoney(totalSpent);
  const perPersonText = formatMoney(perPerson);

  const metaBits: string[] = [];
  if (days) metaBits.push(`${days} ${days === 1 ? 'day' : 'days'}`);
  metaBits.push(`${memberCount} ${memberCount === 1 ? 'friend' : 'friends'}`);
  if (planCount > 0) metaBits.push(`${planCount} ${planCount === 1 ? 'plan' : 'plans'}`);

  const heroKicker = showAmounts ? 'TOTAL TRIP SPEND' : 'THE TRIP IN NUMBERS';
  const heroValue = showAmounts
    ? totalSpentText
    : days
      ? `${days} ${days === 1 ? 'DAY' : 'DAYS'}`
      : `${expenses.length} MOMENTS`;
  const heroMeta = showAmounts
    ? `${perPersonText} / person  ·  ${expenses.length} ${expenses.length === 1 ? 'expense' : 'expenses'}${days ? `  ·  ${days}d` : ''}`
    : `${expenses.length} shared ${expenses.length === 1 ? 'expense' : 'expenses'}${planCount > 0 ? `  ·  ${planCount} plans` : ''}  ·  ${balanced ? '100% settled' : 'in progress'}`;

  const cleanTitle = clipText(trip.name || 'Our Trip', 20);

  return {
    tripTitle: cleanTitle,
    tripTitleUpper: clipText((trip.name || 'OUR TRIP').toUpperCase(), 19),
    dateRange,
    days,
    memberCount,
    expenseCount: expenses.length,
    planCount,
    totalSpentText,
    perPersonText,
    balanced,
    statusLabel: balanced ? 'ALL SQUARED UP ✓' : 'SETTLING UP',
    crew,
    extraCrew,
    crewSummary: metaBits.join(' · '),
    heroKicker,
    heroValue,
    heroMeta,
    categories,
    highlights: [sponsorCard, splurgeCard, dayCard, statusCard],
  };
}
