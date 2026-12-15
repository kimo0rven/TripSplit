import TabSlider from '@/components/ui/tab-slider';
import { BrandColors, Spacing } from '@/constants/theme';
import { Wallet } from 'lucide-react-native';
import { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { themedStyles } from '@/constants/themed-styles';

/**
 * How the money moves, as tabs: cash in hand, or a transfer to one of the
 * payee's own accounts (their "How to pay me").
 */
export type MethodKey = 'cash' | 'transfer';

const TABS = [
  { key: 'cash' as MethodKey, label: 'Cash' },
  { key: 'transfer' as MethodKey, label: 'Transfer' },
];

interface PaymentMethodCardProps {
  method: MethodKey;
  onMethod: (method: MethodKey) => void;
  /** The payee's accounts, shown under Transfer. */
  accounts?: ReactNode;
  /** "Kim", or "you": who is being paid. */
  payeeLabel: string;
  /** Editing a payment that was already made. */
  editing: boolean;
  payerLabel: string;
}

/**
 * How the money moves. Its own card, so it stands apart from the plain fields
 * around it.
 */
export function PaymentMethodCard({
  method,
  onMethod,
  editing,
  payerLabel,
  accounts,
  payeeLabel,
}: PaymentMethodCardProps) {
  const payerIsYou = payerLabel === 'You';

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.badge}>
          <Wallet size={18} color={BrandColors.onBrand} strokeWidth={2.2} />
        </View>
        <View style={styles.heading}>
          <Text style={styles.title}>Payment method</Text>
          <Text style={styles.subtitle}>How is this being paid?</Text>
        </View>
      </View>

      <TabSlider items={TABS} value={method} onChange={onMethod} />

      {method === 'transfer' ? (
        <>
          <Text style={styles.note}>
            {editing
              ? `Which of ${payeeLabel === 'you' ? 'your' : `${payeeLabel}’s`} accounts it went to.`
              : payerIsYou
                ? `Send it to one of ${payeeLabel}’s accounts, pick the one you used, and add a screenshot below as proof.`
                : `Pick which of ${payeeLabel === 'you' ? 'your' : `${payeeLabel}’s`} accounts ${payerLabel} sent it to.`}
          </Text>
          {accounts}
        </>
      ) : (
        <Text style={styles.note}>
          Handed over in person. Tap Record payment once the cash has changed hands.
        </Text>
      )}
    </View>
  );
}

const styles = themedStyles(() => ({
  card: {
    gap: Spacing.three,
    padding: Spacing.three,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: BrandColors.base50,
    backgroundColor: BrandColors.warningBg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  badge: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BrandColors.base50,
  },
  heading: {
    flex: 1,
    gap: 1,
  },
  title: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 15,
    color: BrandColors.heading,
  },
  subtitle: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 12,
    color: BrandColors.secondary,
  },
  note: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 12,
    lineHeight: 17,
    color: BrandColors.primary,
  },
}));
