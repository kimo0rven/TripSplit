import { HelperText, SectionTitle } from '@/components/ui/card';
import EmptyState from '@/components/ui/empty-state';
import ExpenseCards from '@/components/trip/expense-cards';
import { BrandColors, Spacing } from '@/constants/theme';
import { Expense } from '@/types/expenses';
import { TripMember } from '@/types/trips';
import { ChevronRight, Receipt, ShoppingBag } from 'lucide-react-native';
import { Pressable, Text, View } from 'react-native';
import { themedStyles } from '@/constants/themed-styles';

/** How many expenses the trip page itself lists before "View all". */
export const RECENT_EXPENSE_LIMIT = 3;

interface ExpensesTabProps {
  expenses: Expense[];
  members: TripMember[];
  currency: string;
  currentUserId: string;
  /** Left out on a closed trip, which takes no new expenses. */
  onAdd?: () => void;
  /** Opens the page listing every expense of the trip. */
  onViewAll: () => void;
  /** Opens the "Items you paid" page filtered to this trip. */
  onViewPaidItems?: () => void;
  /** Number of paid items (direct + settled) for the current user in this trip. */
  paidItemsCount?: number;
  /** Opens the sheet holding one expense's full detail. */
  onOpenExpense: (expense: Expense) => void;
  /** Saves a reaction someone tapped on an expense card. */
  onReact?: (expenseId: string, reactions: Record<string, string[]>) => void;
}

export default function ExpensesTab({
  expenses,
  members,
  currency,
  currentUserId,
  onAdd,
  onViewAll,
  onViewPaidItems,
  paidItemsCount,
  onOpenExpense,
  onReact,
}: ExpensesTabProps) {
  // Newest first, then only the first few. The rest live on their own page.
  const recent = expenses.slice(0, RECENT_EXPENSE_LIMIT);

  return (
    <View style={styles.wrap}>
      <SectionTitle
        right={
          // Plain blue text, not a button: adding an expense is the floating
          // button's job, so this is only a quiet way to see the rest.
          // Shown whenever there is at least one expense, so it does not
          // flicker in and out as the list grows past five.
          expenses.length > 0 ? (
            <Pressable onPress={onViewAll} hitSlop={8} accessibilityRole="link">
              <Text style={styles.viewAllLink}>View All</Text>
            </Pressable>
          ) : null
        }
      >
        Expenses
      </SectionTitle>

      {expenses.length === 0 ? (
        <EmptyState
          icon={Receipt}
          title="No expenses yet"
          message="Add the first one, then anyone in the trip can see who paid and who owes what."
          actionLabel={onAdd ? 'Add expense' : undefined}
          onAction={onAdd}
        />
      ) : (
        <>
          {!!onViewPaidItems && (
            <Pressable
              style={({ pressed }) => [styles.paidShortcut, pressed && styles.pressed]}
              onPress={onViewPaidItems}
              accessibilityRole="link"
            >
              <View style={styles.paidIcon}>
                <ShoppingBag size={15} color={BrandColors.info} />
              </View>
              <Text style={styles.paidText} numberOfLines={1}>
                {paidItemsCount && paidItemsCount > 0
                  ? `View all paid items (${paidItemsCount})`
                  : 'View items you paid'}
              </Text>
              <ChevronRight size={16} color={BrandColors.secondary} />
            </Pressable>
          )}

          <ExpenseCards
            expenses={recent}
            members={members}
            currency={currency}
            currentUserId={currentUserId}
            canChange={() => true}
            onPress={onOpenExpense}
            onReact={onReact}
          />

          <HelperText>
            Anyone in this trip can edit or delete an expense, and every change is kept in its edit
            log.
          </HelperText>
        </>
      )}
    </View>
  );
}

const styles = themedStyles(() => ({
  wrap: {
    gap: Spacing.three,
  },
  viewAllLink: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 13,
    color: BrandColors.info,
  },
  paidShortcut: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    backgroundColor: BrandColors.surfaceAlt,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 14,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  paidIcon: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: BrandColors.infoBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paidText: {
    flex: 1,
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 13,
    color: BrandColors.primary,
  },
  pressed: { opacity: 0.78 },
}));
