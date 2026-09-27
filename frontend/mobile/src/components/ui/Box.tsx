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

/** Canvas-coloured scrolling page with a centred column and an optional pinned footer. */
export function Screen({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return (
    <View className="flex-1 bg-canvas">
      <ScrollView
        className="flex-1"
        contentContainerClassName="px-5 pt-safe-offset-4 pb-8"
        keyboardShouldPersistTaps="handled"
      >
        <View className="w-full max-w-[520px] gap-4 self-center">{children}</View>
      </ScrollView>
      {footer ? (
        <View className="border-t border-hairline bg-canvas px-5 pt-3 pb-safe-offset-3">
          <View className="w-full max-w-[520px] self-center">{footer}</View>
        </View>
      ) : null}
    </View>
  );
}
