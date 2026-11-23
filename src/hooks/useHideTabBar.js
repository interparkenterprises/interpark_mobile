// src/hooks/useHideTabBar.js
import { useLayoutEffect } from 'react';

/*
 * Hides the bottom tab bar (and the native header) while the screen is
 * focused. Works on this screen's navigator and every parent navigator, and
 * restores the bars on blur / unmount so other screens are unaffected.
 */
export default function useHideTabBar(navigation) {
  useLayoutEffect(() => {
    const targets = [navigation];
    let current = navigation.getParent();
    while (current) {
      targets.push(current);
      current = current.getParent();
    }

    const hideBars = () =>
      targets.forEach((nav) =>
        nav.setOptions({ tabBarStyle: { display: 'none' }, tabBarVisible: false })
      );
    const showBars = () =>
      targets.forEach((nav) =>
        nav.setOptions({ tabBarStyle: undefined, tabBarVisible: undefined })
      );

    navigation.setOptions({ headerShown: false });
    hideBars();
    const unsubFocus = navigation.addListener('focus', hideBars);
    const unsubBlur = navigation.addListener('blur', showBars);

    return () => {
      unsubFocus();
      unsubBlur();
      showBars();
    };
  }, [navigation]);
}