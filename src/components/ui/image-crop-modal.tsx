import PrimaryButton from '@/components/Button/primary-button';
import SmartImage from '@/components/ui/smart-image';
import { themedStyles } from '@/constants/themed-styles';
import { BrandColors, Spacing } from '@/constants/theme';
import { peekFreshStorageUrl, resolveStorageUrl } from '@/services/Supabase/storageLinks';
import {
  AspectMode,
  clamp,
  clampCropRect,
  clampPan,
  computePixelCrop,
  computeStageSize,
  CropHandle,
  CropRect,
  makeInitialCrop,
  MAX_ZOOM,
  MIN_CROP_PX,
  MIN_ZOOM,
  PanOffset,
  resizeCropRect,
  Size,
} from '@/utils/imageCrop';
import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Crop, RotateCcw, Square, X, ZoomIn, ZoomOut } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

interface ImageCropModalProps {
  visible: boolean;
  uri: string | null;
  title?: string;
  onCancel: () => void;
  onConfirm: (croppedUri: string) => void;
}

const ZOOM_STEP = 0.25;
/** Outer breathing room around the image stage so edge/corner touch handles never clip. */
const HANDLE_PAD = 18;
const CORNER_HIT = 40;
const EDGE_HIT_MAIN = 44;
const EDGE_HIT_CROSS = 28;

function touchDistance(touches: readonly { pageX: number; pageY: number }[]): number {
  if (touches.length < 2) return 0;
  const dx = touches[0].pageX - touches[1].pageX;
  const dy = touches[0].pageY - touches[1].pageY;
  return Math.hypot(dx, dy);
}

/**
 * Interactive free & square crop modal with pinch/slider/button zoom and pan.
 *
 * Reads oriented pixel dimensions directly from `ImageManipulator` so the
 * preview canvas, the 8 draggable crop handles, and the final cropped output
 * share the exact same coordinate grid on Web, iOS, and Android.
 */
export default function ImageCropModal({
  visible,
  uri,
  title = 'Crop QR',
  onCancel,
  onConfirm,
}: ImageCropModalProps) {
  const { width: winW, height: winH } = useWindowDimensions();

  const [aspectMode, setAspectMode] = useState<AspectMode>('free');
  const [naturalSize, setNaturalSize] = useState<Size | null>(null);
  const [preparedUri, setPreparedUri] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [crop, setCrop] = useState<CropRect>({ x: 0, y: 0, width: 160, height: 160 });
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<PanOffset>({ x: 0, y: 0 });
  const [gestureActive, setGestureActive] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState('');

  const displayUri = preparedUri || (uri ? peekFreshStorageUrl(uri) : null);

  const maxStageW = Math.min(winW - 48 - HANDLE_PAD * 2, 320);
  const maxStageH = Math.min(winH * 0.44 - HANDLE_PAD * 2, 320);

  const stage = useMemo(
    () => computeStageSize(naturalSize, maxStageW, maxStageH, MIN_CROP_PX),
    [naturalSize, maxStageW, maxStageH],
  );

  // Always keep the rendered crop box inside the active stage even across
  // window resizes or orientation changes.
  const safeCrop = useMemo(
    () => clampCropRect(crop, stage.width, stage.height, MIN_CROP_PX),
    [crop, stage.width, stage.height],
  );

  const stageRef = useRef(stage);
  const cropRef = useRef(safeCrop);
  const zoomRef = useRef(zoom);
  const panRef = useRef(pan);
  const aspectRef = useRef(aspectMode);
  const dragStartCropRef = useRef<CropRect>(safeCrop);
  const dragStartPanRef = useRef<PanOffset>(pan);
  const pinchStartDistRef = useRef(0);
  const pinchStartZoomRef = useRef(1);
  const wasPinchingRef = useRef(false);
  const cancelledRef = useRef(false);
  const initializedKeyRef = useRef<string | null>(null);
  const zoomTrackWidthRef = useRef(180);
  const zoomTrackStartZoomRef = useRef(1);
  const tempBlobUrlRef = useRef<string | null>(null);
  const tempDownloadFileRef = useRef<File | null>(null);

  useEffect(() => {
    stageRef.current = stage;
  }, [stage]);

  useEffect(() => {
    cropRef.current = safeCrop;
  }, [safeCrop]);

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  useEffect(() => {
    panRef.current = pan;
  }, [pan]);

  useEffect(() => {
    aspectRef.current = aspectMode;
  }, [aspectMode]);

  const cleanupTempFile = () => {
    if (tempBlobUrlRef.current) {
      URL.revokeObjectURL(tempBlobUrlRef.current);
      tempBlobUrlRef.current = null;
    }
    if (tempDownloadFileRef.current) {
      try {
        if (tempDownloadFileRef.current.exists) tempDownloadFileRef.current.delete();
      } catch {
        // Non-fatal cache cleanup.
      }
      tempDownloadFileRef.current = null;
    }
  };

  // Resolve any remote URL to a local file/blob once and measure its exact
  // EXIF-oriented dimensions via ImageManipulator so preview and crop match 1:1.
  useEffect(() => {
    if (!visible || !uri) {
      cancelledRef.current = true;
      initializedKeyRef.current = null;
      cleanupTempFile();
      return;
    }

    cancelledRef.current = false;
    initializedKeyRef.current = null;
    setError('');
    setApplying(false);
    setPreparing(true);
    setNaturalSize(null);
    setPreparedUri(null);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setAspectMode('free');

    let active = true;

    (async () => {
      try {
        let localUri = uri;
        if (/^https?:\/\//i.test(uri)) {
          const freshUri = await resolveStorageUrl(uri);
          if (!active) return;
          if (Platform.OS === 'web') {
            const response = await fetch(freshUri);
            if (!response.ok) throw new Error('Could not load the QR image for cropping.');
            const blob = await response.blob();
            if (!active) return;
            const blobUrl = URL.createObjectURL(blob);
            tempBlobUrlRef.current = blobUrl;
            localUri = blobUrl;
          } else {
            const cacheFile = new File(Paths.cache, `qr-crop-${Date.now()}.jpg`);
            const downloaded = await File.downloadFileAsync(freshUri, cacheFile, {
              idempotent: true,
            });
            if (!active) {
              try {
                if (cacheFile.exists) cacheFile.delete();
              } catch {}
              return;
            }
            tempDownloadFileRef.current = cacheFile;
            localUri = downloaded.uri;
          }
        }

        const rendered = await ImageManipulator.manipulate(localUri).renderAsync();
        const width = rendered.width;
        const height = rendered.height;
        rendered.release?.();

        if (!active) return;
        setPreparedUri(localUri);
        if (width > 0 && height > 0) {
          setNaturalSize({ width, height });
        }
      } catch (err) {
        console.error('Could not prepare image for cropping:', err);
        if (active) {
          setError('Could not load that picture for cropping. Please try again.');
        }
      } finally {
        if (active) setPreparing(false);
      }
    })();

    return () => {
      active = false;
      cleanupTempFile();
    };
  }, [visible, uri]);

  // Initialize crop rect once the oriented dimensions for this image arrive.
  useEffect(() => {
    if (!visible || !uri || !naturalSize) return;
    const key = `${uri}:${naturalSize.width}x${naturalSize.height}`;
    if (initializedKeyRef.current === key) return;
    initializedKeyRef.current = key;
    const nextStage = computeStageSize(naturalSize, maxStageW, maxStageH, MIN_CROP_PX);
    setCrop(makeInitialCrop(nextStage.width, nextStage.height, aspectRef.current, MIN_CROP_PX));
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [visible, uri, naturalSize, maxStageW, maxStageH]);

  const updateZoom = (nextZoom: number) => {
    const clamped = Math.round(clamp(nextZoom, MIN_ZOOM, MAX_ZOOM) * 100) / 100;
    zoomRef.current = clamped;
    setZoom(clamped);
    setPan((prev) => clampPan(prev, clamped, stageRef.current.width, stageRef.current.height));
  };

  const switchAspectMode = (nextMode: AspectMode) => {
    setAspectMode(nextMode);
    if (nextMode === 'square') {
      const current = cropRef.current;
      const { width: stageW, height: stageH } = stageRef.current;
      const side = Math.min(
        stageW,
        stageH,
        Math.max(Math.min(MIN_CROP_PX, stageW, stageH), Math.min(current.width, current.height)),
      );
      const cx = current.x + current.width / 2;
      const cy = current.y + current.height / 2;
      setCrop(
        clampCropRect(
          {
            x: cx - side / 2,
            y: cy - side / 2,
            width: side,
            height: side,
          },
          stageW,
          stageH,
          MIN_CROP_PX,
        ),
      );
    }
  };

  const finishGesture = () => {
    pinchStartDistRef.current = 0;
    wasPinchingRef.current = false;
    setGestureActive(false);
  };

  // Dragging outside the crop box pans the zoomed image; two-finger pinch zooms.
  const stagePanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: (evt) =>
          evt.nativeEvent.touches.length >= 2 || zoomRef.current > 1,
        onMoveShouldSetPanResponder: (evt, gesture) =>
          evt.nativeEvent.touches.length >= 2 ||
          (zoomRef.current > 1 && (Math.abs(gesture.dx) > 2 || Math.abs(gesture.dy) > 2)),
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (evt) => {
          setGestureActive(true);
          dragStartPanRef.current = panRef.current;
          wasPinchingRef.current = false;
          if (evt.nativeEvent.touches.length >= 2) {
            wasPinchingRef.current = true;
            pinchStartDistRef.current = touchDistance(evt.nativeEvent.touches);
            pinchStartZoomRef.current = zoomRef.current;
          } else {
            pinchStartDistRef.current = 0;
          }
        },
        onPanResponderMove: (evt, gesture) => {
          const touches = evt.nativeEvent.touches;
          if (touches.length >= 2) {
            wasPinchingRef.current = true;
            const dist = touchDistance(touches);
            if (pinchStartDistRef.current <= 0) {
              pinchStartDistRef.current = dist;
              pinchStartZoomRef.current = zoomRef.current;
              return;
            }
            const nextZoom = clamp(
              pinchStartZoomRef.current * (dist / pinchStartDistRef.current),
              MIN_ZOOM,
              MAX_ZOOM,
            );
            zoomRef.current = nextZoom;
            setZoom(nextZoom);
            setPan((prev) =>
              clampPan(prev, nextZoom, stageRef.current.width, stageRef.current.height),
            );
            return;
          }
          if (wasPinchingRef.current || zoomRef.current <= 1) return;
          const start = dragStartPanRef.current;
          setPan(
            clampPan(
              { x: start.x + gesture.dx, y: start.y + gesture.dy },
              zoomRef.current,
              stageRef.current.width,
              stageRef.current.height,
            ),
          );
        },
        onPanResponderRelease: finishGesture,
        onPanResponderTerminate: finishGesture,
      }),
    [],
  );

  // Inside the crop box: moves the box at 1x, pans the zoomed image when > 1x,
  // and always supports two-finger pinch zoom.
  const moveResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (evt) => {
          setGestureActive(true);
          dragStartCropRef.current = cropRef.current;
          dragStartPanRef.current = panRef.current;
          wasPinchingRef.current = false;
          if (evt.nativeEvent.touches.length >= 2) {
            wasPinchingRef.current = true;
            pinchStartDistRef.current = touchDistance(evt.nativeEvent.touches);
            pinchStartZoomRef.current = zoomRef.current;
          } else {
            pinchStartDistRef.current = 0;
          }
        },
        onPanResponderMove: (evt, gesture) => {
          const touches = evt.nativeEvent.touches;
          if (touches.length >= 2) {
            wasPinchingRef.current = true;
            const dist = touchDistance(touches);
            if (pinchStartDistRef.current <= 0) {
              pinchStartDistRef.current = dist;
              pinchStartZoomRef.current = zoomRef.current;
              return;
            }
            const nextZoom = clamp(
              pinchStartZoomRef.current * (dist / pinchStartDistRef.current),
              MIN_ZOOM,
              MAX_ZOOM,
            );
            zoomRef.current = nextZoom;
            setZoom(nextZoom);
            setPan((prev) =>
              clampPan(prev, nextZoom, stageRef.current.width, stageRef.current.height),
            );
            return;
          }
          if (wasPinchingRef.current) return;
          if (zoomRef.current > 1) {
            const startPan = dragStartPanRef.current;
            setPan(
              clampPan(
                { x: startPan.x + gesture.dx, y: startPan.y + gesture.dy },
                zoomRef.current,
                stageRef.current.width,
                stageRef.current.height,
              ),
            );
            return;
          }
          const start = dragStartCropRef.current;
          const { width: stageW, height: stageH } = stageRef.current;
          setCrop(
            clampCropRect(
              {
                ...start,
                x: start.x + gesture.dx,
                y: start.y + gesture.dy,
              },
              stageW,
              stageH,
              MIN_CROP_PX,
            ),
          );
        },
        onPanResponderRelease: finishGesture,
        onPanResponderTerminate: finishGesture,
      }),
    [],
  );

  // All 8 resize handles live as siblings above the crop box so they never
  // fight with moveResponder or get clipped at the image edges.
  const handleResponders = useMemo(() => {
    const create = (handle: CropHandle) =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          setGestureActive(true);
          dragStartCropRef.current = cropRef.current;
        },
        onPanResponderMove: (_evt, gesture) => {
          const { width: stageW, height: stageH } = stageRef.current;
          setCrop(
            resizeCropRect(
              dragStartCropRef.current,
              handle,
              gesture.dx,
              gesture.dy,
              stageW,
              stageH,
              aspectRef.current,
              MIN_CROP_PX,
            ),
          );
        },
        onPanResponderRelease: finishGesture,
        onPanResponderTerminate: finishGesture,
      });

    return {
      tl: create('tl'),
      tr: create('tr'),
      bl: create('bl'),
      br: create('br'),
      t: create('t'),
      b: create('b'),
      l: create('l'),
      r: create('r'),
    };
  }, []);

  // Interactive zoom slider: tap or drag smoothly from 1.0x to 4.0x.
  const zoomSliderResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (evt) => {
          setGestureActive(true);
          const trackW = Math.max(1, zoomTrackWidthRef.current);
          const localX = evt.nativeEvent.locationX;
          if (typeof localX === 'number' && Number.isFinite(localX)) {
            const ratio = clamp(localX / trackW, 0, 1);
            const next = MIN_ZOOM + ratio * (MAX_ZOOM - MIN_ZOOM);
            zoomTrackStartZoomRef.current = next;
            updateZoom(next);
          } else {
            zoomTrackStartZoomRef.current = zoomRef.current;
          }
        },
        onPanResponderMove: (_evt, gesture) => {
          const trackW = Math.max(1, zoomTrackWidthRef.current);
          const deltaZoom = (gesture.dx / trackW) * (MAX_ZOOM - MIN_ZOOM);
          updateZoom(zoomTrackStartZoomRef.current + deltaZoom);
        },
        onPanResponderRelease: finishGesture,
        onPanResponderTerminate: finishGesture,
      }),
    [],
  );

  const safeCancel = () => {
    if (applying) return;
    cancelledRef.current = true;
    onCancel();
  };

  const applyCrop = async () => {
    const sourceUri = preparedUri || displayUri;
    if (!sourceUri || !naturalSize || applying) return;
    setApplying(true);
    setError('');

    try {
      const pixelRect = computePixelCrop(safeCrop, stage, zoom, pan, naturalSize);

      const cropped = await ImageManipulator.manipulate(sourceUri)
        .crop(pixelRect)
        .renderAsync();

      const saved = await cropped.saveAsync({ format: SaveFormat.PNG, compress: 0.95 });
      cropped.release?.();

      if (!cancelledRef.current) {
        onConfirm(saved.uri);
      }
    } catch (err) {
      console.error('Failed to crop QR image:', err);
      if (!cancelledRef.current) {
        setError('Could not crop that picture. Please try again.');
      }
    } finally {
      setApplying(false);
    }
  };

  if (!visible || !uri) return null;

  const zoomRatio = clamp((zoom - MIN_ZOOM) / (MAX_ZOOM - MIN_ZOOM), 0, 1);
  const webTouchLock = Platform.OS === 'web' ? ({ touchAction: 'none' } as any) : null;
  const webWheelProps =
    Platform.OS === 'web'
      ? {
          onWheel: (event: any) => {
            event.preventDefault?.();
            const delta = event.deltaY < 0 ? 0.15 : -0.15;
            updateZoom(zoomRef.current + delta);
          },
        }
      : {};

  // Handle positions inside `stageOuter` (offset by HANDLE_PAD so handles never clip).
  const boxLeft = HANDLE_PAD + safeCrop.x;
  const boxTop = HANDLE_PAD + safeCrop.y;
  const boxRight = boxLeft + safeCrop.width;
  const boxBottom = boxTop + safeCrop.height;
  const boxMidX = boxLeft + safeCrop.width / 2;
  const boxMidY = boxTop + safeCrop.height / 2;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={safeCancel}>
      <SafeAreaView style={styles.backdrop}>
        <ScrollView
          scrollEnabled={!gestureActive}
          contentContainerStyle={styles.scrollCenter}
          bounces={false}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.card}>
            <View style={styles.header}>
              <Text style={styles.title}>{title}</Text>
              <Pressable
                onPress={safeCancel}
                disabled={applying}
                hitSlop={10}
                style={styles.closePill}
                accessibilityRole="button"
                accessibilityLabel="Cancel crop"
              >
                <X size={16} color={BrandColors.primary} />
                <Text style={styles.closePillText}>Close</Text>
              </Pressable>
            </View>

            <Text style={styles.hint}>
              {zoom > 1
                ? 'Drag to pan the zoomed image. Drag any side or corner to freely crop.'
                : 'Drag any side or corner to freely crop. Zoom in to frame your QR closely.'}
            </Text>

            <View style={[styles.stageWrap, webTouchLock]} {...webWheelProps}>
              {preparing || !naturalSize ? (
                <View
                  style={[
                    styles.loadingBox,
                    { width: stage.width + HANDLE_PAD * 2, height: stage.height + HANDLE_PAD * 2 },
                  ]}
                >
                  <ActivityIndicator color={BrandColors.base50} />
                </View>
              ) : (
                <View
                  style={[
                    styles.stageOuter,
                    webTouchLock,
                    {
                      width: stage.width + HANDLE_PAD * 2,
                      height: stage.height + HANDLE_PAD * 2,
                    },
                  ]}
                >
                  {/* Image stage clipped strictly to stage.width × stage.height */}
                  <View
                    {...stagePanResponder.panHandlers}
                    style={[
                      styles.stage,
                      webTouchLock,
                      {
                        left: HANDLE_PAD,
                        top: HANDLE_PAD,
                        width: stage.width,
                        height: stage.height,
                      },
                    ]}
                  >
                    {/* GPU-transformed image layer matching computePixelCrop 1:1 */}
                    <View
                      pointerEvents="none"
                      style={{
                        width: stage.width,
                        height: stage.height,
                        transform: [{ translateX: pan.x }, { translateY: pan.y }, { scale: zoom }],
                      }}
                    >
                      <SmartImage
                        uri={displayUri}
                        style={{ width: stage.width, height: stage.height }}
                        contentFit="contain"
                        draggable={false}
                      />
                    </View>

                    {/* Dark scrims outside the bright crop window */}
                    <View
                      pointerEvents="none"
                      style={[styles.scrim, { top: 0, left: 0, right: 0, height: safeCrop.y }]}
                    />
                    <View
                      pointerEvents="none"
                      style={[
                        styles.scrim,
                        { top: safeCrop.y + safeCrop.height, left: 0, right: 0, bottom: 0 },
                      ]}
                    />
                    <View
                      pointerEvents="none"
                      style={[
                        styles.scrim,
                        { top: safeCrop.y, left: 0, width: safeCrop.x, height: safeCrop.height },
                      ]}
                    />
                    <View
                      pointerEvents="none"
                      style={[
                        styles.scrim,
                        {
                          top: safeCrop.y,
                          left: safeCrop.x + safeCrop.width,
                          right: 0,
                          height: safeCrop.height,
                        },
                      ]}
                    />

                    {/* Interior crop box: moves box at 1x, pans image when zoomed */}
                    <View
                      {...moveResponder.panHandlers}
                      style={[
                        styles.cropBox,
                        webTouchLock,
                        {
                          left: safeCrop.x,
                          top: safeCrop.y,
                          width: safeCrop.width,
                          height: safeCrop.height,
                        },
                      ]}
                    >
                      <View pointerEvents="none" style={[styles.gridLineH, { top: '33.33%' }]} />
                      <View pointerEvents="none" style={[styles.gridLineH, { top: '66.66%' }]} />
                      <View pointerEvents="none" style={[styles.gridLineV, { left: '33.33%' }]} />
                      <View pointerEvents="none" style={[styles.gridLineV, { left: '66.66%' }]} />
                    </View>
                  </View>

                  {/* 4 Mid-edge resize handles (sibling layer, unclipped) */}
                  <View
                    {...handleResponders.t.panHandlers}
                    style={[
                      styles.edgeHit,
                      webTouchLock,
                      {
                        left: boxMidX - EDGE_HIT_MAIN / 2,
                        top: boxTop - EDGE_HIT_CROSS / 2,
                        width: EDGE_HIT_MAIN,
                        height: EDGE_HIT_CROSS,
                        cursor: 'ns-resize' as any,
                      },
                    ]}
                  >
                    <View style={styles.edgeBarH} />
                  </View>
                  <View
                    {...handleResponders.b.panHandlers}
                    style={[
                      styles.edgeHit,
                      webTouchLock,
                      {
                        left: boxMidX - EDGE_HIT_MAIN / 2,
                        top: boxBottom - EDGE_HIT_CROSS / 2,
                        width: EDGE_HIT_MAIN,
                        height: EDGE_HIT_CROSS,
                        cursor: 'ns-resize' as any,
                      },
                    ]}
                  >
                    <View style={styles.edgeBarH} />
                  </View>
                  <View
                    {...handleResponders.l.panHandlers}
                    style={[
                      styles.edgeHit,
                      webTouchLock,
                      {
                        left: boxLeft - EDGE_HIT_CROSS / 2,
                        top: boxMidY - EDGE_HIT_MAIN / 2,
                        width: EDGE_HIT_CROSS,
                        height: EDGE_HIT_MAIN,
                        cursor: 'ew-resize' as any,
                      },
                    ]}
                  >
                    <View style={styles.edgeBarV} />
                  </View>
                  <View
                    {...handleResponders.r.panHandlers}
                    style={[
                      styles.edgeHit,
                      webTouchLock,
                      {
                        left: boxRight - EDGE_HIT_CROSS / 2,
                        top: boxMidY - EDGE_HIT_MAIN / 2,
                        width: EDGE_HIT_CROSS,
                        height: EDGE_HIT_MAIN,
                        cursor: 'ew-resize' as any,
                      },
                    ]}
                  >
                    <View style={styles.edgeBarV} />
                  </View>

                  {/* 4 Corner resize handles (sibling layer, generous 40×40 touch areas) */}
                  <View
                    {...handleResponders.tl.panHandlers}
                    style={[
                      styles.cornerHit,
                      webTouchLock,
                      {
                        left: boxLeft - CORNER_HIT / 2,
                        top: boxTop - CORNER_HIT / 2,
                        cursor: 'nwse-resize' as any,
                      },
                    ]}
                  >
                    <View style={[styles.cornerVisual, styles.cornerTL]} />
                  </View>
                  <View
                    {...handleResponders.tr.panHandlers}
                    style={[
                      styles.cornerHit,
                      webTouchLock,
                      {
                        left: boxRight - CORNER_HIT / 2,
                        top: boxTop - CORNER_HIT / 2,
                        cursor: 'nesw-resize' as any,
                      },
                    ]}
                  >
                    <View style={[styles.cornerVisual, styles.cornerTR]} />
                  </View>
                  <View
                    {...handleResponders.bl.panHandlers}
                    style={[
                      styles.cornerHit,
                      webTouchLock,
                      {
                        left: boxLeft - CORNER_HIT / 2,
                        top: boxBottom - CORNER_HIT / 2,
                        cursor: 'nesw-resize' as any,
                      },
                    ]}
                  >
                    <View style={[styles.cornerVisual, styles.cornerBL]} />
                  </View>
                  <View
                    {...handleResponders.br.panHandlers}
                    style={[
                      styles.cornerHit,
                      webTouchLock,
                      {
                        left: boxRight - CORNER_HIT / 2,
                        top: boxBottom - CORNER_HIT / 2,
                        cursor: 'nwse-resize' as any,
                      },
                    ]}
                  >
                    <View style={[styles.cornerVisual, styles.cornerBR]} />
                  </View>
                </View>
              )}
            </View>

            {/* Interactive zoom slider + buttons */}
            <View style={styles.zoomRow}>
              <Pressable
                onPress={() => updateZoom(zoom - ZOOM_STEP)}
                disabled={zoom <= MIN_ZOOM}
                style={[styles.zoomBtn, zoom <= MIN_ZOOM && styles.zoomBtnDisabled]}
                accessibilityRole="button"
                accessibilityLabel="Zoom out"
              >
                <ZoomOut size={16} color={BrandColors.primary} />
              </Pressable>

              <View
                {...zoomSliderResponder.panHandlers}
                onLayout={(e) => {
                  zoomTrackWidthRef.current = Math.max(1, e.nativeEvent.layout.width);
                }}
                style={[styles.zoomSliderWrap, webTouchLock]}
              >
                <View style={styles.zoomTrack}>
                  <View style={[styles.zoomFill, { width: `${zoomRatio * 100}%` }]} />
                </View>
                <View
                  pointerEvents="none"
                  style={[styles.zoomThumb, { left: `${zoomRatio * 100}%` }]}
                />
              </View>

              <Text style={styles.zoomLabel}>{zoom.toFixed(1)}×</Text>

              <Pressable
                onPress={() => updateZoom(zoom + ZOOM_STEP)}
                disabled={zoom >= MAX_ZOOM}
                style={[styles.zoomBtn, zoom >= MAX_ZOOM && styles.zoomBtnDisabled]}
                accessibilityRole="button"
                accessibilityLabel="Zoom in"
              >
                <ZoomIn size={16} color={BrandColors.primary} />
              </Pressable>
            </View>

            <View style={styles.toolbar}>
              <Pressable
                onPress={() => switchAspectMode('free')}
                style={[styles.toolChip, aspectMode === 'free' && styles.toolChipActive]}
                accessibilityRole="button"
              >
                <Crop
                  size={14}
                  color={aspectMode === 'free' ? BrandColors.onBrand : BrandColors.primary}
                />
                <Text
                  style={[styles.toolChipText, aspectMode === 'free' && styles.toolChipTextActive]}
                >
                  Free
                </Text>
              </Pressable>

              <Pressable
                onPress={() => switchAspectMode('square')}
                style={[styles.toolChip, aspectMode === 'square' && styles.toolChipActive]}
                accessibilityRole="button"
              >
                <Square
                  size={14}
                  color={aspectMode === 'square' ? BrandColors.onBrand : BrandColors.primary}
                />
                <Text
                  style={[styles.toolChipText, aspectMode === 'square' && styles.toolChipTextActive]}
                >
                  Square
                </Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  zoomRef.current = 1;
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                  setCrop(makeInitialCrop(stage.width, stage.height, aspectMode, MIN_CROP_PX));
                }}
                style={styles.toolChip}
                accessibilityRole="button"
              >
                <RotateCcw size={14} color={BrandColors.primary} />
                <Text style={styles.toolChipText}>Reset</Text>
              </Pressable>
            </View>

            {!!error && <Text style={styles.error}>{error}</Text>}

            <View style={styles.actions}>
              <Pressable onPress={safeCancel} style={styles.cancelBtn} disabled={applying}>
                <Text style={styles.cancelText}>Cancel</Text>
              </Pressable>
              <View style={styles.confirmWrap}>
                <PrimaryButton
                  title={applying ? 'Cropping…' : 'Use cropped QR'}
                  onPress={applyCrop}
                  buttonColor={BrandColors.base50}
                  textColor={BrandColors.onBrand}
                  borderColor={BrandColors.base50}
                  borderWidth={0}
                  disabled={applying || preparing || !naturalSize}
                />
              </View>
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = themedStyles(() => ({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.78)',
  },
  scrollCenter: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.three,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: BrandColors.background,
    borderRadius: 20,
    padding: Spacing.four,
    gap: Spacing.three,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  title: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 18,
    color: BrandColors.primary,
  },
  closePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: BrandColors.inputField,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  closePillText: {
    fontFamily: 'PlusJakartaSans-Bold',
    fontSize: 12,
    color: BrandColors.primary,
  },
  hint: {
    fontFamily: 'PlusJakartaSans-Regular',
    fontSize: 12,
    color: BrandColors.secondary,
  },
  stageWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#000000',
    borderRadius: 14,
    overflow: 'hidden',
    padding: Spacing.one,
  },
  loadingBox: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  stageOuter: {
    position: 'relative',
    userSelect: 'none' as any,
  },
  stage: {
    position: 'absolute',
    overflow: 'hidden',
    userSelect: 'none' as any,
  },
  scrim: {
    position: 'absolute',
    backgroundColor: 'rgba(0, 0, 0, 0.56)',
  },
  cropBox: {
    position: 'absolute',
    borderWidth: 2,
    borderColor: BrandColors.base50,
    cursor: 'move' as any,
  },
  gridLineH: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
  },
  gridLineV: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
  },
  edgeHit: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  edgeBarH: {
    width: 26,
    height: 4,
    borderRadius: 2,
    backgroundColor: BrandColors.base50,
  },
  edgeBarV: {
    width: 4,
    height: 26,
    borderRadius: 2,
    backgroundColor: BrandColors.base50,
  },
  cornerHit: {
    position: 'absolute',
    width: CORNER_HIT,
    height: CORNER_HIT,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 12,
  },
  cornerVisual: {
    width: 20,
    height: 20,
    borderColor: BrandColors.base50,
  },
  cornerTL: {
    transform: [{ translateX: 8 }, { translateY: 8 }],
    borderTopWidth: 4,
    borderLeftWidth: 4,
    borderTopLeftRadius: 4,
  },
  cornerTR: {
    transform: [{ translateX: -8 }, { translateY: 8 }],
    borderTopWidth: 4,
    borderRightWidth: 4,
    borderTopRightRadius: 4,
  },
  cornerBL: {
    transform: [{ translateX: 8 }, { translateY: -8 }],
    borderBottomWidth: 4,
    borderLeftWidth: 4,
    borderBottomLeftRadius: 4,
  },
  cornerBR: {
    transform: [{ translateX: -8 }, { translateY: -8 }],
    borderBottomWidth: 4,
    borderRightWidth: 4,
    borderBottomRightRadius: 4,
  },
  zoomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  zoomBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: BrandColors.border,
    backgroundColor: BrandColors.inputField,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomBtnDisabled: {
    opacity: 0.4,
  },
  zoomSliderWrap: {
    flex: 1,
    height: 32,
    justifyContent: 'center',
    position: 'relative',
    cursor: 'pointer' as any,
  },
  zoomTrack: {
    width: '100%',
    height: 6,
    borderRadius: 3,
    backgroundColor: BrandColors.inputField,
    overflow: 'hidden',
  },
  zoomFill: {
    height: '100%',
    borderRadius: 3,
    backgroundColor: BrandColors.base50,
  },
  zoomThumb: {
    position: 'absolute',
    width: 18,
    height: 18,
    borderRadius: 9,
    marginLeft: -9,
    backgroundColor: BrandColors.base50,
    borderWidth: 2,
    borderColor: BrandColors.background,
  },
  zoomLabel: {
    fontFamily: 'PlusJakartaSans-SemiBold',
    fontSize: 12,
    color: BrandColors.secondary,
    minWidth: 34,
    textAlign: 'right',
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
  },
  toolChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.three,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: BrandColors.border,
    backgroundColor: BrandColors.inputField,
  },
  toolChipActive: {
    backgroundColor: BrandColors.base50,
    borderColor: BrandColors.base50,
  },
  toolChipText: {
    fontFamily: 'PlusJakartaSans-SemiBold',
    fontSize: 12,
    color: BrandColors.primary,
  },
  toolChipTextActive: {
    color: BrandColors.onBrand,
  },
  error: {
    fontFamily: 'PlusJakartaSans-Medium',
    fontSize: 12,
    color: BrandColors.error,
    textAlign: 'center',
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  cancelBtn: {
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.two,
  },
  cancelText: {
    fontFamily: 'PlusJakartaSans-Medium',
    fontSize: 14,
    color: BrandColors.secondary,
  },
  confirmWrap: {
    flex: 1,
  },
}));
