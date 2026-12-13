import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_FAVOURITES, toggled, type Favourites } from '../lib/favourites';

const STORAGE_KEY = 'favourites';

/** Starred team and league names, kept on the device. */
export function useFavourites() {
  const [favourites, setFavourites] = useState<Favourites>(() => new Set(DEFAULT_FAVOURITES));

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((saved) => saved && setFavourites(new Set(JSON.parse(saved) as string[])))
      .catch(() => {}); // unreadable storage: keep the defaults
  }, []);

  const toggle = useCallback((name: string) => {
    setFavourites((prev) => {
      const next = toggled(prev, name);
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify([...next])).catch(() => {});
      return next;
    });
  }, []);

  return { favourites, toggle };
}
