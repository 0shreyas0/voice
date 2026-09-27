// Layout primitives. 4px grid; inner padding is always smaller than the gaps between blocks.
import type { ReactNode } from 'react';
import { Pressable, ScrollView, View, type PressableProps, type ViewProps } from 'react-native';
import { cn } from './cn';
import { tapHaptic } from './haptics';

export type BoxProps = ViewProps & { className?: string };

export function Box({ className, ...props }: BoxProps) {
  return <View className={className} {...props} />;
}

export function Row({ className, ...props }: BoxProps) {
  return <View className={cn('flex-row items-center gap-2', className)} {...props} />;
}

/** 1px hairline divider. */
export function Hairline({ className }: { className?: string }) {
  return <View className={cn('h-px bg-hairline', className)} />;
}

/**
 * Elevated surface. Radius 16 with an 8px inset, so anything that hugs the edge uses radius 8
 * (inner = outer − padding). Text blocks add their own 8px via CardSection (16 from the edge).
 */
export function Card({ className, ...props }: BoxProps) {
  return <View className={cn('rounded-2xl border border-hairline bg-surface p-2', className)} {...props} />;
}

export function CardSection({ className, ...props }: BoxProps) {
  return <View className={cn('gap-1 p-2', className)} {...props} />;
}

type PressableCardProps = Omit<PressableProps, 'children'> & { className?: string; children: ReactNode };

/** A whole card as one ≥48px touch target. */
export function PressableCard({ className, onPress, children, ...props }: PressableCardProps) {
  return (
    <Pressable
      accessibilityRole="button"
      className={cn(
        'min-h-12 rounded-2xl border border-hairline bg-surface p-2 active:bg-surface-muted disabled:opacity-50',
        className,
      )}
      onPress={(e) => {
        tapHaptic();
        onPress?.(e);
      }}
      {...props}
    >
      {children}
    </Pressable>
  );
}

import { useWindowDimensions } from 'react-native';

/** Responsive viewport helper: determines mobile (<768), tablet (768-1023), and desktop (>=1024). */
export function useResponsive() {
  const { width, height } = useWindowDimensions();
  const isDesktop = width >= 1024;
  const isTablet = width >= 768 && width < 1024;
  const isMobile = width < 768;
  return { width, height, isDesktop, isTablet, isMobile };
}

/** Canvas-coloured scrolling page with responsive layout (compact column on mobile, widescreen on desktop). */
export function Screen({
  children,
  footer,
  maxWidth,
  desktopWide = true,
}: {
  children: ReactNode;
  footer?: ReactNode;
  maxWidth?: string;
  desktopWide?: boolean;
}) {
  const { isDesktop } = useResponsive();
  const containerMaxWidth = maxWidth ?? (desktopWide && isDesktop ? 'max-w-6xl xl:max-w-7xl' : 'max-w-[520px]');

  return (
    <View className="flex-1 bg-canvas">
      <ScrollView
        className="flex-1"
        contentContainerClassName={cn(
          'pt-safe-offset-4 pb-8',
          isDesktop && desktopWide ? 'px-8 py-6' : 'px-5'
        )}
        keyboardShouldPersistTaps="handled"
      >
        <View className={cn('w-full gap-4 self-center', containerMaxWidth)}>{children}</View>
      </ScrollView>
      {footer ? (
        <View className="border-t border-hairline bg-canvas px-5 pt-3 pb-safe-offset-3">
          <View className={cn('w-full self-center', containerMaxWidth)}>{footer}</View>
        </View>
      ) : null}
    </View>
  );
}

