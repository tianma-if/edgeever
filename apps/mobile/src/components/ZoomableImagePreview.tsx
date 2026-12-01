import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Animated, PixelRatio, Pressable, StyleSheet, Text, View } from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import { ChevronLeft, ChevronRight } from "./icons";
import {
  clampImageTranslation,
  fitPreviewImage,
  previewResizeMultiplier,
  resolveNextPreviewIndex,
  resolveSwipeDirection,
  zoomImageTranslation,
  type ImageSize,
  type PreviewImageItem,
} from "../lib/mobile-image-zoom";

type Props = {
  accessibilityHint: string;
  accessibilityLabel: string;
  currentIndex?: number;
  images?: PreviewImageItem[];
  nextImageLabel: string;
  onIndexChange?: (index: number) => void;
  previousImageLabel: string;
  onLongPress: () => void;
  renderImage: (onDimensions: (size: ImageSize) => void, resizeMultiplier: number) => ReactNode;
};

export const ZoomableImagePreview = ({
  accessibilityHint,
  accessibilityLabel,
  currentIndex = 0,
  images,
  nextImageLabel,
  onIndexChange,
  onLongPress,
  previousImageLabel,
  renderImage,
}: Props) => {
  const [viewport, setViewport] = useState<ImageSize>({ width: 0, height: 0 });
  const [image, setImage] = useState<ImageSize>({ width: 0, height: 0 });

  const total = images && images.length > 0 ? images.length : 1;
  const activeIndex = Math.max(0, Math.min(total - 1, currentIndex));
  const currentItem = images && images.length > activeIndex ? images[activeIndex] : null;
  const currentSource = currentItem?.source ?? "";

  const onDimensions = useCallback((size: ImageSize) => {
    // Android reports decoded dimensions, which can change after requesting more detail.
    // Capture the aspect once so that this reload never resets an ongoing gesture.
    if (size.width > 0 && size.height > 0) {
      setImage((previous) => (previous.width > 0 ? previous : size));
    }
  }, []);

  const fitted = fitPreviewImage(image, viewport);
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const xAnim = useRef(new Animated.Value(0)).current;
  const yAnim = useRef(new Animated.Value(0)).current;
  const opacityAnim = useRef(new Animated.Value(1)).current;
  const transformState = useRef({
    scale: 1,
    x: 0,
    y: 0,
    startScale: 1,
    startX: 0,
    startY: 0,
    anchorX: 0,
    anchorY: 0,
    pinching: false,
  });
  const maxScale = 32;

  const stopAnimations = useCallback(() => {
    xAnim.stopAnimation();
    yAnim.stopAnimation();
    scaleAnim.stopAnimation();
  }, [scaleAnim, xAnim, yAnim]);

  const setTransform = useCallback((nextX: number, nextY: number, nextScale: number) => {
    transformState.current.x = nextX;
    transformState.current.y = nextY;
    transformState.current.scale = nextScale;
    xAnim.setValue(nextX);
    yAnim.setValue(nextY);
    scaleAnim.setValue(nextScale);
  }, [scaleAnim, xAnim, yAnim]);

  useLayoutEffect(() => {
    setImage({ width: 0, height: 0 });
    stopAnimations();
    transformState.current.pinching = false;
    setTransform(0, 0, 1);
    // A completed swipe hides the outgoing image before this commit.
    // Reveal only after the new source is in place.
    opacityAnim.setValue(1);
  }, [currentSource, activeIndex, opacityAnim, setTransform, stopAnimations]);

  useEffect(() => {
    stopAnimations();
    transformState.current.pinching = false;
    setTransform(0, 0, 1);
  }, [viewport.width, viewport.height, setTransform, stopAnimations]);

  const pinch = Gesture.Pinch()
    .runOnJS(true)
    .onStart((event) => {
      stopAnimations();
      const state = transformState.current;
      state.pinching = true;
      state.startScale = state.scale;
      state.startX = state.x;
      state.startY = state.y;
      state.anchorX = event.focalX - viewport.width / 2;
      state.anchorY = event.focalY - viewport.height / 2;
    })
    .onUpdate((event) => {
      const state = transformState.current;
      const next = Math.max(1, Math.min(maxScale, state.startScale * event.scale));
      const nextX = clampImageTranslation(
        zoomImageTranslation(state.startX, state.anchorX, state.startScale, next)
          + event.focalX - viewport.width / 2 - state.anchorX,
        fitted.width,
        viewport.width,
        next,
      );
      const nextY = clampImageTranslation(
        zoomImageTranslation(state.startY, state.anchorY, state.startScale, next)
          + event.focalY - viewport.height / 2 - state.anchorY,
        fitted.height,
        viewport.height,
        next,
      );
      setTransform(nextX, nextY, next);
    })
    .onFinalize(() => {
      transformState.current.pinching = false;
    });

  const pan = Gesture.Pan()
    .minDistance(8)
    .runOnJS(true)
    .onStart(() => {
      stopAnimations();
      const state = transformState.current;
      state.startX = state.x;
      state.startY = state.y;
    })
    .onChange((event) => {
      const state = transformState.current;
      if (state.pinching || event.numberOfPointers !== 1) return;

      if (state.scale > 1) {
        const nextX = clampImageTranslation(state.x + event.changeX, fitted.width, viewport.width, state.scale);
        const nextY = clampImageTranslation(state.y + event.changeY, fitted.height, viewport.height, state.scale);
        setTransform(nextX, nextY, state.scale);
        return;
      }

      if (total <= 1) {
        setTransform(event.translationX * 0.2, event.translationY * 0.2, state.scale);
        return;
      }

      const absX = Math.abs(event.translationX);
      const absY = Math.abs(event.translationY);
      const hasPrev = activeIndex > 0;
      const hasNext = activeIndex < total - 1;

      if (absX >= absY) {
        const isBoundary = (event.translationX > 0 && !hasPrev) || (event.translationX < 0 && !hasNext);
        setTransform(isBoundary ? event.translationX * 0.25 : event.translationX, 0, state.scale);
      } else {
        const isBoundary = (event.translationY > 0 && !hasPrev) || (event.translationY < 0 && !hasNext);
        setTransform(0, isBoundary ? event.translationY * 0.25 : event.translationY, state.scale);
      }
    })
    .onEnd((event) => {
      const state = transformState.current;
      if (state.pinching || state.scale > 1) return;

      if (total <= 1 || !onIndexChange) {
        state.x = 0;
        state.y = 0;
        Animated.parallel([
          Animated.timing(xAnim, { toValue: 0, duration: 200, useNativeDriver: true }),
          Animated.timing(yAnim, { toValue: 0, duration: 200, useNativeDriver: true }),
        ]).start();
        return;
      }

      const dir = resolveSwipeDirection(event.translationX, event.translationY, event.velocityX, event.velocityY);
      const nextIndex = resolveNextPreviewIndex(activeIndex, total, dir);

      if (nextIndex !== activeIndex && onIndexChange) {
        const isHorizontal = Math.abs(event.translationX) >= Math.abs(event.translationY);
        const targetAxis = isHorizontal ? xAnim : yAnim;
        const targetOffset = isHorizontal
          ? (dir === "next" ? -viewport.width : viewport.width)
          : (dir === "next" ? -viewport.height : viewport.height);
        // Hide first, then recenter. Resetting while visible paints the
        // outgoing image in the middle before React swaps the source.
        Animated.timing(targetAxis, {
          toValue: targetOffset,
          duration: 150,
          useNativeDriver: true,
        }).start(({ finished }) => {
          if (!finished) return;
          opacityAnim.setValue(0);
          setTransform(0, 0, 1);
          onIndexChange(nextIndex);
        });
      } else {
        state.x = 0;
        state.y = 0;
        Animated.parallel([
          Animated.spring(xAnim, { toValue: 0, damping: 20, stiffness: 200, useNativeDriver: true }),
          Animated.spring(yAnim, { toValue: 0, damping: 20, stiffness: 200, useNativeDriver: true }),
        ]).start();
      }
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .maxDistance(8)
    .runOnJS(true)
    .onEnd((event, success) => {
      if (!success) return;
      stopAnimations();
      const state = transformState.current;
      const next = state.scale > 1 ? 1 : Math.min(3, maxScale);
      const nextX = clampImageTranslation(
        zoomImageTranslation(state.x, event.x - viewport.width / 2, state.scale, next),
        fitted.width,
        viewport.width,
        next,
      );
      const nextY = clampImageTranslation(
        zoomImageTranslation(state.y, event.y - viewport.height / 2, state.scale, next),
        fitted.height,
        viewport.height,
        next,
      );
      setTransform(nextX, nextY, next);
    });

  const longPress = Gesture.LongPress()
    .minDuration(400)
    .maxDistance(8)
    .numberOfPointers(1)
    .runOnJS(true)
    .onStart(onLongPress);

  const gesture = Gesture.Race(Gesture.Simultaneous(pinch, pan), doubleTap, longPress);
  const animatedStyle = {
    opacity: opacityAnim,
    transform: [{ translateX: xAnim }, { translateY: yAnim }, { scale: scaleAnim }],
  };

  const fullAccessibilityLabel = total > 1
    ? `${accessibilityLabel} (${activeIndex + 1} / ${total})`
    : accessibilityLabel;

  return (
    <GestureHandlerRootView style={styles.root}>
      {total > 1 ? (
        <View pointerEvents="none" style={styles.counterContainer}>
          <View style={styles.counterBadge}>
            <Text style={styles.counterText}>
              {`${activeIndex + 1} / ${total}`}
            </Text>
          </View>
        </View>
      ) : null}

      {total > 1 && onIndexChange ? (
        <>
          {activeIndex > 0 ? (
            <Pressable
              accessibilityLabel={previousImageLabel}
              accessibilityRole="button"
              onPress={() => onIndexChange(activeIndex - 1)}
              style={[styles.navButton, styles.navButtonLeft]}
            >
              <ChevronLeft color="#ffffff" size={24} />
            </Pressable>
          ) : null}
          {activeIndex < total - 1 ? (
            <Pressable
              accessibilityLabel={nextImageLabel}
              accessibilityRole="button"
              onPress={() => onIndexChange(activeIndex + 1)}
              style={[styles.navButton, styles.navButtonRight]}
            >
              <ChevronRight color="#ffffff" size={24} />
            </Pressable>
          ) : null}
        </>
      ) : null}

      <GestureDetector gesture={gesture}>
        <View
          accessible
          accessibilityHint={accessibilityHint}
          accessibilityLabel={fullAccessibilityLabel}
          accessibilityRole="image"
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }, { name: "longpress" }]}
          onAccessibilityAction={({ nativeEvent }) => {
            if (nativeEvent.actionName === "longpress") {
              onLongPress();
              return;
            }
            if (nativeEvent.actionName !== "increment" && nativeEvent.actionName !== "decrement") return;
            stopAnimations();
            const state = transformState.current;
            const next = nativeEvent.actionName === "increment"
              ? Math.min(maxScale, state.scale * 2)
              : Math.max(1, state.scale / 2);
            const nextX = clampImageTranslation(state.x * next / state.scale, fitted.width, viewport.width, next);
            const nextY = clampImageTranslation(state.y * next / state.scale, fitted.height, viewport.height, next);
            setTransform(nextX, nextY, next);
          }}
          onLayout={(event) => setViewport(event.nativeEvent.layout)}
          style={styles.viewport}
        >
          {viewport.width > 0 && viewport.height > 0 ? (
            <Animated.View style={[{ width: fitted.width, height: fitted.height }, animatedStyle]}>
              {renderImage(onDimensions, previewResizeMultiplier(fitted, viewport, PixelRatio.get()))}
            </Animated.View>
          ) : null}
        </View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, width: "100%" },
  viewport: { flex: 1, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  counterContainer: {
    alignItems: "center",
    justifyContent: "center",
    left: 0,
    position: "absolute",
    right: 0,
    top: 58,
    zIndex: 10,
  },
  counterBadge: {
    backgroundColor: "rgba(15, 23, 42, 0.78)",
    borderColor: "rgba(255, 255, 255, 0.15)",
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  counterText: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "600",
    letterSpacing: 0.5,
  },
  navButton: {
    alignItems: "center",
    backgroundColor: "rgba(15, 23, 42, 0.65)",
    borderColor: "rgba(255, 255, 255, 0.15)",
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    height: 44,
    justifyContent: "center",
    marginTop: -22,
    position: "absolute",
    top: "50%",
    width: 44,
    zIndex: 10,
  },
  navButtonLeft: {
    left: 12,
  },
  navButtonRight: {
    right: 12,
  },
});
