import { peekFreshStorageUrl, resolveStorageUrl } from '@/services/Supabase/storageLinks';
import { isManagedStorageUrl } from '@/utils/storageUrl';
import { Image, ImageErrorEventData, ImageProps } from 'expo-image';
import { useEffect, useRef, useState } from 'react';

export interface SmartImageProps extends Omit<ImageProps, 'source'> {
  /** Remote signed URL, local file/blob URI, or empty string. */
  uri?: string | null;
  /** Optional trip id hint used when renewing another member's payment QR. */
  tripId?: string;
}

/**
 * Drop-in wrapper around `expo-image` that silently renews expiring or broken
 * TripSplit Supabase Storage signed links before giving up.
 */
export default function SmartImage({ uri, tripId, onError, ...rest }: SmartImageProps) {
  const [override, setOverride] = useState<{ forUri: string; url: string } | null>(null);
  const retriedForRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(
    () => () => {
      mountedRef.current = false;
    },
    [],
  );

  const activeUri =
    override && uri && override.forUri === uri
      ? override.url
      : uri
        ? peekFreshStorageUrl(uri)
        : '';

  useEffect(() => {
    if (!uri || !isManagedStorageUrl(uri)) return;
    let active = true;
    resolveStorageUrl(uri, { tripId })
      .then((resolved) => {
        if (!active || !resolved || resolved === uri) return;
        setOverride({ forUri: uri, url: resolved });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [uri, tripId]);

  const handleError = (event: ImageErrorEventData) => {
    if (uri && isManagedStorageUrl(uri) && retriedForRef.current !== uri) {
      retriedForRef.current = uri;
      resolveStorageUrl(uri, { tripId, force: true })
        .then((fresh) => {
          if (!mountedRef.current) return;
          if (fresh && fresh !== activeUri) {
            setOverride({ forUri: uri, url: fresh });
          } else {
            onError?.(event);
          }
        })
        .catch(() => {
          if (mountedRef.current) onError?.(event);
        });
      return;
    }
    onError?.(event);
  };

  return <Image {...rest} source={activeUri ? { uri: activeUri } : undefined} onError={handleError} />;
}
