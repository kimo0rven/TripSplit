import ScreenHeader from '@/components/ui/screen-header';
import { useSafeBack } from '@/hooks/use-safe-back';
import PrimaryButton from '@/components/Button/primary-button';
import BottomSheet from '@/components/ui/bottom-sheet';
import { HelperText } from '@/components/ui/card';
import ImageCropModal from '@/components/ui/image-crop-modal';
import TabSlider from '@/components/ui/tab-slider';
import { TextField } from '@/components/ui/text-input-field';
import { BrandColors, MaxContentWidth, Spacing } from '@/constants/theme';
import { themedStyles } from '@/constants/themed-styles';
import {
  fetchMyPayDetails,
  saveMyPayDetails,
  uploadPayQr,
} from '@/services/Firebase/payDetailsService';
import { useAuth } from '@/services/Firebase/useAuth';
import { newId } from '@/services/offline/offlineStore';
import { pickImage } from '@/utils/imagePicker';
import {
  formatPayNumber,
  PAY_KINDS,
  PayKind,
  PayMethod,
  payMethodProblem,
  payMethodTitle,
} from '@/utils/payDetails';
import * as Clipboard from 'expo-clipboard';
import SmartImage from '@/components/ui/smart-image';
import { Check, Copy, Crop, ImagePlus, Pencil, Trash2, Wallet } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';

const blank = (name: string): PayMethod => ({
  id: newId(),
  kind: 'gcash',
  accountName: name,
  number: '',
});

type CropRequest =
  | { uri: string; target: 'draft' }
  | { uri: string; target: 'saved'; methodId: string };

/**
 * How you like to be paid. Shown to the people in your trips when they settle
 * up with you, with a copy button and your QR, so nobody has to ask.
 */
export default function PayDetailsScreen() {
  const { currentUser } = useAuth();
  const uid = currentUser?.uid ?? '';
  const goBack = useSafeBack('/profile');

  const [methods, setMethods] = useState<PayMethod[]>([]);
  const [draft, setDraft] = useState<PayMethod | null>(null);
  const [viewing, setViewing] = useState<PayMethod | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [cropRequest, setCropRequest] = useState<CropRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  const methodsRef = useRef(methods);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const modalSwapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    methodsRef.current = methods;
  }, [methods]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (modalSwapTimerRef.current) clearTimeout(modalSwapTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!uid) return;
    fetchMyPayDetails(uid)
      .then(setMethods)
      .catch(() => setError('Could not load your payment details.'))
      .finally(() => setLoading(false));
  }, [uid]);

  const save = async (next: PayMethod[]) => {
    setSaving(true);
    setError('');
    try {
      await saveMyPayDetails(uid, next);
      setMethods(next);
      setStatus('Saved. Everyone in your trips sees this when they pay you.');
      return true;
    } catch (err: any) {
      console.error('Failed to save payment details:', err);
      setError(err?.message || 'Could not save your payment details.');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const saveDraft = async () => {
    if (!draft) return;
    const problem = payMethodProblem(draft);
    if (problem) {
      setError(problem);
      return;
    }
    const exists = methods.some((method) => method.id === draft.id);
    const next = exists
      ? methods.map((method) => (method.id === draft.id ? draft : method))
      : [...methods, draft];
    if (await save(next)) setDraft(null);
  };

  const pickQr = async () => {
    if (!draft || uploading) return;
    setError('');
    try {
      const picked = await pickImage({ includeBase64: false, quality: 0.9 });
      if (picked.denied) {
        setError('Photo access is off. Turn it on in your phone settings to add your QR.');
        return;
      }
      const uri = picked.asset?.uri;
      if (!uri) return;
      setCropRequest({ uri, target: 'draft' });
    } catch (err) {
      console.error('Failed to pick the QR:', err);
      setError('Could not open that picture. Please try again.');
    }
  };

  const handleCropConfirm = async (croppedUri: string) => {
    const request = cropRequest;
    setCropRequest(null);
    if (!request) return;

    setUploading(true);
    setError('');
    try {
      const url = await uploadPayQr(croppedUri, uid);
      if (request.target === 'draft') {
        setDraft((current) => (current ? { ...current, qrUrl: url } : current));
      } else {
        const latest = methodsRef.current;
        const next = latest.map((item) =>
          item.id === request.methodId ? { ...item, qrUrl: url } : item,
        );
        if (await save(next)) {
          setViewing((current) =>
            current && current.id === request.methodId ? { ...current, qrUrl: url } : current,
          );
        }
      }
    } catch (err) {
      console.error('Failed to upload the cropped QR:', err);
      setError('Could not save that cropped picture. Please try again.');
    } finally {
      setUploading(false);
    }
  };

  const copyNumber = async (method: PayMethod) => {
    if (!method.number.trim()) return;
    try {
      await Clipboard.setStringAsync(method.number.trim());
      setCopiedId(method.id);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(
        () => setCopiedId((prev) => (prev === method.id ? null : prev)),
        1800,
      );
    } catch {
      setError('Could not copy that number to your clipboard.');
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScreenHeader title="How to pay me" onBack={goBack} />

      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.container}>
          <Text style={styles.lead}>
            Add your GCash, Maya or bank details. People in your trips see them when they settle up
            with you, and can copy the number or scan your QR. Nobody outside your trips can see
            them.
          </Text>

          {loading ? (
            <ActivityIndicator color={BrandColors.base50} />
          ) : (
            <>
              {methods.map((method) => (
                <View key={method.id} style={styles.card}>
                  <Pressable
                    style={styles.cardMain}
                    onPress={() => setViewing(method)}
                    accessibilityRole="button"
                    accessibilityLabel={`View ${payMethodTitle(method)} details`}
                  >
                    <View style={styles.cardIcon}>
                      <Wallet size={18} color={BrandColors.onBrand} />
                    </View>
                    <View style={styles.cardText}>
                      <Text style={styles.cardTitle}>{payMethodTitle(method)}</Text>
                      <Text style={styles.cardMeta} numberOfLines={1}>
                        {[method.accountName, formatPayNumber(method)].filter(Boolean).join(' · ')}
                        {method.qrUrl ? ' · QR added' : ''}
                      </Text>
                    </View>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      setError('');
                      setStatus('');
                      setDraft(method);
                    }}
                    hitSlop={8}
                    disabled={saving || uploading}
                    accessibilityRole="button"
                    accessibilityLabel={`Edit ${payMethodTitle(method)}`}
                  >
                    <Pencil size={16} color={BrandColors.primary} />
                  </Pressable>
                  <Pressable
                    onPress={() => save(methods.filter((item) => item.id !== method.id))}
                    hitSlop={8}
                    disabled={saving || uploading}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${payMethodTitle(method)}`}
                  >
                    <Trash2 size={16} color={BrandColors.error} />
                  </Pressable>
                </View>
              ))}

              {draft ? (
                <View style={styles.form}>
                  <TabSlider
                    items={PAY_KINDS}
                    value={draft.kind}
                    onChange={(kind: PayKind) => setDraft({ ...draft, kind })}
                  />
                  {(draft.kind === 'bank' || draft.kind === 'other') && (
                    <TextField
                      title={draft.kind === 'bank' ? 'Bank' : 'What is it?'}
                      placeholder={
                        draft.kind === 'bank' ? 'e.g. BPI, BDO' : 'e.g. PayPal, ShopeePay'
                      }
                      value={draft.provider ?? ''}
                      onChangeText={(provider) => setDraft({ ...draft, provider })}
                    />
                  )}
                  <TextField
                    title="Name on the account"
                    placeholder="So the payer can check before sending"
                    value={draft.accountName}
                    onChangeText={(accountName) => setDraft({ ...draft, accountName })}
                  />
                  <TextField
                    title={
                      draft.kind === 'gcash' || draft.kind === 'maya'
                        ? 'Mobile number'
                        : 'Account number or ID'
                    }
                    placeholder={
                      draft.kind === 'gcash' || draft.kind === 'maya'
                        ? '09XX XXX XXXX'
                        : 'Account number'
                    }
                    value={draft.number}
                    onChangeText={(number) => setDraft({ ...draft, number })}
                    keyboardType={draft.kind === 'other' ? 'default' : 'numeric'}
                  />

                  <View style={styles.qrRow}>
                    {draft.qrUrl ? (
                      <Pressable
                        onPress={() =>
                          draft.qrUrl && setCropRequest({ uri: draft.qrUrl, target: 'draft' })
                        }
                        disabled={uploading}
                        accessibilityRole="button"
                        accessibilityLabel="Crop uploaded QR"
                      >
                        <SmartImage uri={draft.qrUrl} style={styles.qr} contentFit="contain" />
                      </Pressable>
                    ) : null}
                    <View style={styles.qrActions}>
                      <Pressable
                        style={styles.qrButton}
                        onPress={pickQr}
                        disabled={uploading}
                        accessibilityRole="button"
                      >
                        {uploading ? (
                          <ActivityIndicator color={BrandColors.onBrand} size="small" />
                        ) : (
                          <ImagePlus size={16} color={BrandColors.onBrand} />
                        )}
                        <Text style={styles.qrText}>
                          {draft.qrUrl ? 'Change QR' : 'Add your QR (optional)'}
                        </Text>
                      </Pressable>
                      {!!draft.qrUrl && (
                        <Pressable
                          style={styles.cropButton}
                          onPress={() =>
                            draft.qrUrl && setCropRequest({ uri: draft.qrUrl, target: 'draft' })
                          }
                          disabled={uploading}
                          accessibilityRole="button"
                        >
                          <Crop size={14} color={BrandColors.primary} />
                          <Text style={styles.cropText}>Crop QR</Text>
                        </Pressable>
                      )}
                      {!!draft.qrUrl && (
                        <Pressable
                          onPress={() => setDraft({ ...draft, qrUrl: undefined })}
                          hitSlop={8}
                          accessibilityRole="button"
                        >
                          <Text style={styles.remove}>Remove</Text>
                        </Pressable>
                      )}
                    </View>
                  </View>
                  <HelperText>
                    A screenshot of your GCash or Maya “Receive money” QR works well.
                  </HelperText>

                  <View style={styles.formButtons}>
                    <Pressable onPress={() => setDraft(null)} style={styles.cancel} hitSlop={8}>
                      <Text style={styles.cancelText}>Cancel</Text>
                    </Pressable>
                    <View style={styles.flexOne}>
                      <PrimaryButton
                        title={saving ? 'Saving…' : 'Save'}
                        onPress={saveDraft}
                        buttonColor={BrandColors.base50}
                        textColor={BrandColors.onBrand}
                        borderColor={BrandColors.base50}
                        borderWidth={0}
                        disabled={saving || uploading}
                      />
                    </View>
                  </View>
                </View>
              ) : (
                <Pressable
                  style={styles.add}
                  onPress={() => {
                    setError('');
                    setStatus('');
                    setDraft(blank(currentUser?.displayName || ''));
                  }}
                  accessibilityRole="button"
                >
                  <Text style={styles.addText}>
                    {methods.length ? '+ Add another way to be paid' : '+ Add a way to be paid'}
                  </Text>
                </Pressable>
              )}

              {!!error && <HelperText tone="error">{error}</HelperText>}
              {!!status && !error && <HelperText tone="success">{status}</HelperText>}
            </>
          )}
        </View>
      </ScrollView>

      <BottomSheet
        visible={Boolean(viewing)}
        title={viewing ? payMethodTitle(viewing) : ''}
        onClose={() => setViewing(null)}
        footer={
          viewing ? (
            <View style={styles.sheetFooter}>
              {viewing.qrUrl ? (
                <Pressable
                  style={styles.sheetCropBtn}
                  onPress={() => {
                    const target = viewing;
                    if (!target.qrUrl) return;
                    // Close the BottomSheet modal first so iOS never drops the second Modal.
                    setViewing(null);
                    if (modalSwapTimerRef.current) clearTimeout(modalSwapTimerRef.current);
                    modalSwapTimerRef.current = setTimeout(() => {
                      setCropRequest({ uri: target.qrUrl!, target: 'saved', methodId: target.id });
                    }, 220);
                  }}
                  disabled={uploading || saving}
                  accessibilityRole="button"
                >
                  <Crop size={16} color={BrandColors.primary} />
                  <Text style={styles.sheetCropText}>Crop QR</Text>
                </Pressable>
              ) : null}
              <View style={styles.flexOne}>
                <PrimaryButton
                  title="Edit"
                  onPress={() => {
                    const target = viewing;
                    setViewing(null);
                    setError('');
                    setStatus('');
                    setDraft(target);
                  }}
                  buttonColor={BrandColors.base50}
                  textColor={BrandColors.onBrand}
                  borderColor={BrandColors.base50}
                  borderWidth={0}
                />
              </View>
            </View>
          ) : undefined
        }
      >
        {viewing && (
          <View style={styles.detailBody}>
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Name on the account</Text>
              <Text style={styles.detailValue}>{viewing.accountName || '—'}</Text>
            </View>

            {viewing.number.trim() ? (
              <View style={styles.detailRowWithAction}>
                <View style={styles.flexOne}>
                  <Text style={styles.detailLabel}>
                    {viewing.kind === 'gcash' || viewing.kind === 'maya'
                      ? 'Mobile number'
                      : 'Account number or ID'}
                  </Text>
                  <Text style={styles.detailValue}>{formatPayNumber(viewing)}</Text>
                </View>
                <Pressable
                  style={styles.copyChip}
                  onPress={() => copyNumber(viewing)}
                  accessibilityRole="button"
                  accessibilityLabel="Copy number"
                >
                  {copiedId === viewing.id ? (
                    <Check size={14} color={BrandColors.onBrand} />
                  ) : (
                    <Copy size={14} color={BrandColors.onBrand} />
                  )}
                  <Text style={styles.copyChipText}>
                    {copiedId === viewing.id ? 'Copied' : 'Copy'}
                  </Text>
                </Pressable>
              </View>
            ) : null}

            {viewing.qrUrl ? (
              <View style={styles.detailQrWrap}>
                <SmartImage
                  uri={viewing.qrUrl}
                  style={styles.detailQr}
                  contentFit="contain"
                />
              </View>
            ) : (
              <HelperText>No QR code added yet.</HelperText>
            )}
          </View>
        )}
      </BottomSheet>

      <ImageCropModal
        visible={Boolean(cropRequest)}
        uri={cropRequest?.uri ?? null}
        title="Crop QR code"
        onCancel={() => setCropRequest(null)}
        onConfirm={handleCropConfirm}
      />
    </KeyboardAvoidingView>
  );
}

const styles = themedStyles(() => ({
  flex: { flex: 1, backgroundColor: BrandColors.background },
  flexOne: { flex: 1 },
  header: { paddingTop: 40, paddingHorizontal: 25, alignItems: 'center', justifyContent: 'center' },
  backWrapper: { position: 'absolute', left: 15, top: 34, zIndex: 1 },
  headerTitle: { fontFamily: 'PlusJakartaSans-Bold', fontSize: 20, color: BrandColors.primary },
  scroll: { paddingBottom: Spacing.six },
  container: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: 25,
    paddingTop: Spacing.four,
    gap: Spacing.three,
  },
  lead: { fontFamily: 'PlusJakartaSans-Regular', fontSize: 14, color: BrandColors.secondary },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    backgroundColor: BrandColors.inputField,
    borderRadius: 15,
    padding: Spacing.three,
  },
  cardMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  cardIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: BrandColors.base400,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardText: { flex: 1, gap: 2 },
  cardTitle: { fontFamily: 'PlusJakartaSans-Bold', fontSize: 15, color: BrandColors.primary },
  cardMeta: { fontFamily: 'PlusJakartaSans-Regular', fontSize: 12, color: BrandColors.secondary },
  form: {
    gap: Spacing.three,
    borderWidth: 1.5,
    borderColor: BrandColors.base50,
    borderRadius: 15,
    padding: Spacing.three,
  },
  qrRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  qr: { width: 72, height: 72, borderRadius: 8, backgroundColor: BrandColors.inputField },
  qrActions: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.two,
  },
  qrButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    backgroundColor: BrandColors.base200,
    borderRadius: 10,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  qrText: { fontFamily: 'PlusJakartaSans-Bold', fontSize: 12, color: BrandColors.onBrand },
  cropButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: BrandColors.inputField,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 10,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  cropText: { fontFamily: 'PlusJakartaSans-SemiBold', fontSize: 12, color: BrandColors.primary },
  remove: { fontFamily: 'PlusJakartaSans-Medium', fontSize: 12, color: BrandColors.error },
  formButtons: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  cancel: { paddingHorizontal: Spacing.two },
  cancelText: { fontFamily: 'PlusJakartaSans-Medium', fontSize: 14, color: BrandColors.secondary },
  add: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: BrandColors.border,
    borderRadius: 15,
    paddingVertical: Spacing.three,
    alignItems: 'center',
  },
  addText: { fontFamily: 'PlusJakartaSans-Bold', fontSize: 14, color: BrandColors.primary },
  detailBody: {
    gap: Spacing.three,
    paddingBottom: Spacing.two,
  },
  detailRow: {
    backgroundColor: BrandColors.inputField,
    borderRadius: 12,
    padding: Spacing.three,
    gap: 4,
  },
  detailRowWithAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    backgroundColor: BrandColors.inputField,
    borderRadius: 12,
    padding: Spacing.three,
  },
  detailLabel: {
    fontFamily: 'PlusJakartaSans-Medium',
    fontSize: 12,
    color: BrandColors.secondary,
  },
  detailValue: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 16,
    color: BrandColors.primary,
  },
  copyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: BrandColors.base200,
    borderRadius: 999,
    paddingHorizontal: Spacing.three,
    paddingVertical: 7,
  },
  copyChipText: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 12,
    color: BrandColors.onBrand,
  },
  detailQrWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: Spacing.three,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  detailQr: {
    width: '100%',
    height: 260,
  },
  sheetFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  sheetCropBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.three,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: BrandColors.border,
    backgroundColor: BrandColors.inputField,
  },
  sheetCropText: {
    fontFamily: 'PlusJakartaSans-SemiBold',
    fontSize: 14,
    color: BrandColors.primary,
  },
}));
