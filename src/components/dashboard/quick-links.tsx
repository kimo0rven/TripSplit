import { BrandColors, Spacing } from '@/constants/theme';
import { BarChart3, ChevronRight, Receipt, ShoppingBag } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { themedStyles } from '@/constants/themed-styles';

export default function QuickLinks() {
  const router = useRouter();
  const items = [
    { label: 'Payment history', Icon: Receipt, href: '/profile/payments' },
    { label: 'Statistics', Icon: BarChart3, href: '/profile/statistics' },
  ];
  return (
    <View style={styles.wrap}>
      <Pressable
        style={({ pressed }) => [styles.featured, pressed && styles.pressed]}
        onPress={() => router.push('/profile/paid-items' as any)}
        accessibilityRole="link"
      >
        <View style={styles.featuredIcon}>
          <ShoppingBag size={18} color={BrandColors.info} />
        </View>
        <View style={styles.featuredText}>
          <Text style={styles.featuredTitle}>Items you paid</Text>
          <Text style={styles.featuredHint}>View every expense & receipt item you paid for</Text>
        </View>
        <ChevronRight size={16} color={BrandColors.secondary} />
      </Pressable>

      <View style={styles.row}>
        {items.map(({ label, Icon, href }) => (
          <Pressable
            key={label}
            style={({ pressed }) => [styles.link, pressed && styles.pressed]}
            onPress={() => router.push(href as any)}
            accessibilityRole="link"
          >
            <Icon size={16} color={BrandColors.primary} />
            <Text style={styles.text}>{label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = themedStyles(() => ({
  wrap: { gap: Spacing.two },
  featured: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    backgroundColor: BrandColors.surfaceAlt,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 15,
    padding: Spacing.three,
  },
  featuredIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: BrandColors.infoBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featuredText: { flex: 1, gap: 2 },
  featuredTitle: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 14,
    color: BrandColors.primary,
  },
  featuredHint: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 12,
    color: BrandColors.secondary,
  },
  pressed: { opacity: 0.78 },
  row: { flexDirection: 'row', gap: Spacing.two },
  link: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 14,
    paddingVertical: Spacing.three,
  },
  text: { fontFamily: 'PlusJakartaSans-Medium', fontSize: 13, color: BrandColors.primary },
}));
