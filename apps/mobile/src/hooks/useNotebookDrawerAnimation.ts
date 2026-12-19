import { useCallback, useEffect, useRef, useState } from "react";
import { Animated, Easing, useWindowDimensions } from "react-native";
import {
  resolveNotebookDrawerWidth,
  shouldOpenDrawerOnSwipeEnd,
} from "../lib/mobile-notebook-directory";

export const useNotebookDrawerAnimation = () => {
  const { width: windowWidth } = useWindowDimensions();
  const drawerWidth = resolveNotebookDrawerWidth(windowWidth);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerDragging, setDrawerDragging] = useState(false);
  const [drawerAnimating, setDrawerAnimating] = useState(false);
  const translateX = useRef(new Animated.Value(-drawerWidth)).current;
  const drawerBackHandlerRef = useRef<(() => boolean) | null>(null);
  const drawerOpenRef = useRef(false);
  drawerOpenRef.current = drawerOpen;

  useEffect(() => {
    if (!drawerOpen && !drawerDragging && !drawerAnimating) {
      translateX.setValue(-drawerWidth);
    }
  }, [drawerAnimating, drawerDragging, drawerOpen, drawerWidth, translateX]);

  const animateDrawerTo = useCallback((targetValue: number, duration: number, onComplete?: (finished: boolean) => void) => {
    translateX.stopAnimation();
    setDrawerAnimating(true);
    Animated.timing(translateX, {
      duration,
      easing: Easing.out(Easing.cubic),
      toValue: targetValue,
      useNativeDriver: true,
    }).start(({ finished }) => {
      setDrawerAnimating(false);
      onComplete?.(finished);
    });
  }, [translateX]);

  const openDrawer = useCallback(() => {
    setDrawerDragging(false);
    setDrawerOpen(true);
    animateDrawerTo(0, 220);
  }, [animateDrawerTo]);

  const closeDrawer = useCallback(() => {
    setDrawerDragging(false);
    setDrawerOpen(false);
    animateDrawerTo(-drawerWidth, 180);
  }, [animateDrawerTo, drawerWidth]);

  const cancelCloseDrag = useCallback(() => {
    animateDrawerTo(0, 160);
  }, [animateDrawerTo]);

  const handleOpenDragStart = useCallback(() => {
    if (drawerOpenRef.current) {
      return;
    }
    translateX.stopAnimation();
    translateX.setValue(-drawerWidth);
    setDrawerDragging(true);
  }, [drawerWidth, translateX]);

  const handleOpenDragUpdate = useCallback((translationX: number) => {
    if (drawerOpenRef.current) {
      return;
    }
    translateX.setValue(Math.max(-drawerWidth, Math.min(0, -drawerWidth + translationX)));
  }, [drawerWidth, translateX]);

  const handleOpenDragEnd = useCallback((translationX: number, velocityX: number) => {
    if (drawerOpenRef.current) {
      setDrawerDragging(false);
      return;
    }
    setDrawerDragging(false);
    if (shouldOpenDrawerOnSwipeEnd(translationX, velocityX, drawerWidth)) {
      setDrawerOpen(true);
      animateDrawerTo(0, 190);
      return;
    }
    animateDrawerTo(-drawerWidth, 160);
  }, [animateDrawerTo, drawerWidth]);

  const registerBackHandler = useCallback((handler: (() => boolean) | null) => {
    drawerBackHandlerRef.current = handler;
  }, []);

  const handleHardwareBack = useCallback(() => {
    if (!drawerOpenRef.current) {
      return false;
    }
    if (drawerBackHandlerRef.current) {
      return drawerBackHandlerRef.current();
    }
    closeDrawer();
    return true;
  }, [closeDrawer]);

  return {
    cancelCloseDrag,
    closeDrawer,
    drawerOpen,
    drawerVisible: drawerOpen || drawerDragging || drawerAnimating,
    drawerWidth,
    handleHardwareBack,
    handleOpenDragEnd,
    handleOpenDragStart,
    handleOpenDragUpdate,
    openDrawer,
    registerBackHandler,
    translateX,
  };
};
