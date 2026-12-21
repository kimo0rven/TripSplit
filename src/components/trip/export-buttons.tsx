import { BrandColors, Spacing } from '@/constants/theme';
import { ExportData, exportTripCsv, exportTripPdf } from '@/services/export/tripExport';
import { FileSpreadsheet, FileText } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { themedStyles } from '@/constants/themed-styles';

/** Two buttons that download or save the trip's expenses, payments and balances. */
export default function ExportButtons({ data }: { data: ExportData }) {
  const [busy, setBusy] = useState<'csv' | 'pdf' | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    },
    [],
  );

  const run = async (kind: 'csv' | 'pdf') => {
    if (busy) return;
    setError('');
    setNotice('');
    setBusy(kind);
    try {
      const result = await (kind === 'csv' ? exportTripCsv(data) : exportTripPdf(data));
      if (result.status === 'downloaded' || result.status === 'saved') {
        const label =
          result.status === 'downloaded'
            ? `Downloaded ${result.fileName}`
            : `Saved ${result.fileName}`;
        setNotice(label);
        if (noticeTimer.current) clearTimeout(noticeTimer.current);
        noticeTimer.current = setTimeout(() => {
          noticeTimer.current = null;
          setNotice('');
        }, 4500);
      }
    } catch (err) {
      console.error('Export failed:', err);
      setError('Could not export this trip. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <Pressable style={styles.button} onPress={() => run('csv')} disabled={!!busy}>
          <FileSpreadsheet size={16} color={BrandColors.primary} />
          <Text style={styles.text}>{busy === 'csv' ? 'Exporting…' : 'Export CSV'}</Text>
        </Pressable>
        <Pressable style={styles.button} onPress={() => run('pdf')} disabled={!!busy}>
          <FileText size={16} color={BrandColors.primary} />
          <Text style={styles.text}>{busy === 'pdf' ? 'Exporting…' : 'Export PDF'}</Text>
        </Pressable>
      </View>
      {!!error && <Text style={styles.error}>{error}</Text>}
      {!!notice && !error && <Text style={styles.notice}>{notice}</Text>}
    </View>
  );
}

const styles = themedStyles(() => ({
  wrap: { gap: Spacing.one },
  row: { flexDirection: 'row', gap: Spacing.two },
  button: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 12,
    paddingVertical: Spacing.three,
    backgroundColor: BrandColors.surfaceAlt,
  },
  text: { fontFamily: 'PlusJakartaSans-Medium', fontSize: 13, color: BrandColors.primary },
  error: { fontFamily: 'PlusJakartaSans-Regular', fontSize: 12, color: BrandColors.error },
  notice: { fontFamily: 'PlusJakartaSans-Medium', fontSize: 12, color: BrandColors.success },
}));
